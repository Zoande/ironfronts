import { describe, expect, it } from 'vitest';
import { stepCapture, stepCombat } from '../../src/game/combat';
import { issueAttack } from '../../src/game/commands/attack';
import { combatDomain } from '../../src/game/naval/transport';
import { queueBuilding, stepConstruction } from '../../src/game/construction';
import { queueUnit, stepProduction, unitProductionWorkRate } from '../../src/game/production';
import { parseGameState } from '../../src/game/state-schema';
import { issueMoveOrder } from '../../src/game/movement/orders';
import { applyCommand } from '../../src/game/commands';
import { reconcileAirbases } from '../../src/game/air/emergency';
import { stepAirMovement } from '../../src/game/air/operations';
import { aiMemory, assess, indexArmies, indexProvinces } from '../../src/game/ai/assessment';
import { commandAirForces, developAirForces } from '../../src/game/ai/policies/air-warfare';
import { projectArmyView } from '../../src/game/player-view';
import { stepMovement } from '../../src/game/units/movement';
import { army, fixture } from '../helpers/simulation';

describe('air combat domains', () => {
  it('has AI build a base, train an aircraft and an AA battery, then choose air missions', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    country.phase = 2;
    country.controller = 'ai';
    Object.assign(country.stockpile, { funds: 25000, stone: 5000, metal: 3000, oil: 1000, manpower: 500 });
    const situation = () => assess(ctx, aiMemory(ctx.state), 1, indexArmies(ctx.state), indexProvinces(ctx));
    developAirForces(ctx, situation(), []);
    expect(ctx.state.constructionQueues[10]).toMatchObject([{ buildingId: 'airbase' }]);
    stepConstruction(ctx, 10);
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 1, missileSite: 0 };
    ctx.state.relations['1:2'] = 'war';
    const enemy = army('enemy', 2, 180, 100, 0, 'light-fighter', 1);
    enemy.air = { mode: 'airborne' };
    ctx.state.armies.enemy = enemy;
    developAirForces(ctx, situation(), [enemy]);
    expect(ctx.state.productionQueues[10][0].unitTypeId).toBe('light-fighter');
    expect(ctx.state.productionQueues[11][0].unitTypeId).toBe('anti-air');
    const produced = stepProduction(ctx, 20).find(order => order.unitTypeId === 'light-fighter')!;
    const wing = ctx.state.armies[produced.armyId];
    expect(situation().armies).not.toContain(wing);
    commandAirForces(ctx, situation(), [wing], [enemy]);
    expect(wing.air?.mission).toMatchObject({ kind: 'attack', targetArmyId: enemy.id });

    const patrol = army('patrol', 1, 100, 100, 0, 'light-fighter', 1);
    patrol.air = { mode: 'grounded', homeProvinceId: 10 };
    const other = army('other', 2, 125, 100);
    ctx.state.armies = { ...ctx.state.armies, patrol, other };
    commandAirForces(ctx, situation(), [patrol], [enemy, other]);
    expect(patrol.air.mission).toEqual({ kind: 'patrol', center: { x: 100, z: 100 } });
  });

  it('diverts after home capture and refuels at the closest reachable Airbase', () => {
    const ctx = fixture();
    ctx.state.provinceOwners[10] = 2;
    ctx.state.provinceBuildings[10].airbase = 1;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 2 };
    const wing = army('wing', 1, 200, 100, 0, 'light-fighter', 1);
    wing.air = { mode: 'airborne', homeProvinceId: 10, mission: { kind: 'patrol', center: { x: 200, z: 100 } } };
    ctx.state.armies.wing = wing;
    expect(reconcileAirbases(ctx)).toMatchObject([{ kind: 'airEmergency', action: 'diverted' }]);
    expect(wing.air.mission).toEqual({ kind: 'divert', provinceId: 11 });
    expect(reconcileAirbases(ctx)).toEqual([]);
    stepAirMovement(ctx, 0.2, 0.04);
    expect(wing.air).toMatchObject({ mode: 'grounded', homeProvinceId: 11, refuelRemaining: 1.2 });
  });

  it('uses deterministic maximum-HP crash damage, preserves survivors, and never damages grounded aircraft', () => {
    const ctx = fixture();
    ctx.state.provinceOwners[10] = 2;
    ctx.state.provinceBuildings[10].airbase = 0;
    const wing = army('healthy', 1, 200, 100, 0, 'light-fighter', 1);
    const hurt = army('hurt', 1, 200, 100, 0, 'light-fighter', 1);
    const parked = army('parked', 1, 100, 100, 0, 'light-fighter', 1);
    wing.air = { mode: 'airborne', homeProvinceId: 10 };
    hurt.air = { mode: 'airborne', homeProvinceId: 10 };
    hurt.units[0].hp = 30;
    parked.air = { mode: 'grounded', homeProvinceId: 10 };
    ctx.state.armies = { healthy: wing, hurt, parked };
    const copy = { ...ctx, state: parseGameState(ctx.state) };
    const outcomes = reconcileAirbases(ctx);
    expect(outcomes.map(event => event.kind === 'airEmergency' ? event.action : undefined)).toEqual(['crashed', 'lost', 'evacuated']);
    expect(reconcileAirbases(copy)).toEqual(outcomes);
    expect(wing.air.mode).toBe('truck');
    expect(wing.units[0].hp).toBeGreaterThanOrEqual(20);
    expect(wing.units[0].hp).toBeLessThanOrEqual(70);
    expect(wing.units[0].hp).toBe(copy.state.armies.healthy.units[0].hp);
    expect(ctx.state.armies.hurt).toBeUndefined();
    expect(parked.units[0].hp).toBe(100);
    expect(parked.air.mode).toBe('truck');
  });

  it('patrols indefinitely with full coverage of each hostile group and additive dedicated AA', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10].airbase = 1;
    const wing = army('wing', 1, 100, 100, 0, 'medium-bomber', 1);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    const a = army('a', 2, 200, 125, 0, 'infantry', 1);
    const b = army('b', 2, 240, 100, 0, 'infantry', 1);
    const gun = army('gun', 2, 290, 100, 0, 'anti-air', 1);
    const neutral = army('neutral', 3, 240, 110, 0, 'infantry', 1);
    ctx.state.armies = { wing, a, b, gun, neutral };
    ctx.state.relations['1:2'] = 'war';
    const command = { type: 'patrolArmy', countryId: 1, armyId: wing.id, x: 200, z: 100 } as const;
    expect(applyCommand(ctx, { ...command, x: 1020 }).ok).toBe(false);
    expect(applyCommand(ctx, command).ok).toBe(true);
    stepAirMovement(ctx, 0.3, 0.06);
    stepCombat(ctx, 0.1);
    expect(a.units[0].hp).toBe(95);
    expect(b.units[0].hp).toBe(95);
    expect(neutral.units[0].hp).toBe(100);
    expect(gun.units[0].hp).toBe(85);
    expect(wing.units[0].hp).toBeCloseTo(160 - 0.025 * (4 + 4 + 25) - 0.1 * 150);
    stepAirMovement(ctx, 100, 20);
    expect(wing.air).toMatchObject({ mode: 'airborne', mission: { kind: 'patrol' } });
    expect(wing.air.refuelRemaining).toBeUndefined();
  });

  it('counts opposing patrols once per pair and requires a formation to enter the other patrol', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10].airbase = 1;
    ctx.state.provinceOwners[11] = 2;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 1 };
    const a = army('a', 1, 100, 100, 0, 'light-fighter', 1);
    const b = army('b', 2, 250, 100, 1, 'light-fighter', 1);
    a.air = { mode: 'airborne', homeProvinceId: 10, mission: { kind: 'patrol', center: { x: 100, z: 100 } } };
    b.air = { mode: 'airborne', homeProvinceId: 11, mission: { kind: 'patrol', center: { x: 250, z: 100 } } };
    ctx.state.armies = { a, b };
    ctx.state.relations['1:2'] = 'war';
    stepCombat(ctx, 0.1);
    expect(a.units[0].hp).toBe(100);
    expect(b.units[0].hp).toBe(100);
    b.x = 150;
    b.air.mission = { kind: 'patrol', center: { x: 150, z: 100 } };
    stepCombat(ctx, 0.1);
    expect(a.units[0].hp).toBe(97.75);
    expect(b.units[0].hp).toBe(97.75);
  });

  it('flies one attack pass, receives return fire, and can repeat only after landing and refuelling', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10].airbase = 1;
    const bomber = army('bomber', 1, 100, 100, 0, 'medium-bomber', 1);
    bomber.air = { mode: 'grounded', homeProvinceId: 10 };
    const infantry = army('infantry', 2, 200, 100, 0, 'infantry', 6);
    ctx.state.armies = { bomber, infantry };
    ctx.state.relations['1:2'] = 'war';
    const order = { type: 'attackArmy', countryId: 1, armyId: 'bomber', target: { kind: 'army', armyId: 'infantry' }, repeat: true } as const;
    expect(issueAttack(ctx, order).ok).toBe(true);
    stepAirMovement(ctx, 0.2, 0.04);
    stepCombat(ctx, 0.04);
    expect(infantry.units[0].hp).toBe(400);
    expect(infantry.battleFrontIds).toEqual([]);
    expect(bomber.units[0].hp).toBeLessThan(160);
    expect(bomber.air.mission?.kind).toBe('return');
    expect(issueAttack(ctx, order).ok).toBe(true);
    stepCombat(ctx, 0.04);
    expect(infantry.units[0].hp).toBe(400);
    stepAirMovement(ctx, 0.2, 0.04);
    expect(bomber.air).toMatchObject({ mode: 'grounded', refuelRemaining: 2 });
    const restored = { ...ctx, state: parseGameState(ctx.state) };
    stepAirMovement(restored, 1, 2);
    expect(restored.state.armies.bomber.air).toMatchObject({ mode: 'airborne', mission: { kind: 'attack', repeat: true } });
  });

  it('resolves reciprocal interception once and preserves a defender’s unrelated flight', () => {
    const ctx = fixture();
    ctx.state.provinceOwners[10] = 1;
    ctx.state.provinceOwners[11] = 2;
    ctx.state.provinceBuildings[10].airbase = 1;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 1 };
    const a = army('a', 1, 170, 100, 0, 'light-fighter', 1);
    const b = army('b', 2, 180, 100, 1, 'light-fighter', 1);
    a.air = { mode: 'airborne', homeProvinceId: 10, mission: { kind: 'attack', targetArmyId: 'b', repeat: false } };
    b.air = { mode: 'airborne', homeProvinceId: 11, mission: { kind: 'attack', targetArmyId: 'a', repeat: false } };
    ctx.state.armies = { a, b };
    ctx.state.relations['1:2'] = 'war';
    stepCombat(ctx, 0.01);
    expect(a.units[0].hp).toBe(10);
    expect(b.units[0].hp).toBe(10);
    expect(a.air.mission?.kind).toBe('return');
    expect(b.air.mission?.kind).toBe('return');

    a.units[0].hp = b.units[0].hp = 100;
    a.air.mission = { kind: 'attack', targetArmyId: 'b', repeat: false };
    b.air.mission = { kind: 'transfer', provinceId: 11 };
    stepCombat(ctx, 0.01);
    expect(a.units[0].hp).toBe(10);
    expect(b.units[0].hp).toBe(10);
    expect(b.air.mission).toEqual({ kind: 'transfer', provinceId: 11 });
  });

  it('moves damaged veteran aircraft by truck to an ordinary province and prepares them back at their airbase', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinceAt: (x: number) => x < 170 ? 10 : 11 } };
    ctx.state.provinceBuildings[10].airbase = 1;
    const wing = army('wing', 1, 100, 100, 0, 'light-fighter-l3', 1);
    wing.units[0].hp = 80;
    wing.units[0].experience = 9;
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    ctx.state.armies.wing = wing;
    ctx.state.armies.infantry = army('infantry', 1, 300, 100, 1);
    expect(issueMoveOrder(ctx, 'wing', 300, 100).ok).toBe(true);
    expect(wing.air?.mode).toBe('truck');
    stepMovement(ctx, 3);
    expect(wing).toMatchObject({ x: 300, air: { mode: 'truck' }, units: [{ typeId: 'light-fighter-l3', hp: 80, experience: 9 }] });
    expect(ctx.state.armies.infantry.units[0].count).toBe(3);
    expect(issueMoveOrder(ctx, 'wing', 100, 100).ok).toBe(true);
    stepMovement(ctx, 3);
    stepAirMovement(ctx, 0.001, 0.001);
    expect(wing.air).toMatchObject({ mode: 'grounded', homeProvinceId: 10, refuelRemaining: 2 });
  });

  it('flies directly over water, rebases, and preserves mandatory refuelling through a save', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinceAt: (x: number) => x < 130 ? 10 : x < 270 ? -1 : 11 } };
    ctx.state.provinceBuildings[10].airbase = 1;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 3 };
    const wing = army('wing', 1, 100, 100, 0, 'light-fighter', 1);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    ctx.state.armies.wing = wing;
    expect(issueMoveOrder(ctx, 'wing', 300, 100).ok).toBe(true);
    stepAirMovement(ctx, 0.125, 0.025);
    expect(wing).toMatchObject({ x: 200, air: { mode: 'airborne', homeProvinceId: 10 } });
    expect(projectArmyView(ctx.state, ctx.world, 1, 'wing')?.moveOrder).toEqual({ x: 300, z: 100 });
    expect(projectArmyView(ctx.state, ctx.world, 2, 'wing')?.air).toBeUndefined();
    stepAirMovement(ctx, 0.125, 0.025);
    expect(wing.air).toMatchObject({ mode: 'grounded', homeProvinceId: 11, refuelRemaining: 0.8 });

    expect(issueMoveOrder(ctx, 'wing', 100, 100).ok).toBe(true);
    const restored = { ...ctx, state: parseGameState(ctx.state) };
    stepAirMovement(restored, 0.1, 0.4);
    expect(restored.state.armies.wing.air).toMatchObject({ mode: 'grounded', refuelRemaining: 0.4 });
    stepAirMovement(restored, 0.1, 0.4);
    expect(restored.state.armies.wing.air).toMatchObject({ mode: 'airborne', mission: { kind: 'transfer', provinceId: 10 } });
  });

  it('builds rural airbases from Phase II and trains aircraft into a separate grounded formation', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinces: sim.world.provinces.map(province => ({ ...province, urban: false })) } };
    const country = ctx.state.countries[1];
    Object.assign(country.stockpile, { funds: 25000, stone: 5000, metal: 3000, oil: 1000, manpower: 500 });
    expect(queueBuilding(ctx, 10, 'airbase', 1).ok).toBe(false);
    country.phase = 2;
    expect(queueBuilding(ctx, 10, 'airbase', 1).ok).toBe(true);
    expect(stepConstruction(ctx, 7)).toMatchObject([{ buildingId: 'airbase' }]);
    ctx.state.armies.land = army('land', 1);
    expect(queueUnit(ctx, 10, 'heavy-bomber', 1).ok).toBe(false);
    expect(queueUnit(ctx, 10, 'light-fighter', 1).ok).toBe(true);
    const [finished] = stepProduction(ctx, 2.5);
    expect(ctx.state.armies[finished.armyId]).toMatchObject({
      air: { mode: 'grounded', homeProvinceId: 10 }, units: [{ typeId: 'light-fighter', count: 1, hp: 100 }],
    });
    expect(ctx.state.armies.land.units).toHaveLength(1);
    expect(parseGameState(ctx.state).armies[finished.armyId].air).toEqual({ mode: 'grounded', homeProvinceId: 10 });
    ctx.state.provinceBuildings[10].airbase = 3;
    expect(unitProductionWorkRate(ctx, 10, 'light-fighter')).toBe(2);
  });

  it('keeps flights out of surface close combat and ordinary bombardment', () => {
    const ctx = fixture();
    const wing = army('wing', 1);
    wing.air = { mode: 'airborne' };
    const guns = army('guns', 2, 101, 100, 0, 'artillery');
    const fleet = army('fleet', 2, 108, 100, 0, 'battleship');
    fleet.status = 'atSea';
    ctx.state.armies = { wing, guns, fleet };
    ctx.state.relations['1:2'] = 'war';
    expect(combatDomain(wing)).toBe('air');
    expect(issueAttack(ctx, { type: 'attackArmy', countryId: 2, armyId: guns.id,
      target: { kind: 'army', armyId: wing.id } }).ok).toBe(false);
    stepCombat(ctx, 0.1);
    expect(wing.units[0].hp).toBe(300);
    expect(wing.battleFrontIds).toEqual([]);

    wing.air.mode = 'grounded';
    stepCombat(ctx, 0.1);
    expect(wing.units[0].hp).toBeLessThan(300);
  });

  it.each(['airborne', 'grounded', 'truck'] as const)('cannot capture in %s mode', (mode) => {
    const ctx = fixture();
    const wing = army('wing', 2);
    wing.air = { mode };
    ctx.state.armies = { wing };
    ctx.state.relations['1:2'] = 'war';
    expect(stepCapture(ctx)).toEqual([]);
    expect(ctx.state.provinceOwners[10]).toBe(1);
  });

  it.each([['anti-air', 150], ['cruiser', 180]] as const)('%s fires at airborne aircraft without taking return damage', (type, damage) => {
    const ctx = fixture();
    const gun = army('gun', 1, 100, 100, 0, type, 1);
    if (type === 'cruiser') gun.status = 'atSea';
    const wing = army('wing', 2, 200, 100);
    wing.air = { mode: 'airborne' };
    ctx.state.armies = { gun, wing };
    ctx.state.relations['1:2'] = 'war';
    const before = gun.units[0].hp;
    stepCombat(ctx, 0.1);
    expect(wing.units[0].hp).toBeCloseTo(300 - damage * 0.1);
    expect(gun.units[0].hp).toBe(before);
  });

  it('lets dedicated AA focus one detected target and resume automatic targeting when it leaves', () => {
    const ctx = fixture();
    const gun = army('gun', 1, 100, 100, 0, 'anti-air', 1);
    const near = army('near', 2, 170, 100, 0, 'light-fighter', 1);
    const far = army('far', 2, 200, 100, 0, 'light-fighter', 1);
    near.air = { mode: 'airborne' };
    far.air = { mode: 'airborne' };
    ctx.state.armies = { gun, near, far };
    ctx.state.relations['1:2'] = 'war';
    expect(issueAttack(ctx, { type: 'attackArmy', countryId: 1, armyId: gun.id,
      target: { kind: 'army', armyId: far.id } }).ok).toBe(true);
    expect(parseGameState(ctx.state).armies.gun.airDefenseTargetArmyId).toBe(far.id);
    ctx.state.simulationTick = 10;
    expect(stepCombat(ctx, 0.1)).toMatchObject([{ kind: 'bombardment', weapon: 'antiAir', targetArmyId: far.id }]);
    expect(near.units[0].hp).toBe(100);
    expect(far.units[0].hp).toBe(85);
    far.x = 400;
    stepCombat(ctx, 0.1);
    expect(gun.airDefenseTargetArmyId).toBeUndefined();
    expect(near.units[0].hp).toBe(85);
    expect(far.units[0].hp).toBe(85);
  });

  it('merges a transfer into an idle wing at the destination and preserves refuelling and HP', () => {
    const ctx = fixture();
    ctx.world.provinceAt = (x) => x < 200 ? 10 : 11;
    ctx.state.provinceBuildings[10].airbase = 1;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 2 };
    const transferring = army('transferring', 1, 100, 100, 0, 'light-fighter', 1);
    const parked = army('parked', 1, 300, 100, 1, 'light-fighter', 1);
    transferring.units[0].hp = 55;
    transferring.air = { mode: 'grounded', homeProvinceId: 10 };
    parked.air = { mode: 'grounded', homeProvinceId: 11 };
    ctx.state.armies = { transferring, parked };
    expect(issueMoveOrder(ctx, transferring.id, 300, 100).ok).toBe(true);
    stepAirMovement(ctx, 0.3, 0.06);
    expect(ctx.state.armies.transferring).toBeUndefined();
    expect(parked.units[0]).toMatchObject({ count: 2, hp: 155 });
    expect(parked.air).toMatchObject({ mode: 'grounded', homeProvinceId: 11, refuelRemaining: 1.2 });
  });

  it('lets cruisers bombard surface ships without targeting submarines beyond close range', () => {
    const ctx = fixture();
    const fleet = army('fleet', 1, 100, 100, 0, 'cruiser', 1);
    const target = army('target', 2, 170, 100, 0, 'destroyer', 1);
    const submarine = army('submarine', 2, 160, 100, 0, 'submarine', 1);
    for (const ship of [fleet, target, submarine]) ship.status = 'atSea';
    ctx.state.armies = { fleet, target, submarine };
    ctx.state.relations['1:2'] = 'war';
    stepCombat(ctx, 0.1);
    expect(submarine.units[0].hp).toBe(170);
    expect(target.units[0].hp).toBeCloseTo(285);
  });
});
