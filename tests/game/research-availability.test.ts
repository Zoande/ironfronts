import { describe, expect, it } from 'vitest';
import { fixture } from '../helpers/simulation';
import { buildOptions } from '../../src/game/construction';
import { initialTechnologyLevels, startResearch, stepTechnology, TECHNOLOGY_BRANCHES, TECHNOLOGY_HOURS_BY_LEVEL } from '../../src/game/technology';

describe('sequential research', () => {
  it.each(TECHNOLOGY_BRANCHES)('can research the next %s level on day one with no buildings', branch => {
    const ctx = fixture();
    ctx.state.provinceBuildings = {};
    const country = ctx.state.countries[1];
    country.technologies = initialTechnologyLevels();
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

describe('facility research and construction', () => {
  it('allows researched facilities at the start of the campaign', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    for (const resource of Object.keys(country.stockpile) as Array<keyof typeof country.stockpile>) {
      country.stockpile[resource] = 100_000;
    }
    const options = buildOptions(ctx, 11, 1);
    for (const id of ['barracks', 'tankPlant', 'ordnance', 'airbase'] as const) {
      expect(options.find(option => option.id === id)).toMatchObject({ affordable: true });
      expect(options.find(option => option.id === id)?.reason).toBeUndefined();
    }
    expect(options.find(option => option.id === 'missileSite')?.reason).toMatch(/Artillery Level 8/i);
  });

  it('still requires the previous research level for higher facility construction', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 1, ordnance: 0, missileSite: 0 };
    expect(buildOptions(ctx, 11, 1).find(option => option.id === 'tankPlant')?.reason)
      .toBe('Requires Tank Plant research Level 2.');
  });
});
