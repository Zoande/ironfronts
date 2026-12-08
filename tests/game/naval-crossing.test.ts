import { describe, expect, it } from 'vitest';
import { stepCapture, stepCombat } from '../../src/game/combat';
import { buildLandGraph } from '../../src/game/movement/graph';
import {
  GAME_STATE_VERSION, emptyStockpile, serializeGameState, setRelation, type GameState,
} from '../../src/game/game-state';
import { deserializeGameState } from '../../src/game/state-schema';
import { TERRAIN_CLASS, type WorldData } from '../../src/game/world-data';
import type { SimContext } from '../../src/game/sim-context';
import {
  stepMovement, issueMoveOrder, issueStop, NAVAL_DWELL_HOURS,
} from '../../src/game/units/movement';
import { makeGroup, type ArmyStack } from '../../src/game/units/army';
import { validateWorldState } from '../../src/game/state-invariants';
import { orderRouteForClient } from '../../apps/game-server/src/projection';
import { stepAirMovement } from '../../src/game/air/operations';
import { initialTechnologyLevels, startResearch, stepTechnology } from '../../src/game/technology';
import { advanceQueuedArmyOrders, applyCommand } from '../../src/game/commands';

/** Stride-8 connection record helper: [x1,y1,x2,y2,medium,0,0,0]. */
function seg(x1: number, y1: number, x2: number, y2: number, land: boolean): number[] {
  return [x1, y1, x2, y2, land ? 1 : 0, 0, 0, 0];
}

/** Two islands (node 0 at x=0, node 1 at x=1000) linked only by a sea edge —
 *  no land path exists, matching a raw world graph's real ferry-edge shape. */
function twoIslandGraph() {
  const conn = new Float32Array([...seg(0, 0, 1000, 0, false)]);
  return buildLandGraph(conn, 10_000, 5_000);
}

function seaWorld(): WorldData {
  return {
    width: 10_000, height: 5_000,
    provinces: [
      { id: 10, center: [0, 0], terrainId: 0, population: 0, coastal: true, urban: false },
      { id: 20, center: [1000, 0], terrainId: 0, population: 0, coastal: true, urban: false },
    ],
    countries: [{ id: 1, name: 'A', color: '#fff', capitalProvinceId: 10 }],
    provinceOwner: (id: number) => (id === 10 ? 1 : 0),
    provinceAt: (x: number) => (x < 500 ? 10 : 20),
    terrainClassAt: () => TERRAIN_CLASS.plain,
    connections: new Float32Array(0)
  } as unknown as WorldData;
}

function seaArmy(): ArmyStack {
  return {
    id: 'a1', ownerCountryId: 1, name: '1st', x: 0, z: 0, graphNodeId: 0,
    units: [makeGroup('infantry', 3)],
    status: 'idle', order: null,
  } as unknown as ArmyStack;
}

function ctx(army: ArmyStack): SimContext {
  const state: GameState = {
    version: GAME_STATE_VERSION, aircraftBalanceVersion: 1, seed: 1, scenarioId: 'OP-1939-01', mode: 'campaign',
    fogOfWar: false, economyEnabled: false,
    clock: { gameTimeHours: 0, startDate: 'x' }, simulationTick: 0,
    countries: {
      1: {
        id: 1, name: 'A', color: '#fff', controller: 'player',
        stockpile: emptyStockpile(), income: emptyStockpile(), industryCapacity: 1,
      },
    },
    provinceOwners: { 10: 1, 20: 0 },
    provinceBuildings: {}, productionQueues: {}, constructionQueues: {}, rallyPoints: {},
    armies: { a1: army },
    relations: {}, battles: {}, battleFronts: {},
    nextDiplomacyId: 1, nextArmyId: 2, nextBattleId: 1, nextFrontId: 1, nextOrderId: 1, nextEventId: 1,
  };
  return { state, graph: twoIslandGraph(), world: seaWorld() };
}

