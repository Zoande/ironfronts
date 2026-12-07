import { describe, expect, it } from 'vitest';
import { army, fixture } from '../helpers/simulation';
import { applyCommand, advanceQueuedArmyOrders } from '../../src/game/commands';
import type { GameCommand } from '../../src/game/commands/types';
import { stepAirMovement } from '../../src/game/air/operations';
import { projectArmyView } from '../../src/game/player-view';
import { armyCommandAvailability, pendingAirOrderLabel } from '../../src/app/selection-views';
import { stepCombat } from '../../src/game/combat';
import { stepNavalCombat } from '../../src/game/combat/naval';
import { stepMovement } from '../../src/game/units/movement';
import { mergeCoLocatedFormations } from '../../src/game/units/formation-merging';
import { createTransportManifestation, syncCargoFromTransport } from '../../src/game/naval/transport';
import { parseGameState } from '../../src/game/state-schema';
import { validateWorldState } from '../../src/game/state-invariants';
import { GameSession } from '../../src/game/session/game-session';
import type { ProjectedArmy } from '../../packages/protocol/src/projection';
import { hasPassage } from '../../src/game/diplomacy/treaty-effects';
import { ensureArmyRuntimeState } from '../../src/game/units/army';

function airFixture() {
  const c = fixture();
  Object.assign(c.world, { provinceAt: (x: number) => x < 200 ? 10 : x < 400 ? 11 : 13 });
  c.state.provinceBuildings[10].airbase = 1;
  c.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 1 };
  const wing = army('wing', 1, 100, 100, 0, 'light-fighter', 1);
  wing.air = { mode: 'grounded', homeProvinceId: 10, refuelRemaining: 1, refuelTotal: 2 };
  c.state.armies.wing = wing;
  c.state.armies.enemy = army('enemy', 2, 160, 100);
  c.state.relations['1:2'] = 'war';
  return { c, wing };
}

describe('air order projection and cancellation', () => {
  const orders: Array<[string, GameCommand]> = [
    ['patrol', { type: 'patrolArmy', countryId: 1, armyId: 'wing', x: 150, z: 100 }],
    ['repeat attack', { type: 'attackArmy', countryId: 1, armyId: 'wing', target: { kind: 'army', armyId: 'enemy' }, repeat: true }],
    ['transfer', { type: 'moveArmy', countryId: 1, armyId: 'wing', x: 300, z: 100 }],
    ['truck move', { type: 'moveArmy', countryId: 1, armyId: 'wing', x: 500, z: 100 }],
  ];
  it.each(orders)('shows and cancels a refueling %s without launching afterwards', (_, command) => {
    const { c, wing } = airFixture();
    expect(applyCommand(c, command).ok).toBe(true);
    const own = projectArmyView(c.state, c.world, 1, wing.id)! as ProjectedArmy;
    expect(own.air?.pendingMission ?? own.air?.pendingGroundOrder).toBeDefined();
    expect(pendingAirOrderLabel(own.air)).toContain('queued');
    expect(armyCommandAvailability(own, true, null).canStop).toBe(true);
    const foreign = projectArmyView(c.state, c.world, 2, wing.id)!;
    expect(foreign.air?.pendingMission).toBeUndefined();
    expect(foreign.air?.pendingGroundOrder).toBeUndefined();
    expect(applyCommand(c, { type: 'stopArmy', countryId: 1, armyId: wing.id }).ok).toBe(true);
    stepAirMovement(c, 10, 10);
    expect(wing.air).toMatchObject({ mode: 'grounded' });
    expect(wing.air?.queued).toBeUndefined();
    expect(wing.air?.groundOrder).toBeUndefined();
    expect(wing.air?.mission).toBeUndefined();
    expect(wing.order).toBeNull();
  });

  it('appends behind an indefinite patrol, preserving active intent and cancellation', () => {
    const { c, wing } = airFixture();
    wing.air!.refuelRemaining = 0;
    expect(applyCommand(c, { type: 'patrolArmy', countryId: 1, armyId: wing.id, x: 150, z: 100 }).ok).toBe(true);
    stepAirMovement(c, 1, 0.1);
    expect(wing.status).toBe('idle');
    for (const x of [300, 500]) expect(applyCommand(c, { type: 'moveArmy', countryId: 1,
      armyId: wing.id, x, z: 100, enqueue: true }).ok).toBe(true);
    advanceQueuedArmyOrders(c);
    expect(wing.air?.mission?.kind).toBe('patrol');
    expect(wing.queuedOrders).toEqual([{ kind: 'move', x: 300, z: 100 }, { kind: 'move', x: 500, z: 100 }]);
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: wing.id, x: NaN, z: 100, enqueue: true }).ok).toBe(false);
    expect(wing.queuedOrders).toHaveLength(2);
    expect(applyCommand(c, { type: 'stopArmy', countryId: 1, armyId: wing.id }).ok).toBe(true);
    expect(wing.queuedOrders).toEqual([]);
    expect(wing.air?.mission?.kind).toBe('return');
  });

  it('retains two Shift orders during refueling and starts only the first after preparation', () => {
    const { c, wing } = airFixture();
    for (const x of [300, 500]) expect(applyCommand(c, { type: 'moveArmy', countryId: 1,
      armyId: wing.id, x, z: 100, enqueue: true }).ok).toBe(true);
    advanceQueuedArmyOrders(c);
    expect(wing.queuedOrders).toHaveLength(2);
    stepAirMovement(c, 0, 1);
    advanceQueuedArmyOrders(c);
    expect(wing.air?.mission).toMatchObject({ kind: 'transfer', provinceId: 11 });
    expect(wing.queuedOrders).toEqual([{ kind: 'move', x: 500, z: 100 }]);
  });
});

