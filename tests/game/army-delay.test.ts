import { describe, expect, it } from 'vitest';
import { advanceQueuedArmyOrders, applyCommand } from '../../src/game/commands';
import { stepCombat } from '../../src/game/combat';
import { autoRetreat } from '../../src/game/combat/retreat';
import { MAX_ARMY_WAIT_MS, type DelaySchedule } from '../../src/game/movement/delay-schedule';
import { issueFleetMove } from '../../src/game/naval/navigation';
import { uniformSimulationSpeeds } from '../../src/game/session/simulation-speeds';
import { GameSession } from '../../src/game/session/game-session';
import { MAX_SIMULATION_STEP_SECONDS } from '../../src/game/session/time';
import { remainingOrderTravelHours, stepMovement } from '../../src/game/units/movement';
import { recomputeIncome } from '../../src/game/economy';
import { projectFor } from '../../apps/game-server/src/projection';
import { SimulationScheduler } from '../../apps/game-server/src/scheduler';
import { commandPayloadSchema, serverMessageSchema } from '@ironfronts/protocol';
import { army, fixture } from '../helpers/simulation';

const start = 1_798_000_000_000;
const minute = 60_000;
const offset = (waitMs: number): DelaySchedule => ({ kind: 'offset', waitMs });

function setup() {
  const c = { ...fixture(), wallTimeMs: start, simulationSpeeds: uniformSimulationSpeeds(1) };
  c.state.armies.a = army();
  const move = (x: number, z = 100, enqueue = false, armyId = 'a') =>
    applyCommand(c, { type: 'moveArmy', countryId: 1, armyId, x, z, enqueue });
  const delay = (schedule: DelaySchedule, ...ids: string[]) =>
    applyCommand(c, { type: 'delayArmies', countryId: 1, schedule,
      armies: (ids.length ? ids : ['a']).map(id => ({ armyId: id, orderSerial: c.state.armies[id]?.order?.serial ?? 0 })) });
  const travel = (id = 'a') => Math.ceil(remainingOrderTravelHours(c, c.state.armies[id])! * 3_600_000 / c.simulationSpeeds.movement);
  const step = (from: number, to: number) => {
    c.wallTimeMs = start + to;
    stepMovement(c, (to - from) * c.simulationSpeeds.movement / 3_600_000, undefined,
      { startEpochMs: start + from, endEpochMs: start + to });
  };
  return { c, a: c.state.armies.a, move, delay, travel, step };
}

