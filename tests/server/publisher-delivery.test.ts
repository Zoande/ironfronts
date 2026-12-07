import { describe, expect, it, vi } from 'vitest';
import type { FilteredEvent, PlayerProjection, ServerMessage } from '../../packages/protocol/src/index';
import { ProjectionPublisher } from '../../apps/game-server/src/publisher';
import type { GameplayConnection } from '../../apps/game-server/src/gameplay-gateway';
import type { GameRuntime } from '../../apps/game-server/src/runtime';
import { createAuthenticatedDispatch } from '../../apps/game-server/src/authenticated-dispatch';
import type { GameplayGatewayOptions } from '../../apps/game-server/src/gameplay-gateway';

function projection(): PlayerProjection {
  return { simulationTick: 0, viewerCountryId: 1, startCamera: { x: 0, z: 0, distance: 1 },
    countries: { 1: { id: 1, name: 'A', color: '#fff', controller: 'player', alive: true } },
    provinceOwners: {}, provinceBuildings: {}, provinceActions: {}, productionQueues: {}, constructionQueues: {},
    rallyPoints: {}, armies: {}, ownCountry: null, relations: {} };
}
function harness(results: boolean[]) {
  const state = { countries: { 1: { id: 1 } }, nextEventId: 1 };
  const session = { state, pendingCompletions: [] as unknown[], pendingBuildings: [] as unknown[], pendingCombat: [] as unknown[], pendingCaptures: [] as unknown[] };
  const runtime = { session, world: { provinces: [{ id: 4, center: [40, 80] }] }, projection } as unknown as GameRuntime;
  const connection = { countryId: 1, revision: 0, projection: projection(), socket: {}, accountId: 'a' } as GameplayConnection;
  const messages: ServerMessage[] = [];
  const send = vi.fn((_connection: GameplayConnection, message: ServerMessage) => {
    messages.push(message); return results.shift() ?? true;
  });
  return { session, connection, messages, send, publisher: new ProjectionPublisher(runtime, () => [connection], send, () => 1) };
}

describe('delivery-aware projection publisher', () => {
  it('retries a rejected resync baseline before emitting any dependent delta', () => {
    const before = projection();
    const baseline = { ...projection(), simulationTick: 4 };
    const current = { ...projection(), simulationTick: 5 };
    const connection = { countryId: 1, revision: 2, projection: before, socket: { bufferedAmount: 1 }, accountId: 'a' } as GameplayConnection;
    let projected = baseline;
    const runtime = {
      projection: () => projected, catalogs: { units: [], buildings: [] },
      session: { state: { countries: { 1: { id: 1 } }, nextEventId: 1 }, pendingCompletions: [], pendingBuildings: [], pendingCombat: [], pendingCaptures: [] },
    } as unknown as GameRuntime;
    const accepted = [false, false, true, true];
    const messages: ServerMessage[] = [];
    const send = vi.fn((_connection: GameplayConnection, message: ServerMessage) => {
      messages.push(message); return accepted.shift() ?? true;
    });
    const dispatch = createAuthenticatedDispatch({ runtime, revision: () => 4, log: vi.fn(),
      devSimSpeed: { get: () => 1 }, clock: { snapshot: () => ({}) },
    } as unknown as GameplayGatewayOptions, { send, broadcast: vi.fn(), sendDebugState: vi.fn(), broadcastDebugState: vi.fn() });
    dispatch(connection, 1, { type: 'resync' });
    expect(connection.projection).toBe(before);
    expect(connection.revision).toBe(2);
    const publisher = new ProjectionPublisher(runtime, () => [connection], send, () => 1);
    publisher.revision = 4;
    projected = current;
    publisher.publish();
    expect(connection.projection).toBe(before);
    expect(connection.revision).toBe(2);
    expect(messages.map(message => message.type)).toEqual(['baseline', 'baseline']);
    publisher.publish();
    expect(messages.map(message => message.type)).toEqual(['baseline', 'baseline', 'baseline', 'delta']);
    expect(messages[3]).toMatchObject({ type: 'delta', fromRevision: 4, revision: 5, delta: { changed: { simulationTick: 5 } } });
    expect(connection.projection).toBe(current);
    expect(connection.pendingBaseline).toBeUndefined();
  });

  it('retries an event-only delta with the same event identity after backpressure', () => {
    const h = harness([false, true]);
    h.session.pendingCompletions.push({ ownerCountryId: 1, provinceId: 4, unitTypeId: 'infantry', armyId: 'army-9' });
    h.publisher.publish();
    expect(h.publisher.revision).toBe(0);
    h.publisher.publish();
    expect(h.publisher.revision).toBe(1);
    const events = h.messages.map((message) => message.type === 'delta' ? message.events[0] : undefined).filter(Boolean) as FilteredEvent[];
    expect(events).toHaveLength(2);
    expect(events[0].id).toBe(events[1].id);
    expect(events[1]).toMatchObject({ kind: 'unitCompleted', ownerCountryId: 1, armyId: 'army-9', x: 40, z: 80 });
    h.publisher.publish();
    expect(h.messages).toHaveLength(2);
  });
});
