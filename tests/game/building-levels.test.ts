import { describe, expect, it } from 'vitest';
import { BUILDINGS, queueBuilding, stepConstruction } from '../../src/game/construction';
import { UNIT_PRODUCTION_RATE_BY_LEVEL, unitProductionWorkRate } from '../../src/game/production';
import type { SimContext } from '../../src/game/sim-context';

function context(): SimContext {
  return {
    state: {
      countries: { 1: { technologies: { barracks: 8, tankPlant: 1, ordnance: 1 }, stockpile: { funds: 100_000, manpower: 0, food: 0, stone: 100_000, metal: 100_000, oil: 0 } } },
      provinceOwners: { 10: 1 },
      provinceBuildings: { 10: { barracks: 1, tankPlant: 1, ordnance: 1, missileSite: 1 } },
      provinceEconomies: { 10: { productionCapacity: 1 } },
      constructionQueues: {}, nextOrderId: 1,
    },
    world: { provinces: [{ id: 10, urban: true }] },
  } as unknown as SimContext;
}

describe('eight-level building framework', () => {
  it('gives military buildings increasingly expensive and slower levels within their research caps', () => {
    for (const [id, building] of Object.entries(BUILDINGS).filter(([, building]) => building.kind === 'military')) {
      const levels = id === 'airbase' ? 3 : id === 'aircraftFactory' ? 5 : 8;
      expect(building.tiers).toHaveLength(levels);
      for (let i = 1; i < building.tiers.length; i += 1) {
        expect(building.tiers[i].work).toBeGreaterThan(building.tiers[i - 1].work);
        expect(Object.values(building.tiers[i].cost).reduce((a, b) => a + (b ?? 0), 0))
          .toBeGreaterThan(Object.values(building.tiers[i - 1].cost).reduce((a, b) => a + (b ?? 0), 0));
      }
      if (levels === 8) {
        expect(building.tiers[4].work).toBeGreaterThanOrEqual(42);
        expect(building.tiers[4].work).toBeLessThanOrEqual(44);
      }
    }
  });

  it('queues and completes the next military level', () => {
    const ctx = context();
    expect(queueBuilding(ctx, 10, 'tankPlant', 1)).toMatchObject({ ok: false, reason: 'Requires Tank Plant research Level 2.' });
    expect(queueBuilding(ctx, 10, 'barracks', 1).ok).toBe(true);
    expect(ctx.state.constructionQueues[10][0].targetTier).toBe(2);
    stepConstruction(ctx, BUILDINGS.barracks.tiers[1].work);
    expect(ctx.state.provinceBuildings[10].barracks).toBe(2);
  });

  it('accelerates unit work from level I through level VIII', () => {
    const ctx = context();
    expect(unitProductionWorkRate(ctx, 10, 'infantry')).toBe(UNIT_PRODUCTION_RATE_BY_LEVEL[1]);
    ctx.state.provinceBuildings[10].barracks = 8;
    expect(unitProductionWorkRate(ctx, 10, 'infantry')).toBe(UNIT_PRODUCTION_RATE_BY_LEVEL[8]);
  });

  it('builds Industry in cities without research and caps upgrades at level five', () => {
    const ctx = context();
    delete ctx.state.countries[1].technologies;
    ctx.state.countries[1].stockpile.oil = 1000;
    for (const [index, tier] of BUILDINGS.industry.tiers.entries()) {
      expect(queueBuilding(ctx, 10, 'industry', 1).ok).toBe(true);
      stepConstruction(ctx, tier.work - 1);
      expect(ctx.state.provinceBuildings[10].industry ?? 0).toBe(index);
      stepConstruction(ctx, 1);
      expect(ctx.state.provinceBuildings[10].industry).toBe(index + 1);
    }
    expect(queueBuilding(ctx, 10, 'industry', 1)).toMatchObject({ ok: false, reason: 'Maximum level reached.' });
  });
});
