import { describe, expect, it } from 'vitest';
import { queueUnit, stepProduction } from '../../src/game/production';
import { mergeCoLocatedFormations } from '../../src/game/units/formation-merging';
import { issueMoveOrder } from '../../src/game/movement/orders';
import { stepAirMovement } from '../../src/game/air/operations';
import { stepMovement } from '../../src/game/units/movement';
import { parseGameState } from '../../src/game/state-schema';
import { armyUpgradeQuote } from '../../src/game/units/upgrades';
import { initialTechnologyLevels } from '../../src/game/technology';
import { projectArmyView } from '../../src/game/player-view';
import { army, fixture } from '../helpers/simulation';

describe('formation merging', () => {
  it('puts infantry and militia trained at the same city in one formation', () => {
    const ctx = fixture();
    Object.assign(ctx.state.countries[1].stockpile, { funds: 6000, food: 500, manpower: 500 });
    for (const type of ['infantry', 'militia', 'militia', 'infantry']) {
      expect(queueUnit(ctx, 10, type, 1).ok).toBe(true);
      stepProduction(ctx, 5);
    }
    const formations = Object.values(ctx.state.armies);
    expect(formations).toHaveLength(1);
    expect(formations[0].units).toMatchObject([{ typeId: 'infantry', count: 2 }, { typeId: 'militia', count: 2 }]);
  });

  it('merges matching active orders while keeping nearby and differently ordered groups separate', () => {
    const ctx = fixture();
    const a = army('a');
    const b = army('b', 1, 100, 100, 0, 'militia');
    const c = army('c');
    const d = army('d', 1, 101);
    ctx.state.armies = { a, b, c, d };
    expect(issueMoveOrder(ctx, a.id, 300, 100).ok).toBe(true);
    expect(issueMoveOrder(ctx, b.id, 300, 100).ok).toBe(true);
    expect(issueMoveOrder(ctx, c.id, 100, 300).ok).toBe(true);
    mergeCoLocatedFormations(ctx);
    expect(Object.keys(ctx.state.armies)).toEqual(['a', 'c', 'd']);
    expect(a.units.map(group => group.typeId)).toEqual(['infantry', 'militia']);
    expect(a.order).toMatchObject({ destX: 300, destZ: 100 });
  });

  it('leaves ground refits available when the formation is escorting aircraft trucks', () => {
    const ctx = fixture();
    const escort = army('escort');
    const trucks = army('trucks', 1, 100, 100, 0, 'light-fighter', 1);
    trucks.air = { mode: 'truck' };
    ctx.state.armies = { escort, trucks };
    ctx.state.countries[1].technologies = { ...initialTechnologyLevels(), infantry: 2, lightFighter: 2 };
    Object.assign(ctx.state.countries[1].stockpile, { funds: 6000, food: 500, manpower: 500 });
    mergeCoLocatedFormations(ctx);
    expect(armyUpgradeQuote(ctx, escort)).toMatchObject({ canStart: true,
      entries: [{ typeId: 'infantry', targetTypeId: 'infantry-l2', count: 3 }] });
    expect(armyUpgradeQuote(ctx, { ...trucks, units: [escort.units[1]] }).reason)
      .toBe('Aircraft refits require an operational airbase.');
  });

  it('carries trucks inside an army and unpacks aircraft only when the army stops at its airfield', () => {
    const sim = fixture();
    const ctx = { ...sim, world: { ...sim.world, provinceAt: (x: number) => x < 200 ? 10 : x < 410 ? 11 : 13 } };
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, airbase: 2 };
    const escort = army('escort', 1, 100, 100);
    const trucks = army('trucks', 1, 100, 100, 0, 'light-fighter', 1);
    trucks.air = { mode: 'truck' };
    trucks.units[0].hp = 72;
    trucks.units[0].experience = 4;
    ctx.state.armies = { escort, trucks };
    mergeCoLocatedFormations(ctx);
    expect(ctx.state.armies.trucks).toBeUndefined();
    expect(escort.air).toBeUndefined();
    expect(parseGameState(ctx.state).armies.escort.units).toHaveLength(2);
    expect(projectArmyView(ctx.state, ctx.world, 1, escort.id)?.composition?.groups[1].truck).toBe(true);
    expect(issueMoveOrder(ctx, escort.id, 500, 100).ok).toBe(true);
    for (let step = 0; step < 20 && escort.order; step += 1) {
      stepMovement(ctx, 0.4);
      stepAirMovement(ctx, 0.4, 0.08);
    }
    expect(escort.x).toBe(500);
    expect(escort.units).toHaveLength(2);
    expect(issueMoveOrder(ctx, escort.id, 300, 100).ok).toBe(true);
    stepMovement(ctx, 4);
    stepAirMovement(ctx, 4, 0.8);
    expect(escort.units.map(group => group.typeId)).toEqual(['infantry']);
    const wing = Object.values(ctx.state.armies).find(stack => stack.air?.mode === 'grounded')!;
    expect(wing).toMatchObject({ x: 300, z: 100, air: { homeProvinceId: 11, refuelRemaining: 1.2 },
      units: [{ typeId: 'light-fighter', hp: 72, experience: 4 }] });
    const display = projectArmyView(ctx.state, ctx.world, 1, wing.id)?.composition;
    expect(display?.airMode).toBe('grounded');
    expect(display?.groups[0].truck).toBeUndefined();
  });
});
