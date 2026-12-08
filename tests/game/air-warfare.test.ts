import { describe, expect, it } from 'vitest';
import { stepCapture, stepCombat } from '../../src/game/combat';
import { issueAttack } from '../../src/game/commands/attack';
import { areHostile } from '../../src/game/diplomacy/treaty-effects';
import { combatDomain } from '../../src/game/naval/transport';
import { BUILDINGS, queueBuilding, stepConstruction } from '../../src/game/construction';
import { queueUnit, stepProduction, unitProductionWorkRate, producibleUnits } from '../../src/game/production';
import { parseGameState } from '../../src/game/state-schema';
import { issueMoveOrder } from '../../src/game/movement/orders';
import { applyCommand } from '../../src/game/commands';
import { reconcileAirbases } from '../../src/game/air/emergency';
import { stepAirMovement } from '../../src/game/air/operations';
import { aiMemory, assess, indexArmies, indexProvinces } from '../../src/game/ai/assessment';
import { commandAirForces, developAirForces } from '../../src/game/ai/policies/air-warfare';
import { projectArmyView } from '../../src/game/player-view';
import { stepMovement } from '../../src/game/units/movement';
import { initialTechnologyLevels } from '../../src/game/technology';
import { army, fixture } from '../helpers/simulation';

describe('air combat domains', () => {
  it('has AI build a city aircraft factory, train an aircraft and an AA battery, then choose air missions', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    country.controller = 'ai';
    Object.assign(country.stockpile, { funds: 25000, stone: 5000, metal: 3000, oil: 1000, manpower: 500 });
    const situation = () => assess(ctx, aiMemory(ctx.state), 1, indexArmies(ctx.state), indexProvinces(ctx));
    developAirForces(ctx, situation(), []);
    expect(ctx.state.constructionQueues[10]).toMatchObject([{ buildingId: 'aircraftFactory' }]);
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

  it('trains the Naval Bomber at campaign start and uses friendly detection to strike submarines', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinceAt: (x: number) => x < 125 ? 10 : -1 } };
    Object.assign(ctx.state, { fogOfWar: true });
    const country = ctx.state.countries[1];
    Object.assign(country.stockpile, { funds: 12000, metal: 2200, oil: 1000, manpower: 500 });
    ctx.state.provinceBuildings[10].aircraftFactory = 1;
    expect(producibleUnits(ctx, 10, 1)).toContain('naval-bomber');
    const sub = army('sub', 2, 200, 100, 0, 'submarine', 1);
    sub.status = 'atSea';
    ctx.state.armies = { sub };
    ctx.state.relations['1:2'] = 'war';
    const situation = () => assess(ctx, aiMemory(ctx.state), 1, indexArmies(ctx.state), indexProvinces(ctx));
    // A visible surface threat justifies naval aircraft; the submerged target
    // itself cannot inform recruitment until friendly detection reveals it.
    const visibleFleet = army('visibleFleet', 2, 110, 100, 0, 'cruiser', 1);
    visibleFleet.status = 'atSea';
    ctx.state.armies.visibleFleet = visibleFleet;
    developAirForces(ctx, situation(), [sub]);
    expect(ctx.state.productionQueues[10][0].unitTypeId).toBe('naval-bomber');
    const [order] = stepProduction(ctx, 4.5);
    const wing = ctx.state.armies[order.armyId];
    delete ctx.state.armies.visibleFleet;
    expect(wing).toMatchObject({ air: { mode: 'grounded' }, units: [{ typeId: 'naval-bomber', hp: 100 }] });
    const attack = { type: 'attackArmy', countryId: 1, armyId: wing.id, target: { kind: 'army', armyId: sub.id } } as const;
    expect(issueAttack(ctx, attack).ok).toBe(false);
    const scout = army('scout', 1, 150, 100, 0, 'destroyer', 1);
    scout.status = 'atSea';
    ctx.state.armies.scout = scout;
    commandAirForces(ctx, situation(), [wing], [sub]);
    expect(wing.air?.mission).toMatchObject({ kind: 'attack', targetArmyId: sub.id });
    stepAirMovement(ctx, 0.2, 0.04);
    stepCombat(ctx, 0.04);
    expect(sub.units[0].hp).toBe(75);
    expect(wing.air?.mission?.kind).toBe('return');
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
    hurt.units[0].hp = 65 * 0.3;
    parked.air = { mode: 'grounded', homeProvinceId: 10 };
    ctx.state.armies = { healthy: wing, hurt, parked };
    const copy = { ...ctx, state: parseGameState(ctx.state) };
    const outcomes = reconcileAirbases(ctx);
    expect(outcomes.map(event => event.kind === 'airEmergency' ? event.action : undefined)).toEqual(['crashed', 'lost', 'evacuated']);
    expect(reconcileAirbases(copy)).toEqual(outcomes);
    expect(wing.air.mode).toBe('truck');
    expect(wing.units[0].hp).toBeGreaterThanOrEqual(13);
    expect(wing.units[0].hp).toBeLessThanOrEqual(45.5);
    expect(wing.units[0].hp).toBe(copy.state.armies.healthy.units[0].hp);
    expect(ctx.state.armies.hurt).toBeUndefined();
    expect(parked.units[0].hp).toBe(65);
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
    expect(a.units[0].hp).toBeCloseTo(99.4);
    expect(b.units[0].hp).toBeCloseTo(99.4);
    expect(neutral.units[0].hp).toBe(100);
    expect(gun.units[0].hp).toBeCloseTo(89.4);
    expect(wing.units[0].hp).toBeCloseTo(90 - 0.015 * (4 + 4 + 25) - 0.1 * 150);
    stepAirMovement(ctx, 100, 20);
    expect(wing.air).toMatchObject({ mode: 'airborne', mission: { kind: 'patrol' } });
    expect(wing.air.refuelRemaining).toBeUndefined();
  });

  it('checks ceasefire entry by the patrol center and permits peaceful neutral overflight', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinceAt: (x: number) => x >= 280 ? 11 : x >= 160 ? 12 : 10 } };
    ctx.state.provinceOwners[11] = 2;
    ctx.state.provinceOwners[12] = 3;
    ctx.state.provinceBuildings[10].airbase = 1;
    const wing = army('wing', 1, 100, 100, 0, 'light-fighter', 1);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    const stop = army('stop', 2, 300, 100, 1, 'infantry', 2);
    ctx.state.armies = { wing, stop };
    ctx.state.relations['1:2'] = 'war';
    const treaty = applyCommand(ctx, { type: 'proposeTreaty', kind: 'ceasefire', countryId: 1, targetCountryId: 2, durationDays: 2 });
    expect(treaty.ok).toBe(true);
    expect(applyCommand(ctx, { type: 'respondTreaty', countryId: 2, action: 'accept', treatyId: treaty.orderId! }).ok).toBe(true);
    const patrol = { type: 'patrolArmy', countryId: 1, armyId: wing.id, x: 240, z: 100 } as const;
    expect(applyCommand(ctx, patrol).ok).toBe(true);
    stepAirMovement(ctx, 0.4, 0.08);
    stepCombat(ctx, 1);
    expect(stop.units[0].hp).toBe(200);
    expect(areHostile(ctx.state, 1, 3)).toBe(false);
    expect(ctx.state.treaties?.[treaty.orderId!].status).toBe('active');
    expect(applyCommand(ctx, { ...patrol, x: 300 })).toMatchObject({ ok: false, requiredWarCountryIds: [2] });
    expect(applyCommand(ctx, { ...patrol, x: 300, confirmedWarCountryIds: [2] }).ok).toBe(true);
    stepAirMovement(ctx, 0.1, 0.02);
    expect(ctx.state.treaties?.[treaty.orderId!].status).toBe('breached');
    stepCombat(ctx, 0.1);
    expect(stop.units[0].hp).toBeLessThan(200);
  });

  it('lets a fast wing outrun a bomber and leaves both undamaged after the pursuit exits range', () => {
    const sim = fixture();
    const provinces = sim.world.provinces.map(p => p.id === 11 ? { ...p, center: [600, 100] as const }
      : p.id === 13 ? { ...p, center: [1250, 100] as const } : p);
    const ctx = { ...sim, world: { ...sim.world, width: 3_000, provinces,
      provinceAt: (x: number) => x < 280 ? 10 : x < 800 ? 11 : 13 } };
    ctx.state.provinceOwners[11] = ctx.state.provinceOwners[13] = 2;
    ctx.state.provinceBuildings[10].airbase = 1;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 1 };
    ctx.state.provinceBuildings[13] = { ...ctx.state.provinceBuildings[11] };
    const bomber = army('bomber', 1, 530, 100, 0, 'medium-bomber', 1);
    bomber.air = { mode: 'airborne', homeProvinceId: 10 };
    const fighter = army('fighter', 2, 600, 100, 1, 'light-fighter', 1);
    fighter.air = { mode: 'grounded', homeProvinceId: 11 };
    ctx.state.armies = { bomber, fighter };
    ctx.state.relations['1:2'] = 'war';
    expect(issueMoveOrder(ctx, fighter.id, 1250, 100).ok).toBe(true);
    expect(issueAttack(ctx, { type: 'attackArmy', countryId: 1, armyId: bomber.id,
      target: { kind: 'army', armyId: fighter.id } }).ok).toBe(true);
    for (let i = 0; i < 160; i += 1) {
      stepAirMovement(ctx, 0.006, 0.0012);
      stepCombat(ctx, 0.0012);
    }
    expect(fighter.air.homeProvinceId).toBe(13);
    expect(bomber.air.mission?.kind).toBe('return');
    expect(bomber.units[0].hp).toBe(90);
    expect(fighter.units[0].hp).toBe(65);
  });

  it.each([[100, 12], [180, 4]])('applies Fort air return fire only for a defender at its center (x=%s)', (x, damage) => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10].fort = 5;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 1 };
    ctx.state.provinceOwners[11] = 2;
    ctx.state.relations['1:2'] = 'war';
    const defender = army('defender', 1, x, 100, 0, 'infantry', 1);
    const bomber = army('bomber', 2, x, 103, 1, 'medium-bomber', 1);
    bomber.air = { mode: 'airborne', homeProvinceId: 11, mission: { kind: 'attack', targetArmyId: defender.id, repeat: false } };
    ctx.state.armies = { defender, bomber };
    stepCombat(ctx, 0.01);
    expect(bomber.units[0].hp).toBe(90 - damage);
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
    expect(a.units[0].hp).toBe(65);
    expect(b.units[0].hp).toBe(65);
    b.x = 150;
    b.air.mission = { kind: 'patrol', center: { x: 150, z: 100 } };
    stepCombat(ctx, 0.1);
    expect(a.units[0].hp).toBeCloseTo(63.95);
    expect(b.units[0].hp).toBeCloseTo(63.95);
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
    expect(infantry.units[0].hp).toBe(560);
    expect(infantry.battleFrontIds).toEqual([]);
    expect(bomber.units[0].hp).toBeLessThan(90);
    expect(bomber.air.mission?.kind).toBe('return');
    expect(issueAttack(ctx, order).ok).toBe(true);
    stepCombat(ctx, 0.04);
    expect(infantry.units[0].hp).toBe(560);
    stepAirMovement(ctx, 0.2, 0.04);
    expect(bomber.air).toMatchObject({ mode: 'grounded', refuelRemaining: 2 });
    const restored = { ...ctx, state: parseGameState(ctx.state) };
    stepAirMovement(restored, 1, 2);
    expect(restored.state.armies.bomber.air).toMatchObject({ mode: 'airborne', mission: { kind: 'attack', repeat: true } });
  });

  it('needs four Level IV medium-bomber passes against a full-health Level VII infantry unit', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10].airbase = 1;
    ctx.state.relations['1:2'] = 'war';
    const wing = army('wing', 1, 100, 100, 0, 'medium-bomber-l4', 1);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    const infantry = army('target', 2, 200, 100, 0, 'infantry-l7', 1);
    ctx.state.armies = { wing, target: infantry };
    for (let pass = 1; pass <= 4; pass++) {
      expect(issueAttack(ctx, { type: 'attackArmy', countryId: 1, armyId: wing.id,
        target: { kind: 'army', armyId: infantry.id } }).ok).toBe(true);
      stepAirMovement(ctx, 0.2, 0.04);
      stepCombat(ctx, 0.04);
      expect(Boolean(ctx.state.armies.target)).toBe(pass < 4);
      if (pass === 1) expect(infantry.units[0].hp).toBeCloseTo(138, 1);
      expect(wing.air.mission?.kind).toBe('return');
      stepAirMovement(ctx, 0.2, 0.04);
      stepAirMovement(ctx, 0, 2);
    }
    expect(ctx.state.armies.target).toBeUndefined();
  });

  it('preserves aircraft health and training progress when restoring the previous balance', () => {
    const ctx = fixture();
    const saved = { ...ctx.state, aircraftBalanceVersion: undefined };
    const wing = army('wing', 1, 100, 100, 0, 'medium-bomber-l4', 1);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    wing.units[0] = { ...wing.units[0], typeId: 'medium-bomber-l8', hp: 169.6 };
    saved.armies = { wing };
    saved.productionQueues = { 10: [{ id: 'legacy-bomber', ownerCountryId: 1,
      unitTypeId: 'medium-bomber-l8', totalWork: 82.4, progressWork: 41.2 }] };
    const restored = parseGameState(saved);
    expect(restored.armies.wing.units[0].hp).toBeCloseTo(90);
    expect(restored.productionQueues[10][0]).toMatchObject({ unitTypeId: 'medium-bomber-l4', totalWork: 12, progressWork: 6 });
    expect(parseGameState(restored).armies.wing.units[0].hp).toBe(restored.armies.wing.units[0].hp);
  });

  it('keeps ten-aircraft frontage independent across formations', () => {
    const strike = (formationSizes: number[]) => {
      const ctx = fixture();
      ctx.state.provinceBuildings[10].airbase = 1;
      ctx.state.relations['1:2'] = 'war';
      const infantry = army('target', 2, 200, 100, 0, 'infantry', 30);
      ctx.state.armies.target = infantry;
      for (const [index, count] of formationSizes.entries()) {
        const wing = army(`wing-${index}`, 1, 200, 110, 0, 'light-fighter', count);
        wing.air = { mode: 'airborne', homeProvinceId: 10, mission: { kind: 'attack', targetArmyId: infantry.id, repeat: false } };
        ctx.state.armies[wing.id] = wing;
      }
      stepCombat(ctx, 0.01);
      return 3000 - infantry.units[0].hp;
    };
    expect(strike([20])).toBeCloseTo(22 * Math.sqrt(10));
    expect(strike([10, 10])).toBeCloseTo(2 * strike([20]));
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
    expect(a.units[0].hp).toBe(23);
    expect(b.units[0].hp).toBe(23);
    expect(a.air.mission?.kind).toBe('return');
    expect(b.air.mission?.kind).toBe('return');

    a.units[0].hp = b.units[0].hp = 65;
    a.air.mission = { kind: 'attack', targetArmyId: 'b', repeat: false };
    b.air.mission = { kind: 'transfer', provinceId: 11 };
    stepCombat(ctx, 0.01);
    expect(a.units[0].hp).toBe(23);
    expect(b.units[0].hp).toBe(23);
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
    const combined = ctx.state.armies.infantry;
    expect(ctx.state.armies.wing).toBeUndefined();
    expect(combined).toMatchObject({ x: 300, units: [{ typeId: 'infantry', count: 3 },
      { typeId: 'light-fighter-l3', hp: 80, experience: 9 }] });
    expect(issueMoveOrder(ctx, combined.id, 100, 100).ok).toBe(true);
    stepMovement(ctx, 3);
    stepAirMovement(ctx, 0.001, 0.001);
    const returned = Object.values(ctx.state.armies).find(stack => stack.air?.mode === 'grounded')!;
    expect(returned).toMatchObject({ air: { homeProvinceId: 10, refuelRemaining: 2 },
      units: [{ typeId: 'light-fighter-l3', hp: 80, experience: 9 }] });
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

  it('builds rural airbases through Level 3 without research and trains only in city factories', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinces: sim.world.provinces.map(province => ({ ...province, urban: province.id !== 11 })) } };
    const country = ctx.state.countries[1];
    country.technologies = initialTechnologyLevels('unlocked');
    Object.assign(country.stockpile, { funds: 30000, stone: 5000, metal: 3000, oil: 1000, manpower: 500 });
    expect(queueBuilding(ctx, 10, 'airbase', 1)).toMatchObject({ ok: false, reason: 'Airbases can only be built outside cities.' });
    expect(queueBuilding(ctx, 11, 'aircraftFactory', 1)).toMatchObject({ ok: false, reason: 'Aircraft Factories can only be built in a city.' });
    const runwayCosts = [
      { funds: 600, stone: 220, metal: 60 },
      { funds: 1200, stone: 400, metal: 150 },
      { funds: 2500, stone: 850, metal: 350 },
    ];
    for (const [index, tier] of BUILDINGS.airbase.tiers.entries()) {
      const before = { ...country.stockpile };
      const cost = runwayCosts[index];
      expect(queueBuilding(ctx, 11, 'airbase', 1).ok).toBe(true);
      expect(ctx.state.constructionQueues[11][0].paidCost).toEqual(cost);
      expect(country.stockpile).toMatchObject({
        funds: before.funds - cost.funds, stone: before.stone - cost.stone, metal: before.metal - cost.metal,
      });
      expect(stepConstruction(ctx, tier.work)).toMatchObject([{ buildingId: 'airbase' }]);
      expect(ctx.state.provinceBuildings[11].airbase).toBe(index + 1);
    }
    expect(queueBuilding(ctx, 11, 'airbase', 1)).toMatchObject({ ok: false, reason: 'Maximum level reached.' });
    expect(producibleUnits(ctx, 11, 1)).not.toContain('light-fighter');
    expect(queueUnit(ctx, 11, 'light-fighter', 1)).toMatchObject({ ok: false, reason: 'Requires an Aircraft Factory in a city.' });
    expect(queueBuilding(ctx, 10, 'aircraftFactory', 1).ok).toBe(true);
    expect(ctx.state.constructionQueues[10][0].paidCost).toEqual({ funds: 2000, stone: 350, metal: 300 });
    expect(stepConstruction(ctx, 7)).toMatchObject([{ buildingId: 'aircraftFactory' }]);
    ctx.state.armies.land = army('land', 1);
    expect(producibleUnits(ctx, 10, 1)).toContain('heavy-bomber');
    expect(queueUnit(ctx, 10, 'light-fighter', 1).ok).toBe(true);
    const [finished] = stepProduction(ctx, 2.5);
    expect(ctx.state.armies[finished.armyId]).toMatchObject({
      air: { mode: 'grounded', homeProvinceId: 10 }, units: [{ typeId: 'light-fighter', count: 1, hp: 65 }],
    });
    expect(ctx.state.armies.land.units).toHaveLength(1);
    expect(parseGameState(ctx.state).armies[finished.armyId].air).toEqual({ mode: 'grounded', homeProvinceId: 10 });
    ctx.state.provinceBuildings[10].aircraftFactory = 3;
    expect(unitProductionWorkRate(ctx, 10, 'light-fighter')).toBe(4);
  });

  it('lands and launches from a Level 5 factory with Level 1 refuelling, then refuels faster at a Level 3 airbase', () => {
    const ctx = fixture();
    const world = { ...ctx.world, provinceAt: (x: number) => x < 200 ? 10 : 11,
      provinces: ctx.world.provinces.map(province => ({ ...province, urban: province.id !== 10 })) };
    const session = { ...ctx, world };
    ctx.state.provinceBuildings[10].airbase = 3;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, aircraftFactory: 5 };
    const wing = army('wing', 1, 100, 100, 0, 'light-fighter', 1);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    ctx.state.armies.wing = wing;

    expect(issueMoveOrder(session, wing.id, 300, 100).ok).toBe(true);
    stepAirMovement(session, 5, 0);
    expect(wing.air).toMatchObject({ mode: 'grounded', homeProvinceId: 11, refuelRemaining: 2, refuelTotal: 2 });
    expect(issueMoveOrder(session, wing.id, 100, 100).ok).toBe(true);
    stepAirMovement(session, 0, 2);
    stepAirMovement(session, 5, 0);
    expect(wing.air).toMatchObject({ mode: 'grounded', homeProvinceId: 10, refuelRemaining: 0.8, refuelTotal: 0.8 });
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
    expect(near.units[0].hp).toBe(65);
    expect(far.units[0].hp).toBe(50);
    far.x = 400;
    stepCombat(ctx, 0.1);
    expect(gun.airDefenseTargetArmyId).toBeUndefined();
    expect(near.units[0].hp).toBe(50);
    expect(far.units[0].hp).toBe(50);
  });

  it('merges a transfer into an idle wing at the destination and preserves refuelling and HP', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinceAt: (x: number) => x < 200 ? 10 : 11 } };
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
    expect(parked.units[0]).toMatchObject({ count: 2, hp: 120 });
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
