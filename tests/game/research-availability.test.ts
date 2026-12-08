import { describe, expect, it } from 'vitest';
import { fixture } from '../helpers/simulation';
import { BUILDINGS, buildOptions, queueBuilding, stepConstruction } from '../../src/game/construction';
import { initialTechnologyLevels, startResearch, stepTechnology, TECHNOLOGY_BRANCHES, TECHNOLOGY_HOURS_BY_LEVEL, technologyCost } from '../../src/game/technology';
import { parseGameState } from '../../src/game/state-schema';
import { producibleUnits, queueUnit, unitProductionWorkRate } from '../../src/game/production';
import { DEFAULT_SIMULATION_SPEEDS, realSecondsForHours } from '../../src/game/session/simulation-speeds';

describe('sequential research', () => {
  it.each(TECHNOLOGY_BRANCHES)('can research the next %s level on day one with no buildings', branch => {
    const ctx = fixture();
    ctx.state.provinceBuildings = {};
    const country = ctx.state.countries[1];
    country.technologies = initialTechnologyLevels('unlocked');
    for (const resource of Object.keys(country.stockpile) as Array<keyof typeof country.stockpile>) country.stockpile[resource] = 100_000;
    expect(startResearch(country, branch)).toEqual({ ok: true });
    expect(country.researchSlots?.[0]).toMatchObject({ branch, targetLevel: 2 });
    expect(country.technologies[branch]).toBe(1);
    expect(startResearch(country, branch).ok).toBe(false);
    stepTechnology({ [country.id]: country }, TECHNOLOGY_HOURS_BY_LEVEL[2]);
    expect(country.technologies[branch]).toBe(2);
    expect(startResearch(country, branch)).toEqual({ ok: true });
    expect(country.researchSlots?.[0]).toMatchObject({ branch, targetLevel: 3 });
  });
});

describe('level-one campaign unlocks', () => {
  it.each([
    ['militia', 1], ['lightFighter', 5], ['antiAir', 10], ['destroyer', 10], ['submarine', 15],
    ['mediumBomber', 30], ['cruiser', 30], ['heavyBomber', 60], ['navalBomber', 60], ['battleship', 60], ['navy', 60],
  ] as const)('starts %s unresearched and unlocks it after %i real minutes', (branch, minutes) => {
    const { state } = fixture();
    const country = state.countries[1];
    country.technologies = initialTechnologyLevels();
    const cost = technologyCost(branch, 1);
    expect(country.technologies[branch]).toBe(0);
    expect(cost.funds).toBeGreaterThan(0);
    expect(startResearch(country, branch).ok).toBe(false);
    Object.assign(country.stockpile, cost);
    expect(startResearch(country, branch).ok).toBe(true);
    expect(country.stockpile.funds).toBe(0);
    const research = country.researchSlots?.[0];
    expect(research).toMatchObject({ branch, targetLevel: 1 });
    expect(realSecondsForHours(research!.totalHours, DEFAULT_SIMULATION_SPEEDS.research)).toBeCloseTo(minutes * 60);
    const restored = parseGameState(state);
    stepTechnology(restored.countries, research!.totalHours - 0.001);
    expect(restored.countries[1].technologies?.[branch]).toBe(0);
    stepTechnology(restored.countries, 0.001);
    expect(restored.countries[1].technologies?.[branch]).toBe(1);
    expect(restored.countries[1].researchSlots).toEqual([null, null]);
  });

  it('only offers finished unlocks to training and keeps militia separate from Infantry Doctrine', () => {
    const c = fixture();
    const country = c.state.countries[1];
    country.technologies = { ...initialTechnologyLevels(), infantry: 4 };
    Object.assign(country.stockpile, { funds: 5_000, manpower: 1_000, food: 1_000, metal: 1_000, oil: 1_000 });
    Object.assign(c.state.provinceBuildings[10], { ordnance: 1, aircraftFactory: 1 });
    for (const id of ['militia', 'light-fighter', 'anti-air']) {
      expect(producibleUnits(c, 10, 1)).not.toContain(id);
      expect(queueUnit(c, 10, id, 1).ok).toBe(false);
    }
    expect(startResearch(country, 'militia').ok).toBe(true);
    expect(startResearch(country, 'lightFighter').ok).toBe(true);
    stepTechnology(c.state.countries, 5 / 60);
    expect(producibleUnits(c, 10, 1)).toEqual(expect.arrayContaining(['infantry-l4', 'militia', 'light-fighter']));
    expect(producibleUnits(c, 10, 1)).not.toContain('anti-air');
    expect(queueUnit(c, 10, 'militia-l4', 1).ok).toBe(false);
    expect(queueUnit(c, 10, 'militia', 1).ok).toBe(true);
    expect(queueUnit(c, 10, 'light-fighter', 1).ok).toBe(true);
  });
});

describe('construction without research', () => {
  it.each(['barracks', 'tankPlant', 'ordnance', 'missileSite', 'aircraftFactory'] as const)(
    'builds every %s level in order without research', id => {
      const ctx = fixture();
      ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0 };
      const country = ctx.state.countries[1];
      country.technologies = initialTechnologyLevels();
      Object.assign(country.stockpile, { funds: 300_000, stone: 100_000, metal: 100_000 });
      for (const [index, tier] of BUILDINGS[id].tiers.entries()) {
        expect(buildOptions(ctx, 11, 1).find(option => option.id === id))
          .toMatchObject({ targetTier: index + 1, affordable: true });
        expect(queueBuilding(ctx, 11, id, 1).ok).toBe(true);
        stepConstruction(ctx, tier.work);
        expect(ctx.state.provinceBuildings[11][id]).toBe(index + 1);
      }
      expect(queueBuilding(ctx, 11, id, 1)).toMatchObject({ ok: false, reason: 'Maximum level reached.' });
    },
  );

  it('uses the same five production bonuses for aircraft and ground troops', () => {
    const ctx = fixture();
    for (const [index, rate] of [1, 2, 4, 10, 16].entries()) {
      Object.assign(ctx.state.provinceBuildings[10], { barracks: index + 1, aircraftFactory: index + 1 });
      expect(unitProductionWorkRate(ctx, 10, 'light-fighter')).toBe(rate);
      expect(unitProductionWorkRate(ctx, 10, 'infantry')).toBe(rate);
    }
  });
});
