import { describe, expect, it } from 'vitest';
import { fixture } from '../helpers/simulation';
import { initialTechnologyLevels, startResearch, stepTechnology, TECHNOLOGY_BRANCHES, TECHNOLOGY_HOURS_BY_LEVEL } from '../../src/game/technology';

describe('sequential research without country-phase or building gates', () => {
  it.each(TECHNOLOGY_BRANCHES)('can research the next %s level on day one with no buildings', branch => {
    const ctx = fixture();
    ctx.state.provinceBuildings = {};
    const country = ctx.state.countries[1];
    country.phase = 1;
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
