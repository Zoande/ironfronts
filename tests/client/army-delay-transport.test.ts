import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientMessageSchema, type CommandPayload, type ServerMessage } from '@ironfronts/protocol';
import type { GameplayConnection, GameplayGatewayOptions } from '../../apps/game-server/src/gameplay-gateway';
import { createAuthenticatedDispatch } from '../../apps/game-server/src/authenticated-dispatch';
import { projectFor } from '../../apps/game-server/src/projection';
import { CommandQueue } from '../../src/client/command-queue';
import type { GameConnection } from '../../src/client/game-connection';
import { RemoteGameSession } from '../../src/client/remote-session';
import { applyCommand } from '../../src/game/commands';
import { remainingOrderTravelHours } from '../../src/game/movement/speed';
import { uniformSimulationSpeeds } from '../../src/game/session/simulation-speeds';
import { GAME_PACE } from '../../src/game/pacing';
import { army, fixture } from '../helpers/simulation';

const start = 100_000;
type CommandDone = Parameters<GameConnection['command']>[1];
const cleanup: Array<() => void> = [];
function harness(count: number, waiting = false, mixed = false) {
  const ctx = { ...fixture(), wallTimeMs: start, simulationSpeeds: uniformSimulationSpeeds(1) };
  const requests = Array.from({ length: count }, (_, index) => {
    const id = `army-${index}`;
    ctx.state.armies[id] = army(id, 1, 100, 100, 0, mixed && index % 2 ? 'light-tank' : 'infantry', 1);
    expect(applyCommand(ctx, { type: 'moveArmy', countryId: 1, armyId: id, x: 500, z: 100 }).ok).toBe(true);
    return { armyId: id, orderSerial: ctx.state.armies[id].order!.serial! };
  });
  if (waiting) expect(applyCommand(ctx, { type: 'delayArmies', countryId: 1, armies: requests,
    schedule: { kind: 'offset', waitMs: 60_000 } }).ok).toBe(true);
  const projected = projectFor(ctx.state, ctx.world, ctx.graph, 1, 1 / 3_600, start);
  const transportConnection = { accountId: 'player', countryId: 1, revision: 0, projection: projected,
    socket: { bufferedAmount: 0 }, debugEnabled: false, debugEntitled: false } as unknown as GameplayConnection;
  const callbacks = new Map<string, CommandDone>();
  const acknowledgements: Array<Extract<ServerMessage, { type: 'commandAck' }>> = [];
  const sent: CommandPayload[] = [];
  const hooks = { beforeSend: undefined as ((index: number) => void) | undefined };
  const command = vi.fn((countryId: number, payload: CommandPayload) => {
    if (payload.type !== 'delayArmies') throw new Error('Expected authoritative delay command.');
    return applyCommand(ctx, { ...payload, countryId });
  });
  const publishNow = vi.fn(() => { transportConnection.revision++; });
  const save = vi.fn();
  const dispatch = createAuthenticatedDispatch({ runtime: { command }, publishNow, saveGameInBackground: save,
    log: vi.fn() } as unknown as GameplayGatewayOptions, {
    send: (_connection, message) => {
      if (message.type === 'commandAck') {
        acknowledgements.push(message);
        const done = callbacks.get(message.commandId)!;
        callbacks.delete(message.commandId);
        queueMicrotask(() => done(message.ok, message.reason, message.requiredWarCountryIds,
          message.appliedRevision, message.armyId, message.armyResults, message.delayBatch));
      }
      return true;
    }, broadcast: vi.fn(), sendDebugState: vi.fn(), broadcastDebugState: vi.fn(),
  });
  const queue = new CommandQueue(() => true);
  let commandSerial = 0;
  const send = vi.fn((payload: CommandPayload, done: CommandDone, signal?: AbortSignal): string => {
    const commandId = `command-${commandSerial++}`;
    callbacks.set(commandId, done);
    queue.enqueue(() => {
      ctx.wallTimeMs = start + 100 + Math.round(performance.now());
      hooks.beforeSend?.(sent.length);
      sent.push(payload);
      const message = clientMessageSchema.parse({ type: 'command', commandId, command: payload });
      if (message.type !== 'command') throw new Error('Expected command envelope.');
      dispatch(transportConnection, 1, message);
    }, reason => { callbacks.delete(commandId); done(false, reason); }, signal);
    return commandId;
  });
  const cancel = vi.fn((batchId: string) => dispatch(transportConnection, 1, { type: 'cancelArmyDelayBatch', batchId }));
  const connection = Object.assign(new EventTarget(), { state: projected, fresh: true, revision: 0,
    stagedArmyDelays: true, command: send, cancelArmyDelayBatch: cancel, serverNow: () => start + 100 }) as unknown as GameConnection;
  const session = new RemoteGameSession(connection, vi.fn());
  const travel = (id: string) => Math.ceil(remainingOrderTravelHours(ctx, ctx.state.armies[id])!
    / (GAME_PACE.clock.simulationHoursPerRealSecond * ctx.simulationSpeeds.movement) * 1_000);
  cleanup.push(() => { queue.clear('Test ended.'); dispatch.disconnect(transportConnection); session.dispose(); });
  return { ctx, requests, session, sent, acknowledgements, command, publishNow, save, hooks, cancel, connection, travel };
}

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis); });
afterEach(() => { cleanup.splice(0).forEach(close => close()); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('large delay selections through client pacing and authoritative game rules', () => {
  it.each([[32, false, false], [33, false, false], [33, true, false], [75, true, true]] as const)(
    'synchronizes zero-offset selection of %s armies (waiting=%s, mixed speed=%s) at one final server time',
    async (count, waiting, mixed) => {
      const h = harness(count, waiting, mixed);
      const result = h.session.orderArmyDelay(h.requests, { kind: 'offset', waitMs: 0 });
      if (count > 32) {
        expect(h.command).not.toHaveBeenCalled();
        expect(h.publishNow).not.toHaveBeenCalled();
        expect(h.save).not.toHaveBeenCalled();
        expect(h.acknowledgements[0]).toMatchObject({ ok: true, delayBatch: { status: 'staged' } });
        expect(h.acknowledgements[0].appliedRevision).toBeUndefined();
        expect(h.acknowledgements[0].armyResults).toBeUndefined();
      }
      await vi.advanceTimersByTimeAsync(1_000);
      const completed = await result;
      expect(completed.ok).toBe(true);
      expect(completed.armyResults).toHaveLength(count);
      expect(completed.armyResults?.every(outcome => outcome.ok)).toBe(true);
      expect(h.command).toHaveBeenCalledTimes(1);
      expect(h.publishNow).toHaveBeenCalledTimes(1);
      expect(h.save).toHaveBeenCalledTimes(1);
      expect(h.sent.every(command => command.type === 'delayArmies' && command.schedule.kind === 'offset' && command.schedule.waitMs === 0)).toBe(true);
      const arrivals = h.requests.map(({ armyId }) => (h.ctx.state.armies[armyId].order?.wait?.resumeAtEpochMs ?? h.ctx.wallTimeMs) + h.travel(armyId));
      expect(new Set(arrivals).size).toBe(1);
      expect(arrivals[0]).toBe(h.ctx.wallTimeMs + Math.max(...h.requests.map(({ armyId }) => h.travel(armyId))));
    },
  );

  it('preserves an exact requested arrival and rejects an impossible one without silently shifting it', async () => {
    const h = harness(33, true, true);
    const exact = start + Math.max(...h.requests.map(({ armyId }) => h.travel(armyId))) + 120_000;
    const result = h.session.orderArmyDelay(h.requests, { kind: 'arrival', arrivalEpochMs: exact });
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await result).armyResults?.every(outcome => outcome.ok)).toBe(true);
    for (const { armyId } of h.requests) expect(h.ctx.state.armies[armyId].order!.wait!.resumeAtEpochMs + h.travel(armyId)).toBe(exact);
    const waits = h.requests.map(({ armyId }) => structuredClone(h.ctx.state.armies[armyId].order!.wait));
    const rejected = h.session.orderArmyDelay(h.requests, { kind: 'arrival', arrivalEpochMs: 1 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await rejected).ok).toBe(false);
    expect(h.requests.map(({ armyId }) => h.ctx.state.armies[armyId].order!.wait)).toEqual(waits);
    expect(h.publishNow).toHaveBeenCalledTimes(1);
  });

  it('resumes all existing waits at final commit and revalidates every staged owner/order serial', async () => {
    const h = harness(33, true);
    h.hooks.beforeSend = index => {
      if (index !== 1) return;
      h.ctx.state.armies['army-0'].ownerCountryId = 2;
      expect(applyCommand(h.ctx, { type: 'moveArmy', countryId: 1, armyId: 'army-1', x: 300, z: 100 }).ok).toBe(true);
    };
    const result = h.session.orderArmyDelay(h.requests, { kind: 'resume' });
    await vi.advanceTimersByTimeAsync(1_000);
    const completed = await result;
    expect(completed.reason).toMatch(/31 resumed, 2 skipped/);
    expect(completed.armyResults?.slice(0, 2).every(outcome => !outcome.ok)).toBe(true);
    expect(completed.armyResults?.slice(2).every(outcome => outcome.ok)).toBe(true);
    for (const { armyId } of h.requests.slice(2)) expect(h.ctx.state.armies[armyId].order!.wait!.resumeAtEpochMs).toBe(h.ctx.wallTimeMs);
    expect(h.command).toHaveBeenCalledTimes(1);
  });

  it('cancels incomplete selections without changing any army and requires the batching capability', async () => {
    const h = harness(75);
    const lifetime = new AbortController();
    const result = h.session.orderArmyDelay(h.requests, { kind: 'offset', waitMs: 60_000 }, lifetime.signal);
    lifetime.abort();
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await result).ok).toBe(false);
    expect(h.cancel).toHaveBeenCalledOnce();
    expect(h.sent).toHaveLength(1);
    expect(h.command).not.toHaveBeenCalled();
    expect(h.publishNow).not.toHaveBeenCalled();
    expect(Object.values(h.ctx.state.armies).every(army => army.order?.wait === undefined)).toBe(true);
    h.connection.stagedArmyDelays = false;
    expect(await h.session.orderArmyDelay(h.requests, { kind: 'offset', waitMs: 0 })).toMatchObject({ ok: false, reason: expect.stringContaining('updated server') });
    expect(h.sent).toHaveLength(1);
  });
});
