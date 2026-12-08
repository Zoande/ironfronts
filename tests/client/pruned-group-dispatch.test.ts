import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandPayload } from '@ironfronts/protocol';
import { createSelection } from '../../src/app/selection';
import { CommandQueue } from '../../src/client/command-queue';
import type { GameConnection } from '../../src/client/game-connection';
import { RemoteGameSession } from '../../src/client/remote-session';
import { createInitialState, createUiStore } from '../../src/ui/ui-state';
import { UNIT_TYPES } from '../../src/game/units/unit-catalog';
import type { AudioManager } from '../../src/audio/audio-manager';
import type { WorldRenderer } from '../../src/renderer';
import { projectFor } from '../../apps/game-server/src/projection';
import { army, fixture } from '../helpers/simulation';

const cleanups: Array<() => void> = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  const context = fixture();
  for (const [index, id] of ['a', 'b', 'c'].entries()) {
    context.state.armies[id] = army(id, 1, 100 + index * 20, 100);
  }
  const sent: CommandPayload[] = [];
  const queue = new CommandQueue(() => true);
  let commandIds = 0;
  const connection = Object.assign(new EventTarget(), {
    state: projectFor(context.state, context.world, context.graph, 1),
    fresh: true,
    revision: 0,
    catalogs: { units: UNIT_TYPES, buildings: [] },
    serverNow: () => 0,
    command(command: CommandPayload, done: (ok: boolean, reason?: string) => void, signal?: AbortSignal) {
      const id = String(++commandIds);
      queue.enqueue(() => {
        sent.push(command);
        queueMicrotask(() => done(true));
      }, reason => done(false, reason), signal);
      return id;
    },
  });
  const session = new RemoteGameSession(connection as unknown as GameConnection, vi.fn());
  const hits: Record<number, string[]> = { 10: ['a'], 20: ['b'], 30: ['c'] };
  const renderer = {
    pickArmyAt: (x: number) => hits[x]?.[0] ?? null,
    pickArmiesAt: (x: number) => hits[x] ?? [],
    clearProvinceSelection: vi.fn(),
    pickProvinceCenterAt: () => null,
    groundPointAt: () => [500, 100],
  } as unknown as WorldRenderer;
  const selection = createSelection(
    session, renderer, createUiStore(createInitialState()),
    { playUiCue: vi.fn() } as unknown as AudioManager, vi.fn(), vi.fn(), new AbortController().signal,
  );
  cleanups.push(() => { selection.dispose(); queue.clear('Test finished.'); });

  selection.mapClick(10, 0, false);
  selection.mapClick(20, 0, true);
  selection.mapClick(30, 0, true);

  async function issueGroupMove() {
    selection.handleArmyCommand('move');
    selection.mapClick(99, 0, false);
    await Promise.resolve();
    expect(sent.map(command => 'armyId' in command ? command.armyId : undefined)).toEqual(['a']);
  }

  return { connection, selection, sent, issueGroupMove };
}

describe('selection lifetime during paced group dispatch', () => {
  it('continues sending orders for surviving selected armies after automatic pruning', async () => {
    const h = setup();
    await h.issueGroupMove();
    delete h.connection.state.armies.a;
    h.connection.dispatchEvent(new Event('state'));
    h.selection.pruneArmies();
    expect([...h.selection.selectedArmyIds]).toEqual(['b', 'c']);

    await vi.advanceTimersByTimeAsync(200);

    expect(h.sent).toEqual(['a', 'b', 'c'].map(armyId => ({
      type: 'moveArmy', armyId, x: 500, z: 100, enqueue: false,
    })));
  });

  it('still cancels unsent orders when the player explicitly changes the selection', async () => {
    const h = setup();
    await h.issueGroupMove();
    h.selection.mapClick(20, 0, false);
    expect([...h.selection.selectedArmyIds]).toEqual(['b']);

    await vi.advanceTimersByTimeAsync(200);

    expect(h.sent).toEqual([{ type: 'moveArmy', armyId: 'a', x: 500, z: 100, enqueue: false }]);
  });
});