describe('authoritative army delays', () => {
  it('holds a new order at its starting point and pauses a moving order at its exact road progress', () => {
    const { c, a, move, delay, step } = setup();
    expect(move(450).ok).toBe(true);
    const order = a.order;
    expect(delay(offset(minute)).ok).toBe(true);
    step(0, minute - 1);
    expect(a).toMatchObject({ x: 100, z: 100, edge: null, order: { destX: 450, edgeProgress: 0 } });
    expect(a.order).toBe(order);
    step(minute - 1, minute + 1_000);
    expect(a.x).toBeGreaterThan(100);
    const position = { x: a.x, z: a.z, edge: { ...a.edge }, progress: order?.edgeProgress };
    expect(delay(offset(minute)).ok).toBe(true);
    step(minute + 1_000, minute * 2);
    expect(a).toMatchObject({ x: position.x, z: position.z, edge: position.edge, order: { edgeProgress: position.progress } });
    expect(a.order).toBe(order);
    expect(c.state.armies.a.order?.destX).toBe(450);
  });

  it('uses only the post-expiry portion of a fast tick', () => {
    const delayed = setup(), reference = setup();
    delayed.c.simulationSpeeds = reference.c.simulationSpeeds = uniformSimulationSpeeds(50);
    delayed.move(500);
    reference.move(500);
    expect(delayed.delay(offset(750)).ok).toBe(true);
    delayed.step(0, 1_000);
    reference.step(750, 1_000);
    expect(delayed.a.x).toBeCloseTo(reference.a.x, 8);
    expect(delayed.a.order?.wait).toBeUndefined();
    delayed.delay(offset(60_000));
    delayed.c.wallTimeMs += 250;
    expect(delayed.delay({ kind: 'resume' }).ok).toBe(true);
    delayed.step(1_000, 1_500);
    reference.step(1_250, 1_500);
    expect(delayed.a.x).toBeCloseTo(reference.a.x, 8);
  });

  it('synchronizes different destinations from one authoritative time and replaces timers', () => {
    const { c, a, move, delay, travel } = setup();
    c.state.armies.b = army('b', 1, 100, 100, 0, 'light-tank', 1);
    c.state.armies.idle = army('idle');
    expect(move(500).ok).toBe(true);
    expect(move(100, 300, false, 'b').ok).toBe(true);
    expect(delay(offset(minute), 'a', 'b', 'idle')).toMatchObject({ ok: true, reason: expect.stringContaining('1 skipped'),
      armyResults: [{ armyId: 'a', ok: true }, { armyId: 'b', ok: true }, { armyId: 'idle', ok: false, reason: expect.any(String) }] });
    const b = c.state.armies.b;
    const target = start + Math.max(travel(), travel('b')) + minute;
    expect(a.order!.wait!.resumeAtEpochMs + travel()).toBe(target);
    expect(b.order!.wait!.resumeAtEpochMs + travel('b')).toBe(target);
    expect([a.order?.destX, b.order?.destZ]).toEqual([500, 300]);
    c.wallTimeMs += 5_000;
    expect(delay({ kind: 'arrival', arrivalEpochMs: target + 7_000 }, 'a', 'b').ok).toBe(true);
    expect(a.order!.wait!.resumeAtEpochMs + travel()).toBe(target + 7_000);
    expect(b.order!.wait!.resumeAtEpochMs + travel('b')).toBe(target + 7_000);
    expect(delay(offset(0), 'a', 'b').ok).toBe(true);
    expect([a, b].filter(stack => (stack.order?.wait?.resumeAtEpochMs ?? 0) > c.wallTimeMs)).toHaveLength(1);
  });

  it('validates waiting limits atomically and refuses old order identities and foreign armies', () => {
    const { c, a, move, delay, travel } = setup();
    c.state.armies.b = army('b', 1, 100, 100, 0, 'light-tank', 1);
    move(500);
    move(100, 300, false, 'b');
    const early = start + Math.max(travel(), travel('b'));
    expect(delay({ kind: 'arrival', arrivalEpochMs: early - 1 }, 'a', 'b').ok).toBe(false);
    expect(delay(offset(MAX_ARMY_WAIT_MS), 'a', 'b')).toMatchObject({ ok: false, reason: expect.stringContaining('24 hours') });
    expect(a.order?.wait).toBeUndefined();
    expect(c.state.armies.b.order?.wait).toBeUndefined();
    expect(delay(offset(MAX_ARMY_WAIT_MS)).ok).toBe(true);
    const payload = commandPayloadSchema.parse({ type: 'delayArmies', schedule: offset(60),
      armies: [{ armyId: 'a', orderSerial: a.order?.serial }] });
    if (payload.type !== 'delayArmies') throw new Error('Expected the Delay command.');
    expect(applyCommand(c, { ...payload, countryId: 2 }).ok).toBe(false);
    move(500);
    expect(applyCommand(c, { ...payload, countryId: 1 }).ok).toBe(false);
    expect(a.order?.wait).toBeUndefined();
  });

  it('preserves queued waypoints and stance, blocks Split, then stops or resumes without repeating the wait', () => {
    const { c, a, move, delay, step, travel } = setup();
    c.state.relations['1:2'] = 'war';
    c.state.provinceOwners[13] = 2;
    Object.assign(c.world, { provinceAt: (x: number) => x >= 400 ? 13 : 10 });
    move(300);
    delay(offset(minute));
    const order = a.order!;
    const wait = order.wait;
    const queuedAttack = { type: 'attackArmy' as const, countryId: 1, armyId: 'a', enqueue: true,
      target: { kind: 'province' as const, provinceId: 13 } };
    expect(applyCommand(c, queuedAttack).ok).toBe(true);
    expect(applyCommand(c, { type: 'setStance', countryId: 1, armyId: 'a', stance: 'defend' }).ok).toBe(true);
    expect(a.order?.wait).toBe(wait);
    expect(applyCommand(c, { type: 'splitArmy', countryId: 1, armyId: 'a',
      groups: [{ typeId: 'infantry', count: 1 }], x: 500, z: 100 })).toMatchObject({ ok: false, reason: expect.stringContaining('Remove') });
    expect(delay({ kind: 'resume' }).ok).toBe(true);
    expect(a.order).toBe(order);
    expect(a.queuedOrders).toHaveLength(1);
    step(0, travel() + 100);
    advanceQueuedArmyOrders(c);
    expect(a.order).toMatchObject({ destX: 500, intent: 'attack' });
    expect(a.order?.wait).toBeUndefined();
    expect(delay(offset(minute)).ok).toBe(true);
    expect(move(100).ok).toBe(true);
    expect(a.order?.wait).toBeUndefined();
    delay(offset(minute));
    move(500, 100, true);
    expect(applyCommand(c, { type: 'stopArmy', countryId: 1, armyId: 'a' }).ok).toBe(true);
    expect(a.order).toBeNull();
    expect(a.queuedOrders).toEqual([]);
  });

  it('suspends delayed movement in combat and gives retreat priority over a live timer', () => {
    const { c, a, move, delay, step } = setup();
    move(500);
    step(0, 100);
    delay(offset(minute));
    c.state.relations['1:2'] = 'war';
    const enemy = army('enemy', 2, a.x, a.z, a.graphNodeId, 'medium-tank');
    enemy.edge = a.edge && { ...a.edge };
    c.state.armies.enemy = enemy;
    stepCombat(c, 0.0001);
    expect(a.status).toBe('engaged');
    expect(a.suspendedOrder?.wait).toBeDefined();
    const previous = a.x;
    step(100, 2 * minute);
    expect(a.x).toBe(previous);
    expect(delay(offset(minute)).ok).toBe(false);
    delete c.state.armies.enemy;
    stepCombat(c, 0.0001);
    step(2 * minute, 2 * minute + 500);
    expect(a.x).toBeGreaterThan(previous);

    delay(offset(minute));
    Object.assign(enemy, { x: a.x, z: a.z, graphNodeId: a.graphNodeId, edge: a.edge && { ...a.edge } });
    c.state.armies.enemy = enemy;
    stepCombat(c, 0.0001);
    const front = Object.values(c.state.battleFronts)[0];
    const side = front.sideA.countryId === 1 ? front.sideA : front.sideB;
    a.units[0].hp = 1;
    expect(autoRetreat(c, front, side)).toBe(true);
    expect(a.status).toBe('retreating');
    expect(a.suspendedOrder).toBeNull();
    expect(a.order?.wait).toBeUndefined();
  });

  it('lets a native fleet wait in open water and excludes transport phases and enemy pursuits', () => {
    const { c, a, move, delay, step } = setup();
    Object.assign(c.world, { provinceAt: (x: number) => x < 600 ? 10 : -1 });
    c.state.armies.fleet = { ...army('fleet', 1, 700, 100, 0, 'destroyer'), status: 'atSea' };
    const fleet = c.state.armies.fleet;
    expect(issueFleetMove(c, fleet, 950, 100, 'move').ok).toBe(true);
    expect(delay(offset(minute), fleet.id).ok).toBe(true);
    step(0, 30_000);
    expect(fleet.x).toBe(700);
    step(30_000, minute + 1_000);
    expect(fleet.x).toBeGreaterThan(700);
    move(500);
    a.status = 'embarking';
    expect(delay(offset(minute))).toMatchObject({ ok: false, reason: expect.stringContaining('transport') });
    a.status = 'moving';
    a.order!.target = { kind: 'army', armyId: 'enemy', lastKnownX: 500, lastKnownZ: 100 };
    expect(delay(offset(minute))).toMatchObject({ ok: false, reason: expect.stringContaining('pursuing') });
  });

  it('restores a waiting order without a client and resumes across an offline catch-up interval', () => {
    const { c, a, move, delay, step } = setup();
    move(500);
    step(0, 1_000);
    delay(offset(minute));
    const restored = GameSession.restore(JSON.parse(JSON.stringify(c.state)), c.world, 1);
    expect(restored.state.armies.a.order?.wait).toEqual(a.order?.wait);
    expect(restored.state.armies.a.edge).toEqual(a.edge);
    const restartAt = start + minute + 1_500;
    restored.tick((restartAt - c.wallTimeMs) / 3_600_000, { planAi: false, wallTimeMs: restartAt,
      movementWallInterval: { startEpochMs: c.wallTimeMs, endEpochMs: restartAt } });
    step(1_000, restartAt - start);
    expect(restored.state.armies.a.x).toBeCloseTo(a.x, 5);
    expect(restored.state.armies.a.order?.wait).toBeUndefined();
  });

  it('round-trips an owner baseline with a route, travel and wait while withholding the schedule from other viewers', () => {
    const { c, move, delay, travel } = setup();
    move(500);
    delay(offset(minute));
    recomputeIncome(c.state, c.world);
    const own = projectFor(c.state, c.world, c.graph, 1, 1 / 3600, start);
    const wire = serverMessageSchema.parse({ type: 'baseline', revision: 1, state: own,
      catalogs: { units: [], buildings: [] }, clock: { gameStartedAtEpochMs: 0, gameEpochMs: 0,
        serverEpochMs: start, speed: 1, generation: 0, utcOffsetMinutes: 0 } });
    expect(wire.type).toBe('baseline');
    if (wire.type !== 'baseline') return;
    expect(wire.state.armies.a).toMatchObject({ moveRoadRoute: expect.any(Array),
      arrival: { remainingMs: travel() + minute, travelRemainingMs: travel() },
      movementDelay: { wait: { resumeAtEpochMs: start + minute } } });
    expect(wire.state.armies.a.motion).toBeUndefined();
    c.state.relations['1:2'] = 'allied';
    const foreign = projectFor(c.state, c.world, c.graph, 2).armies.a;
    expect(foreign).toBeDefined();
    expect(foreign.movementDelay).toBeUndefined();
    expect(foreign.arrival).toBeUndefined();
  });

  it('keeps waiting stacks out of arrival merges and removes the timer with a destroyed army', () => {
    const { c, a, move, delay, step, travel } = setup();
    c.simulationSpeeds = uniformSimulationSpeeds(50);
    move(500);
    delay(offset(60 * minute));
    c.state.armies.b = army('b', 1, 100, 300, c.graph.nodeZ.findIndex(z => z === 300));
    expect(move(100, 100, false, 'b').ok).toBe(true);
    step(0, travel('b') + 1_000);
    expect(c.state.armies.a).toBe(a);
    expect(c.state.armies.b).toMatchObject({ x: 100, z: 100, order: null });
    expect(a.order?.wait).toBeDefined();
    c.state.relations['1:2'] = 'war';
    c.state.armies.enemy = army('enemy', 2, 100, 100, 0, 'medium-tank', 40);
    a.units[0].hp = 1;
    stepCombat(c, 0.5);
    expect(c.state.armies.a).toBeUndefined();
  });

  it('replays debt in order across a real-time expiry even when the pump is late', () => {
    let now = start;
    const intervals: number[][] = [];
    const scheduler = new SimulationScheduler((_, wall) => intervals.push([wall.startEpochMs, wall.endEpochMs]), () => now);
    now += 2 * MAX_SIMULATION_STEP_SECONDS;
    scheduler.pump(1_000);
    scheduler.rescaleDebt(0.5);
    scheduler.pump(500);
    const firstEnd = start + MAX_SIMULATION_STEP_SECONDS;
    expect(intervals).toEqual([[start, firstEnd], [firstEnd, now]]);
  });
});