describe('naval crossing (embark / at sea / disembark)', () => {
  it('locks ferry routes and open-water orders until Transport Ships is researched', () => {
    const army = seaArmy();
    const c = ctx(army);
    const country = c.state.countries[1];
    country.technologies = initialTechnologyLevels();
    Object.assign(country.stockpile, { funds: 200, metal: 40 });
    Object.assign(c.world, { provinceAt: (x: number) => x < 100 ? 10 : x > 900 ? 20 : -1 });
    expect(issueMoveOrder(c, army.id, 1000, 0).ok).toBe(false);
    expect(issueMoveOrder(c, army.id, 500, 0)).toMatchObject({
      ok: false, reason: 'Research Transport Ships to move land armies by sea.',
    });
    expect(startResearch(country, 'navy').ok).toBe(true);
    expect(issueMoveOrder(c, army.id, 1000, 0).ok).toBe(false);
    stepTechnology(c.state.countries, 1);
    expect(issueMoveOrder(c, army.id, 1000, 0).ok).toBe(true);
    stepMovement(c, 1);
    expect(army.status).toBe('embarking');
    expect(army.transport?.level).toBe(1);
  });
  it('opens AI sea routes to player-occupied territory after 24 real hours', () => {
    const army = seaArmy();
    const c = ctx(army);
    c.state.countries[1].controller = 'ai';
    c.state.countries[2] = { ...c.state.countries[1], id: 2, controller: 'player' };
    c.state.provinceOwners[20] = 2;
    const declaredAt = Date.UTC(2026, 0, 20, 10);
    setRelation(c.state, 2, 1, 'war', declaredAt);
    const restored = {
      ...c, state: deserializeGameState(serializeGameState(c.state)), wallTimeMs: declaredAt,
    };
    const attack = (session: SimContext) => applyCommand(session, {
      type: 'attackArmy', countryId: 1, armyId: army.id, target: { kind: 'province', provinceId: 20 },
    });

    restored.state.clock.gameTimeHours += 24 * 365;
    restored.wallTimeMs = declaredAt + 24 * 3_600_000 - 1;
    expect(attack(restored).ok).toBe(false);
    restored.wallTimeMs += 1;
    expect(attack(restored).ok).toBe(true);
    const transport = restored.state.armies[army.id];
    expect(transport.order?.path).toEqual([1]);
    stepMovement(restored, 1);
    stepMovement(restored, 1);
    stepMovement(restored, 0.1);
    expect(transport.x).toBeGreaterThan(0);

    setRelation(restored.state, 1, 2, 'peace');
    setRelation(restored.state, 1, 2, 'war', restored.wallTimeMs);
    for (let i = 0; i < 10 && transport.order; i += 1) stepMovement(restored, 1);
    expect(transport.x).toBe(0);
    expect(transport.status).toBe('idle');
    expect(attack(restored).ok).toBe(false);
  });

  it('sails to an exact water destination, remains a transport, and can return to land', () => {
    const army = seaArmy();
    const base = ctx(army);
    const c: SimContext = { ...base, world: { ...base.world,
      provinceAt: (x: number) => x < 20 ? 10 : x > 992 && x < 1008 ? 20 : -1,
      terrainClassAt: (x: number) => x < 20 || x > 980 && x < 1020
        ? TERRAIN_CLASS.plain : TERRAIN_CLASS.water,
    } };
    expect(issueMoveOrder(c, army.id, 450, 100).ok).toBe(true);
    expect(army.order?.seaDestination).toMatchObject({ x: 450, z: 100 });
    expect(orderRouteForClient(army.order!, c.graph, army.x, army.z)?.at(-1))
      .toEqual({ x: 450, z: 100 });
    for (let i = 0; i < 100 && army.order; i += 1) stepMovement(c, 5);
    expect(army.order).toBeNull();
    expect(army.status).toBe('atSea');
    expect(army.transport).not.toBeNull();
    expect([army.x, army.z]).toEqual([450, 100]);
    expect(() => validateWorldState(c)).not.toThrow();

    expect(issueMoveOrder(c, army.id, 600, 150).ok).toBe(true);
    expect(army.navalCrossing?.returningToAnchor).toBe(true);
    expect(() => validateWorldState(c)).not.toThrow();
    expect(orderRouteForClient(army.order!, c.graph, army.x, army.z, null,
      { x: 0, z: 0 })).toEqual([
      { x: 450, z: 100 }, { x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 600, z: 150 },
    ]);
    for (let i = 0; i < 100 && army.order; i += 1) stepMovement(c, 5);
    expect([army.x, army.z]).toEqual([600, 150]);
    expect(army.status).toBe('atSea');

    expect(issueMoveOrder(c, army.id, 1000, 0).ok).toBe(true);
    for (let i = 0; i < 100 && army.order; i += 1) stepMovement(c, 5);
    expect(army.status).toBe('idle');
    expect(army.transport).toBeNull();
    expect(army.x).toBe(1000);
  });
  it('follows a sea-graph crossing before the final open-water leg', () => {
    const army = seaArmy();
    const base = ctx(army);
    const c: SimContext = { ...base, world: { ...base.world,
      provinceAt: (x: number) => x < 20 ? 10 : x > 992 && x < 1008 ? 20 : -1,
      terrainClassAt: () => TERRAIN_CLASS.water,
    } };
    expect(issueMoveOrder(c, army.id, 850, 100).ok).toBe(true);
    expect(army.order?.path).toEqual([1]);
    for (let i = 0; i < 100 && army.order; i += 1) stepMovement(c, 5);
    expect([army.x, army.z]).toEqual([850, 100]);
    expect(army.status).toBe('atSea');
    expect(army.transport).not.toBeNull();
    expect(() => validateWorldState(c)).not.toThrow();
  });
  it('reaches a destination on another landmass via a sea/ferry edge — unreachable on land alone', () => {
    const army = seaArmy();
    const c = ctx(army);
    // Sanity: the two nodes are NOT in the same land-only component.
    expect(c.graph.component[0]).not.toBe(c.graph.component[1]);

    const result = issueMoveOrder(c, 'a1', 1000, 0);
    expect(result.ok).toBe(true);
  });

  it('walks through embarking -> atSea -> disembarking -> idle, arriving at the destination node', () => {
    const army = seaArmy();
    const c = ctx(army);
    issueMoveOrder(c, 'a1', 1000, 0);

    // First tick only transitions 'moving' -> 'embarking' (the dwell timer
    // starts fresh from here, matching how the construction/devastation
    // timers elsewhere never charge the tick that triggers them).
    stepMovement(c, 1);
    expect(army.status).toBe('embarking');
    expect(army.x).toBe(0);

    // Embark dwell: stays put and stays 'embarking' until the full timer elapses.
    stepMovement(c, NAVAL_DWELL_HOURS / 2);
    expect(army.status).toBe('embarking');
    stepMovement(c, NAVAL_DWELL_HOURS / 2 + 1);
    expect(army.status).toBe('atSea');

    // Cross the 1000-unit sea edge (coarse dt — a pure state-machine test).
    for (let i = 0; i < 2000 && (army.status as string) === 'atSea'; i += 1) stepMovement(c, 5);
    expect(army.status).toBe('disembarking');
    expect(army.graphNodeId).toBe(1);
    expect(Math.abs(army.x - 1000)).toBeLessThan(2);

    stepMovement(c, NAVAL_DWELL_HOURS + 1);
    expect(army.status).toBe('idle');
    expect(army.order).toBeNull();
    expect(army.navalCrossing).toBeNull();
  });

  it('can save after an oversized embark step and finish an expired legacy crossing after restart', () => {
    const army = seaArmy();
    const c = ctx(army);
    const cargo = structuredClone(army.units);
    expect(issueMoveOrder(c, army.id, 1000, 0).ok).toBe(true);
    stepMovement(c, 1);
    stepMovement(c, NAVAL_DWELL_HOURS + 10);
    expect(army.status).toBe('atSea');
    expect(army.navalCrossing?.hoursRemaining).toBe(0);

    // Older production saves could contain the negative remainder instead.
    army.navalCrossing!.hoursRemaining = -10;
    const restored = { ...c, state: deserializeGameState(serializeGameState(c.state)) };
    const convoy = restored.state.armies[army.id];
    expect(convoy.navalCrossing?.hoursRemaining).toBe(0);
    expect(convoy.status).toBe('atSea');
    expect(() => validateWorldState(restored)).not.toThrow();
    stepMovement(restored, 100);
    expect(convoy.status).toBe('disembarking');

    convoy.navalCrossing!.hoursRemaining = -0.01;
    const landed = { ...restored, state: deserializeGameState(serializeGameState(restored.state)) };
    stepMovement(landed, 0.01);
    expect(landed.state.armies[army.id]).toMatchObject({
      status: 'idle', x: 1000, order: null, navalCrossing: null, transport: null, units: cargo,
    });
    expect(() => validateWorldState(landed)).not.toThrow();
  });

  it('stops a ferry crossing at a stationary submarine concealed along the route', () => {
    const convoy = seaArmy();
    const c = ctx(convoy);
    c.state.countries[2] = { ...c.state.countries[1], id: 2 };
    Object.assign(c.state, { fogOfWar: true });
    setRelation(c.state, 1, 2, 'war');
    Object.assign(c.world, { provinceAt: (x: number) => x < 100 ? 10 : x > 900 ? 20 : -1 });
    const sub = c.state.armies.sub = { ...seaArmy(), id: 'sub', ownerCountryId: 2, x: 500,
      status: 'atSea', units: [makeGroup('submarine', 1)] };

    expect(issueMoveOrder(c, convoy.id, 1000, 0).ok).toBe(true);
    stepMovement(c, 1);
    stepMovement(c, NAVAL_DWELL_HOURS + 1);
    stepMovement(c, 30);
    expect(convoy).toMatchObject({ status: 'atSea', x: 474 });
    stepCombat(c, 0.1);
    expect(convoy.transport!.cargo[0].shipHp.some(hp => hp < 100)).toBe(true);
    expect(sub.units[0].hp).toBeLessThan(170);
  });

  it('keeps a militia capture order when disembarking at the targeted province', () => {
    const militia = seaArmy();
    militia.units = [makeGroup('militia', 3)];
    const c = ctx(militia);
    c.state.countries[2] = { ...c.state.countries[1], id: 2 };
    c.state.provinceOwners[20] = 2;
    setRelation(c.state, 1, 2, 'war');
    expect(applyCommand(c, {
      type: 'attackArmy', countryId: 1, armyId: militia.id, target: { kind: 'province', provinceId: 20 },
    }).ok).toBe(true);
    stepMovement(c, 1);
    stepMovement(c, NAVAL_DWELL_HOURS + 1);
    stepMovement(c, 30);
    expect(militia.status).toBe('disembarking');
    expect(stepCapture(c)).toEqual([]);
    stepMovement(c, NAVAL_DWELL_HOURS + 1);
    expect(stepCapture(c)).toEqual([{ provinceId: 20, fromCountryId: 2, toCountryId: 1 }]);
  });

  it('carries aircraft trucks across a sea crossing and restores the same aircraft at the destination airbase', () => {
    const wing = seaArmy();
    wing.air = { mode: 'truck' };
    wing.units = [makeGroup('light-fighter-l3', 1, 0.75)];
    wing.units[0].experience = 9;
    const c = ctx(wing);
    c.state.provinceOwners[20] = 1;
    c.state.provinceBuildings[20] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 1 };
    const before = structuredClone(wing.units);
    expect(issueMoveOrder(c, wing.id, 1000, 0).ok).toBe(true);
    stepMovement(c, 1);
    stepMovement(c, NAVAL_DWELL_HOURS);
    expect(wing.transport?.cargo[0].cargoTypeId).toBe('light-fighter-l3');
    expect(wing.status).toBe('atSea');
    const restore = { ...c, state: deserializeGameState(serializeGameState(c.state)) };
    const arrived = restore.state.armies[wing.id];
    for (let i = 0; i < 100 && arrived.status !== 'idle'; i += 1) stepMovement(restore, 5);
    expect(arrived.transport).toBeNull();
    stepAirMovement(restore, 0.1, 0.02);
    expect(arrived.air).toMatchObject({ mode: 'grounded', homeProvinceId: 20, refuelRemaining: 2 });
    expect(arrived.units).toEqual(before);
  });

  it('keeps convoy orders locked during embarkation and allows a stop and U-turn underway', () => {
    const army = seaArmy();
    const c = ctx(army);
    issueMoveOrder(c, 'a1', 1000, 0);
    stepMovement(c, 1);
    expect(issueStop(c, 'a1')).toBe(false);
    expect(issueMoveOrder(c, 'a1', 0, 0).ok).toBe(false);

    stepMovement(c, NAVAL_DWELL_HOURS);
    stepMovement(c, 4);
    const originalPosition = army.x;
    expect(originalPosition).toBeGreaterThan(0);
    const cargo = structuredClone(army.transport);
    expect(applyCommand(c, { type: 'stopArmy', armyId: army.id, countryId: 1 }).ok).toBe(true);
    stepMovement(c, 1);
    expect(army.x).toBe(originalPosition);
    expect(army.order).toBeNull();

    const loaded = { ...c, state: deserializeGameState(serializeGameState(c.state)) };
    validateWorldState(loaded);
    const convoy = loaded.state.armies[army.id];
    expect(issueMoveOrder(loaded, convoy.id, 0, 0).ok).toBe(true);
    expect(convoy.navalCrossing?.returningToAnchor).toBe(true);
    expect(convoy.transport).toEqual(cargo);
    validateWorldState(loaded);
    stepMovement(loaded, 0.1);
    expect(convoy.x).toBeLessThan(originalPosition);
    for (let i = 0; i < 20 && convoy.order; i++) stepMovement(loaded, 1);
    expect([convoy.x, convoy.status, convoy.transport]).toEqual([0, 'idle', null]);
  });

  it('retargets through the forward anchor and runs queued orders from an offshore stop', () => {
    const army = seaArmy();
    const base = ctx(army);
    const c: SimContext = { ...base, world: { ...base.world,
      provinceAt: (x: number) => x < 20 ? 10 : x > 992 && x < 1008 ? 20 : -1,
      terrainClassAt: () => TERRAIN_CLASS.water,
    } };
    expect(issueMoveOrder(c, army.id, 1000, 0).ok).toBe(true);
    stepMovement(c, 1);
    stepMovement(c, NAVAL_DWELL_HOURS);
    stepMovement(c, 5);
    const position = army.x;
    const transport = army.transport;
    expect(applyCommand(c, { type: 'moveArmy', armyId: army.id, countryId: 1, x: 850, z: 100 }).ok).toBe(true);
    expect(army.order?.path).toEqual([1]);
    expect(army.x).toBe(position);
    expect(army.transport).toBe(transport);
    expect(applyCommand(c, { type: 'moveArmy', armyId: army.id, countryId: 1, x: 1000, z: 0, enqueue: true }).ok).toBe(true);
    for (let i = 0; i < 20 && army.order; i++) stepMovement(c, 1);
    expect([army.x, army.z, army.status]).toEqual([850, 100, 'atSea']);
    expect(army.transport).toBe(transport);
    advanceQueuedArmyOrders(c);
    expect(army.order?.destX).toBe(1000);
    expect(army.queuedOrders).toEqual([]);
    validateWorldState(c);
    for (let i = 0; i < 20 && army.order; i++) stepMovement(c, 1);
    expect([army.x, army.z, army.status]).toEqual([1000, 0, 'idle']);
  });

  it('snapshots naval technology and moves at transport speed without a road bonus', () => {
    const army = seaArmy();
    const c = ctx(army);
    c.state.countries[1].technologies = {
      ...initialTechnologyLevels(), navy: 3,
    };
    issueMoveOrder(c, 'a1', 1000, 0);
    stepMovement(c, 1);
    expect(army.transport?.level).toBe(3);

    // Research completed after embark begins does not refit ships mid-voyage.
    c.state.countries[1].technologies.navy = 8;
    stepMovement(c, NAVAL_DWELL_HOURS + 0.01);
    expect(army.status).toBe('atSea');
    expect(army.transport?.level).toBe(3);

    stepMovement(c, 1);
    expect(army.x).toBeCloseTo(108, 6);
    expect(() => validateWorldState(c)).not.toThrow();
  });
});
