import { afterEach, describe, expect, it } from 'vitest';
import { destroyArmy, stepCombat, stepCapture } from '../../src/game/combat';
import { issueAttack } from '../../src/game/commands/attack';
import { issueMoveOrder, stepMovement } from '../../src/game/units/movement';
import { makeGroup, type ArmyStack } from '../../src/game/units/army';
import { stepAirMovement, launchFlight } from '../../src/game/air/operations';
import { unitType } from '../../src/game/units/unit-catalog';
import { army, fixture } from '../helpers/simulation';

function campaign() {
  const ctx = fixture();
  Object.assign(ctx.state, { fogOfWar: true });
  ctx.state.relations['1:2'] = 'war';
  ctx.state.provinceOwners = { 10: 1, 11: 2, 12: 1, 13: 2 };
  Object.assign(ctx.world, { provinceAt: (x: number) => x < 200 ? 10 : x < 400 ? 11 : 13 });
  return ctx;
}

describe('camouflaged land encounters and capture', () => {
  it('passes a garrison and leaves provinces alone, even at the end of a move', () => {
    const ctx = campaign();
    const militia = army('militia', 1, 100, 100, 0, 'militia', 1);
    const guard = army('guard', 2, 300, 100, 1, 'infantry', 1);
    ctx.state.armies = { militia, guard };
    expect(issueMoveOrder(ctx, militia.id, 500, 100).ok).toBe(true);
    expect(stepMovement(ctx, 10)).toEqual([]);
    expect(militia).toMatchObject({ x: 500, status: 'idle' });
    expect(stepCombat(ctx, 0.1)).toEqual([]);
    expect(stepCapture(ctx)).toEqual([]);
    expect(ctx.state.provinceOwners).toMatchObject({ 11: 2, 13: 2 });
  });

  it('takes a province only when explicitly ordered to attack its center', () => {
    const ctx = campaign();
    const militia = army('militia', 1, 100, 100, 0, 'militia', 1);
    ctx.state.armies = { militia };
    expect(issueAttack(ctx, {
      type: 'attackArmy', countryId: 1, armyId: militia.id, target: { kind: 'province', provinceId: 13 },
    }).ok).toBe(true);
    expect(stepMovement(ctx, 10)).toEqual([{ provinceId: 13, fromCountryId: 2, toCountryId: 1 }]);
    expect(ctx.state.provinceOwners[11]).toBe(2);

    const uncaptured = army('uncaptured', 1, 300, 100, 1, 'militia', 1);
    ctx.state.armies.uncaptured = uncaptured;
    expect(issueAttack(ctx, {
      type: 'attackArmy', countryId: 1, armyId: uncaptured.id, target: { kind: 'province', provinceId: 11 },
    }).ok).toBe(true);
    expect(stepMovement(ctx, 0.01)).toEqual([{ provinceId: 11, fromCountryId: 2, toCountryId: 1 }]);
  });

  it('keeps the province objective through combat with its center garrison', () => {
    const ctx = campaign();
    const militia = army('militia', 1, 100, 100, 0, 'militia', 3);
    const guard = army('guard', 2, 300, 100, 1, 'infantry', 1);
    ctx.state.armies = { militia, guard };
    expect(issueAttack(ctx, {
      type: 'attackArmy', countryId: 1, armyId: militia.id, target: { kind: 'province', provinceId: 11 },
    }).ok).toBe(true);
    stepMovement(ctx, 10);
    stepCombat(ctx, 0.1);
    expect(militia.status).toBe('engaged');
    expect(ctx.state.provinceOwners[11]).toBe(2);

    destroyArmy(ctx, guard.id);
    stepCombat(ctx, 0.1);
    expect(stepMovement(ctx, 10)).toContainEqual({ provinceId: 11, fromCountryId: 2, toCountryId: 1 });
  });

  it('engages defenders at an explicitly targeted road point in a province', () => {
    const ctx = campaign();
    const militia = army('militia', 1, 100, 100, 0, 'militia', 3);
    const guard = army('guard', 2, 350, 100, 1, 'infantry', 1);
    ctx.state.armies = { militia, guard };
    expect(issueAttack(ctx, {
      type: 'attackArmy', countryId: 1, armyId: militia.id, target: { kind: 'province', provinceId: 11, x: 350, z: 100 },
    }).ok).toBe(true);
    stepMovement(ctx, 10);
    expect(militia.x).toBe(348);
    stepCombat(ctx, 0.1);
    expect(militia.status).toBe('engaged');
    expect(guard.status).toBe('engaged');
  });

  it('pursues its designated army past an undetecting bystander and attacks only the target', () => {
    const ctx = campaign();
    const militia = army('militia', 1, 100, 100, 0, 'militia', 1);
    const guard = army('guard', 2, 300, 100, 1, 'infantry', 1);
    const target = army('target', 2, 500, 100, 3, 'infantry', 1);
    const scout = army('scout', 1, 490, 120, 3, 'infantry', 1);
    ctx.state.armies = { militia, guard, target, scout };
    expect(issueAttack(ctx, {
      type: 'attackArmy', countryId: 1, armyId: militia.id, target: { kind: 'army', armyId: target.id },
    }).ok).toBe(true);
    stepMovement(ctx, 10);
    expect(stepCombat(ctx, 0.1)).toContainEqual(expect.objectContaining({ kind: 'engaged' }));
    expect(target.status).toBe('engaged');
    expect(guard.status).toBe('idle');
    expect(ctx.state.provinceOwners[11]).toBe(2);
  });

  it.each([
    ['militia', 'armored-car', true],
    ['militia-l2', 'armored-car', false],
  ])('moves %s past %s and only fights when detected', (type, detector, fights) => {
    const ctx = campaign();
    const militia = army('militia', 1, 100, 100, 0, type, 1);
    const car = army('car', 2, 300, 100, 1, detector, 1);
    ctx.state.armies = { militia, car };
    expect(issueMoveOrder(ctx, militia.id, 500, 100).ok).toBe(true);
    stepMovement(ctx, 10);
    stepCombat(ctx, 0.1);
    expect(militia.status === 'engaged').toBe(fights);
    expect(car.status === 'engaged').toBe(fights);
    expect(militia.x).toBe(fights ? 298 : 500);
  });

  it('ambushes an enemy crossing a stationary militia formation', () => {
    const ctx = campaign();
    const mover = army('mover', 1, 100, 100, 0, 'infantry', 1);
    const ambush = army('ambush', 2, 300, 100, 1, 'militia', 1);
    ctx.state.armies = { mover, ambush };
    expect(issueMoveOrder(ctx, mover.id, 500, 100).ok).toBe(true);
    stepMovement(ctx, 10);
    expect(mover.x).toBe(298);
    stepCombat(ctx, 0.1);
    expect(mover.status).toBe('engaged');
    expect(ambush.status).toBe('engaged');
  });

  it('keeps combat and capture rules for a militia and infantry formation', () => {
    const ctx = campaign();
    const mixed = army('mixed', 1, 100, 100, 0, 'militia', 1);
    mixed.units.push(makeGroup('infantry', 1));
    const guard = army('guard', 2, 500, 100, 3, 'infantry', 1);
    ctx.state.armies = { mixed, guard };
    expect(issueMoveOrder(ctx, mixed.id, 500, 100).ok).toBe(true);
    expect(stepMovement(ctx, 10)).toContainEqual({ provinceId: 11, fromCountryId: 2, toCountryId: 1 });
    stepCombat(ctx, 0.1);
    expect(mixed.status).toBe('engaged');
    expect(guard.status).toBe('engaged');
  });
});