it('Stop clears land artillery priority while allowing ordinary automatic targeting', () => {
  const c = fixture(); c.state.relations['1:2'] = 'war';
  const battery = army('battery', 1, 100, 100, 0, 'artillery', 1);
  const near = army('near', 2, 170, 100, 0, 'infantry', 10);
  const far = army('far', 2, 210, 100, 0, 'infantry', 10);
  c.state.armies = { battery, near, far };
  expect(applyCommand(c, { type: 'attackArmy', countryId: 1, armyId: battery.id, target: { kind: 'army', armyId: far.id } }).ok).toBe(true);
  expect(applyCommand(c, { type: 'stopArmy', countryId: 1, armyId: battery.id }).ok).toBe(true);
  expect(battery.artillery).toEqual({ targetArmyId: null, manualTarget: false });
  stepCombat(c, 0.1);
  expect(near.units[0].hp).toBeLessThan(1000);
  expect(far.units[0].hp).toBe(1000);
  expect(battery.artillery).toEqual({ targetArmyId: near.id, manualTarget: false });
});

function treaty(c: ReturnType<typeof fixture>, from: number, to: number, kind: 'rightOfWay' | 'peace') {
  if (kind === 'peace') c.state.relations[[from, to].sort((a, b) => a - b).join(':')] = 'war';
  const proposal = applyCommand(c, { type: 'proposeTreaty', countryId: from, targetCountryId: to, kind, durationDays: 1 });
  expect(proposal.ok).toBe(true);
  expect(applyCommand(c, { type: 'respondTreaty', countryId: to, treatyId: proposal.orderId!, action: 'accept' }).ok).toBe(true);
}

describe('movement authorization', () => {
  it.each([false, true])('uses unilateral passage without declaring war (peace=%s)', peace => {
    const c = fixture();
    Object.assign(c.world, { provinceAt: (x: number) => x < 200 ? 10 : 11 });
    c.state.provinceOwners[11] = 2;
    c.state.armies.a = army();
    if (peace) treaty(c, 1, 2, 'peace');
    treaty(c, 2, 1, 'rightOfWay');
    expect(hasPassage(c.state, 1, 2)).toBe(true);
    const before = structuredClone(c.state.treaties);
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: 'a', x: 300, z: 100 }).ok).toBe(true);
    expect(c.state.relations['1:2']).not.toBe('war');
    expect(c.state.treaties).toEqual(before);
    expect(applyCommand(c, { type: 'attackArmy', countryId: 1, armyId: 'a', target: { kind: 'province', provinceId: 11 } }).ok).toBe(false);
  });
});

function escortFixture(owner = 1) {
  const c = fixture();
  Object.assign(c.world, { provinceAt: (x: number, z: number) => x < 600 && z >= 0 && z < 1000 ? 10 : -1,
    provinces: c.world.provinces.map((p, i) => i === 0 ? { ...p, coastal: true, center: [500, 100] } : p) });
  c.state.provinceOwners[10] = owner;
  const fleet = army('fleet', 1, 700, 100, 0, 'battleship', 1);
  const convoy = army('convoy', 1, 700, 100, 0, 'infantry', 3);
  fleet.status = convoy.status = 'atSea';
  convoy.transport = createTransportManifestation(convoy, 1);
  convoy.transport.cargo[0].shipHp = [25, 60, 100]; syncCargoFromTransport(convoy);
  c.state.armies = { fleet, convoy }; mergeCoLocatedFormations(c);
  return { c, fleet };
}

