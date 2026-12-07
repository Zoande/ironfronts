import { describe, expect, it } from 'vitest';
import { captureProvinceAtArmyPosition } from '../../src/game/combat/capture';
import { addDamage, applyPendingDamage, type PendingDamage } from '../../src/game/combat/damage';
import { queueBuilding, stepConstruction } from '../../src/game/construction';
import { queueUnit, stepProduction } from '../../src/game/production';
import { parseGameState } from '../../src/game/state-schema';
import { unitType } from '../../src/game/units/unit-catalog';
import { army, fixture } from '../helpers/simulation';

describe('campaign commander XP', () => {
  it('credits the attacking commander for an allied liberation, once, and skips unowned territory', () => {
    const base = fixture();
    const context = { ...base, world: { ...base.world, provinceOwner: (id: number) => id === 11 ? 3 : 1 } };
    const { state } = context;
    state.relations['1:2'] = 'war';
    state.relations['1:3'] = 'allied';
    state.provinceOwners[11] = 2;
    state.provinceOwners[12] = 0;
    const liberator = army('liberator', 1, 300, 100, 1);
    expect(captureProvinceAtArmyPosition(context, liberator)).toMatchObject({
      fromCountryId: 2, toCountryId: 3, liberatedByCountryId: 1,
    });
    expect(captureProvinceAtArmyPosition(context, liberator)).toBeNull();
    expect(captureProvinceAtArmyPosition(context, army('scout', 1, 100, 300, 2))?.fromCountryId).toBe(0);
    expect(state.countries[1].commanderXp).toBe(25);
    expect(state.countries[3].commanderXp).toBeUndefined();
  });

  it('credits casualties to the hostile player who inflicted them, with no second payment on overkill', () => {
    const { state } = fixture();
    state.countries[3].controller = 'ai';
    state.relations['1:2'] = 'war';
    state.relations['2:3'] = 'war';
    const target = army('target', 2, 300, 100, 1);
    const ref = { army: target, group: target.units[0] };
    const hp = unitType('infantry').maxHp;
    const pending = new Map<string, PendingDamage>();
    addDamage(pending, [{ ref, amount: 2 * hp }], 1);
    addDamage(pending, [{ ref, amount: hp }], 3);
    applyPendingDamage(state, pending);
    applyPendingDamage(state, pending);
    expect(state.countries[1].commanderXp).toBe(10);
    expect(state.countries[2].commanderXp).toBeUndefined();
    expect(state.countries[3].commanderXp).toBeUndefined();
  });

  it('credits completed projects and units only and preserves the total through save parsing', () => {
    const context = fixture();
    const { state } = context;
    state.countries[1].stockpile = { funds: 10_000, manpower: 10_000, food: 10_000, stone: 10_000, metal: 10_000, oil: 10_000 };
    expect(queueBuilding(context, 10, 'fort', 1).ok).toBe(true);
    expect(queueUnit(context, 10, 'infantry', 1).ok).toBe(true);
    expect(state.countries[1].commanderXp).toBeUndefined();
    expect(stepConstruction(context, 100)).toHaveLength(1);
    expect(stepProduction(context, 100)).toHaveLength(1);
    expect(state.countries[1].commanderXp).toBe(3);
    const restored = { ...context, state: parseGameState(JSON.parse(JSON.stringify(state))) };
    expect(stepConstruction(restored, 100)).toEqual([]);
    expect(stepProduction(restored, 100)).toEqual([]);
    expect(restored.state.countries[1].commanderXp).toBe(3);
  });
});
