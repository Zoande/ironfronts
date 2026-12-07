import { describe, expect, it, vi } from 'vitest';
import { GAMEPLAY_MAX_PAYLOAD_BYTES, MAX_DELAY_ARMIES_PER_COMMAND, clientMessageSchema, type CommandPayload } from '@ironfronts/protocol';
import { RemoteGameSession } from '../../src/client/remote-session';
import type { GameConnection } from '../../src/client/game-connection';
import { projectFor } from '../../apps/game-server/src/projection';
import { army, fixture } from '../helpers/simulation';
import { priceSelectedRefits } from '../../src/game/units/group-upgrade-pricing';
import { canAffordArmyUpgrade, priceArmyUpgrade } from '../../src/game/units/upgrades';

function sessionWithWarConfirmation() {
  const { state, world, graph } = fixture();
  for (const id of ['a', 'b', 'c']) state.armies[id] = army(id);
  const send = vi.fn((command: CommandPayload, done: (ok: boolean, reason?: string, countries?: number[]) => void) => {
    queueMicrotask(() => {
      if (command.type === 'attackArmy' && !command.confirmedWarCountryIds?.includes(2)) done(false, 'War required.', [2]);
      else done(true);
    });
    return String(send.mock.calls.length);
  });
  const connection = Object.assign(new EventTarget(), { state: projectFor(state, world, graph, 1),
    revision: 1, fresh: true, command: send }) as unknown as GameConnection;
  const warn = vi.fn();
  const session = new RemoteGameSession(connection, warn);
  const prompts: Array<{ countryIds: number[]; respond(confirmed: boolean): void; signal: AbortSignal }> = [];
  session.addEventListener('war-confirmation', event => prompts.push((event as CustomEvent).detail));
  const orders = (['a', 'b', 'c'] as const).map(armyId => ({
    type: 'attackArmy' as const, armyId, target: { kind: 'army' as const, armyId: 'target' },
  }));
  return { session, commands: orders, prompts, send, warn };
}

describe('group army commands', () => {
  it('keeps the largest allowed delay message inside the WebSocket byte budget', () => {
    const command = { type: 'delayArmies', batch: { id: 'b'.repeat(100), index: 312, total: 313 }, armies: Array.from({ length: MAX_DELAY_ARMIES_PER_COMMAND }, (_, index) => ({
      armyId: `${index}`.padEnd(100, '\u0000'), orderSerial: Number.MAX_SAFE_INTEGER,
    })), schedule: { kind: 'arrival', arrivalEpochMs: Number.MAX_SAFE_INTEGER } };
    const message = clientMessageSchema.parse({ type: 'command', commandId: 'c'.repeat(100), command });
    expect(new TextEncoder().encode(JSON.stringify(message)).byteLength).toBeLessThan(GAMEPLAY_MAX_PAYLOAD_BYTES);
    expect(clientMessageSchema.safeParse({ ...message, command: { ...command, armies: [...command.armies, command.armies[0]] } }).success).toBe(false);
  });

  it('coalesces requests for the same declaration and retries each original army after approval', async () => {
    const { session, commands, prompts, send, warn } = sessionWithWarConfirmation();
    const pending = session.submitArmyCommands(commands, new AbortController().signal);
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    expect(prompts[0].countryIds).toEqual([2]);
    prompts[0].respond(true);
    expect(await pending).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(send.mock.calls.slice(3).map(([command]) => command)).toEqual(commands.map(command => ({
      ...command, confirmedWarCountryIds: [2],
    })));
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not retry or open extra prompts if the original selection was abandoned', async () => {
    const { session, commands, prompts, send, warn } = sessionWithWarConfirmation();
    const lifetime = new AbortController();
    const pending = session.submitArmyCommands(commands, lifetime.signal);
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    lifetime.abort();
    expect(prompts[0].signal.aborted).toBe(true);
    prompts[0].respond(true);
    expect(await pending).toEqual(commands.map(() => ({ ok: false, reason: 'War declaration cancelled.' })));
    expect(send).toHaveBeenCalledTimes(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('adds each army’s rounded costs against one stockpile and uses the longest refit', () => {
    const refitA = [{ typeId: 'militia', targetTypeId: 'militia-l2', count: 1 }];
    const refitB = [{ typeId: 'militia', targetTypeId: 'militia-l4', count: 2 }];
    const a = priceArmyUpgrade(refitA), b = priceArmyUpgrade(refitB);
    const group = priceSelectedRefits([refitA, refitB]);
    expect(group.totalHours).toBe(Math.max(a.totalHours, b.totalHours));
    expect(group.cost.funds).toBe(a.cost.funds! + b.cost.funds!);
    const stockpile = { ...group.cost, funds: b.cost.funds };
    expect(canAffordArmyUpgrade(a.cost, stockpile)).toBe(true);
    expect(canAffordArmyUpgrade(b.cost, stockpile)).toBe(true);
    expect(canAffordArmyUpgrade(group.cost, stockpile)).toBe(false);
  });
});
