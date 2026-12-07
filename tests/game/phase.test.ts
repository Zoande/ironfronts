import { describe, expect, it } from 'vitest';
import { fixture } from '../helpers/simulation';
import { buildOptions } from '../../src/game/construction';
import { qualifyingPhaseFromBuildings, stepPhaseProgression } from '../../src/game/phase';

describe('qualifyingPhaseFromBuildings', () => {
  it('is Phase I with no qualifying buildings anywhere the country owns', () => {
    const ctx = fixture();
    expect(qualifyingPhaseFromBuildings(ctx.state, 1)).toBe(1);
  });

  it('is Phase II once the country owns a Tank Plant or Ordnance Workshop', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10] = { barracks: 0, tankPlant: 1, ordnance: 0, missileSite: 0 };
    expect(qualifyingPhaseFromBuildings(ctx.state, 1)).toBe(2);
  });

  it('is Phase III once the country owns a Missile Site', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 1 };
    expect(qualifyingPhaseFromBuildings(ctx.state, 1)).toBe(3);
  });

  it('ignores a qualifying building in a province the country does not own', () => {
    const ctx = fixture();
    ctx.state.provinceOwners[10] = 2; // someone else's now
    ctx.state.provinceBuildings[10] = { barracks: 0, tankPlant: 1, ordnance: 0, missileSite: 0 };
    expect(qualifyingPhaseFromBuildings(ctx.state, 1)).toBe(1);
  });
});

describe('stepPhaseProgression', () => {
  it('advances a country that has since built its way to Phase II', () => {
    const ctx = fixture();
    ctx.state.countries[1].phase = 1;
    ctx.state.provinceBuildings[10] = { barracks: 0, tankPlant: 1, ordnance: 0, missileSite: 0 };
    stepPhaseProgression(ctx);
    expect(ctx.state.countries[1].phase).toBe(2);
  });

  it('never regresses a phase once reached, even if the qualifying building is lost', () => {
    const ctx = fixture();
    ctx.state.countries[1].phase = 3;
    // No provinceBuildings at all now — would only qualify for Phase I on its own.
    stepPhaseProgression(ctx);
    expect(ctx.state.countries[1].phase).toBe(3);
  });

  it('advances every country on time alone, well past the industrial threshold', () => {
    const ctx = fixture();
    ctx.state.countries[1].phase = 1;
    ctx.state.countries[2].phase = 1;
    ctx.state.clock.gameTimeHours = 90 * 24; // ~90 game-days
    stepPhaseProgression(ctx);
    expect(ctx.state.countries[1].phase).toBe(3);
    expect(ctx.state.countries[2].phase).toBe(3);
  });
});

describe('research-based availability without phase gates', () => {
  it('allows researched facilities at the start without waiting for a country phase', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    country.phase = 1;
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
    const country = ctx.state.countries[1];
    country.phase = 1;
    ctx.state.provinceBuildings[11] = { barracks: 0, tankPlant: 1, ordnance: 0, missileSite: 0 };
    expect(buildOptions(ctx, 11, 1).find(option => option.id === 'tankPlant')?.reason)
      .toBe('Requires Tank Plant research Level 2.');
  });
});