describe('accepted escort landing orders', () => {
  it('restores a detached convoy throughout offshore travel, unloading and exact-road arrival', () => {
    const { c, fleet } = escortFixture();
    const result = applyCommand(c, { type: 'splitArmy', countryId: 1, armyId: fleet.id,
      groups: [{ typeId: 'infantry', count: 2 }], x: 400, z: 100 });
    expect(result.ok).toBe(true);
    const child = c.state.armies[result.armyId!];
    expect(child.graphNodeId).not.toBe(child.navalLandingNodeId);
    expect(child.order?.path).toHaveLength(1);
    const phases = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const restored = GameSession.restore(JSON.parse(JSON.stringify(c.state)), c.world);
      validateWorldState(restored);
      const saved = restored.state.armies[child.id];
      expect(saved.units[0]).toMatchObject({ count: 2, hp: 85 });
      expect(saved.order).toEqual(child.order);
      phases.add(child.status);
      if (!child.order) break;
      stepMovement(c, 0.25);
    }
    expect(phases).toEqual(new Set(['atSea', 'disembarking', 'moving', 'idle']));
    expect(child.x).toBe(400);
    expect(fleet.transport?.cargo[0].shipHp).toEqual([100]);
  });

  it.each([400, 500])('requests and applies neutral-port war confirmation for destination x=%s', x => {
    const { c, fleet } = escortFixture(2);
    const command = { type: 'splitArmy' as const, countryId: 1, armyId: fleet.id,
      groups: [{ typeId: 'infantry', count: 2 }], x, z: 100 };
    const before = structuredClone(fleet.units);
    expect(applyCommand(c, command)).toMatchObject({ ok: false, requiredWarCountryIds: [2] });
    expect(Object.keys(c.state.armies)).toEqual([fleet.id]);
    expect(fleet.units).toEqual(before);
    expect(c.state.relations['1:2']).not.toBe('war');
    expect(applyCommand(c, { ...command, confirmedWarCountryIds: [2] }).ok).toBe(true);
    expect(c.state.relations['1:2']).toBe('war');
    expect(() => GameSession.restore(JSON.parse(JSON.stringify(c.state)), c.world)).not.toThrow();
  });

  it('still considers a neutral port when many friendly ports have no road connection', () => {
    const { c, fleet } = escortFixture(2);
    const disconnected = Array.from({ length: 25 }, (_, i) => ({ ...c.world.provinces[0],
      id: 100 + i, center: [100, 400 + i * 20] as const }));
    for (const province of disconnected) c.state.provinceOwners[province.id] = 1;
    Object.assign(c.world, { provinces: [...c.world.provinces, ...disconnected],
      provinceAt: (x: number, z: number) => x >= 600 || z < 0 || z >= 1000 ? -1
        : z >= 400 && z < 900 ? 100 + Math.floor((z - 400) / 20) : 10 });
    expect(applyCommand(c, { type: 'splitArmy', countryId: 1, armyId: fleet.id,
      groups: [{ typeId: 'infantry', count: 2 }], x: 500, z: 100 }))
      .toMatchObject({ ok: false, requiredWarCountryIds: [2] });
    expect(c.state.relations['1:2']).not.toBe('war');
  });

  it('keeps peace-protected landings blocked without changing cargo or relations', () => {
    const { c, fleet } = escortFixture(2);
    treaty(c, 1, 2, 'peace');
    ensureArmyRuntimeState(fleet);
    const before = parseGameState(c.state);
    const result = applyCommand(c, { type: 'splitArmy', countryId: 1, armyId: fleet.id,
      groups: [{ typeId: 'infantry', count: 2 }], x: 500, z: 100, confirmedWarCountryIds: [2] });
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('treaty') });
    expect(parseGameState(c.state).armies).toEqual(before.armies);
    expect(c.state.relations).toEqual(before.relations);
  });
});

describe('spatial naval contact resolution', () => {
  it('clears stale naval targets in an all-land world without fighting land pairs', () => {
    const c = fixture(); c.state.relations['1:2'] = 'war';
    const a = army('a'), b = army('b', 2, 101);
    a.navalCombatTargetArmyId = b.id; c.state.armies = { a, b };
    expect(stepNavalCombat(c, 1, [])).toEqual(new Set());
    expect(a.navalCombatTargetArmyId).toBeNull();
    expect(a.units[0].hp).toBe(300); expect(b.units[0].hp).toBe(300);
  });

  it('finds coastal contacts across the world seam and excludes distant troops', () => {
    const c = fixture(); c.state.relations['1:2'] = 'war';
    const ship = army('ship', 1, 1995, 100, 0, 'destroyer', 1); ship.status = 'atSea';
    const coastal = army('coastal', 2, 5), far = army('far', 2, 100);
    c.state.armies = { ship, coastal, far };
    const fired = stepNavalCombat(c, 0.1, []);
    expect(fired).toEqual(new Set([ship.id, coastal.id]));
    expect(ship.navalCombatTargetArmyId).toBe(coastal.id);
    expect(coastal.navalCombatTargetArmyId).toBe(ship.id);
    expect(far.units[0].hp).toBe(300);
  });
});