describe('camouflaged air encounters', () => {
  // The campaign currently has no aircraft with camouflage. Give a test wing
  // the capability to exercise the airborne rules through movement and combat.
  const fighter = unitType('light-fighter');
  const camouflage = Object.getOwnPropertyDescriptor(fighter, 'camouflageLevel');
  function airCampaign() {
    Object.defineProperty(fighter, 'camouflageLevel', { value: 1, configurable: true });
    const ctx = campaign();
    ctx.state.provinceOwners[13] = 1;
    Object.assign(ctx.state.provinceBuildings[10], { aircraftFactory: 1 });
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, aircraftFactory: 1 };
    ctx.state.provinceBuildings[13] = { ...ctx.state.provinceBuildings[11] };
    return ctx;
  }
  afterEach(() => {
    if (camouflage) Object.defineProperty(fighter, 'camouflageLevel', camouflage);
    else Reflect.deleteProperty(fighter, 'camouflageLevel');
  });

  function wing(id: string, owner: number, x: number, type: string, home: number): ArmyStack {
    const aircraft = army(id, owner, x, 100, 0, type, 1);
    aircraft.air = { mode: 'airborne', homeProvinceId: home };
    aircraft.status = 'moving';
    return aircraft;
  }

  it.each([false, true])('lets a concealed transfer pass an ordinary wing unless a scout detects it (scout %s)', scout => {
    const ctx = airCampaign();
    const hidden = wing('hidden', 1, 100, 'light-fighter', 10);
    const bomber = wing('bomber', 2, 300, 'medium-bomber', 11);
    ctx.state.armies = { hidden, bomber };
    if (scout) ctx.state.armies.scout = army('scout', 2, 300, 100, 1, 'armored-car', 1);
    launchFlight(hidden, { kind: 'transfer', provinceId: 13 });
    stepAirMovement(ctx, 1, 0.1);
    stepCombat(ctx, 0.1);
    expect(hidden.x).toBe(scout ? 285 : 500);
    expect(hidden.units[0].hp < 65).toBe(scout);
    expect(bomber.units[0].hp < 90).toBe(scout);
  });

  it('lets a concealed patrol ambush a crossing wing on its transfer', () => {
    const ctx = airCampaign();
    const ambush = wing('ambush', 2, 300, 'light-fighter', 11);
    launchFlight(ambush, { kind: 'patrol', center: { x: 300, z: 100 } });
    ambush.status = 'idle';
    const bomber = wing('bomber', 1, 100, 'medium-bomber', 10);
    launchFlight(bomber, { kind: 'transfer', provinceId: 13 });
    ctx.state.armies = { ambush, bomber };
    stepAirMovement(ctx, 1, 0.1);
    expect(bomber.x).toBe(285);
    stepCombat(ctx, 0.1);
    expect(ambush.units[0].hp).toBeLessThan(65);
    expect(bomber.units[0].hp).toBeLessThan(90);
  });

  it('passes a bystander with a direct attack order and strikes only the ordered wing', () => {
    const ctx = airCampaign();
    const hidden = wing('hidden', 1, 100, 'light-fighter', 10);
    const bystander = wing('bystander', 2, 200, 'medium-bomber', 11);
    const target = wing('target', 2, 300, 'medium-bomber', 11);
    ctx.state.armies = { hidden, bystander, target };
    launchFlight(hidden, { kind: 'attack', targetArmyId: target.id, repeat: false });
    stepAirMovement(ctx, 1, 0.1);
    stepCombat(ctx, 0.1);
    expect(bystander.units[0].hp).toBe(90);
    expect(target.units[0].hp).toBeLessThan(90);
    expect(hidden.air?.mission?.kind).toBe('return');
  });
});
