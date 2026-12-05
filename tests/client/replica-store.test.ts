import { describe, expect, it } from 'vitest';
import { applyDelta } from '../../src/client/replica-store';
import type { PlayerProjection } from '../../packages/protocol/src/index';

function baseline(): PlayerProjection {
  return {
    simulationTick: 0, viewerCountryId: 1, startCamera: { x: 0, z: 0, distance: 900 },
    countries: { 1: { id: 1, name: 'A', color: '#fff', controller: 'player', alive: true } },
    provinceOwners: { 1: 1 }, provinceBuildings: {}, provinceActions: {}, productionQueues: {}, constructionQueues: {},
    rallyPoints: {}, armies: {}, ownCountry: { id: 1 }, relations: {},
  };
}

describe('client replica deltas', () => {
  it('shares unchanged collection references instead of deep-cloning the whole world', () => {
    const original = baseline();
    const next = applyDelta(original, {
      changed: { simulationTick: 1 },
      upserts: { countries: { 2: { id: 2, name: 'B', color: '#000', controller: 'ai', alive: true } } },
      removals: {}, redactions: [],
    });
    expect(next).not.toBe(original);
    expect(next.simulationTick).toBe(1);
    expect(next.countries).not.toBe(original.countries);
    expect(next.provinceOwners).toBe(original.provinceOwners);
    expect(next.provinceBuildings).toBe(original.provinceBuildings);
    expect(next.armies).toBe(original.armies);
    expect(original.countries[2]).toBeUndefined();
  });

  it('updates thousands of province records without duplicating unrelated collections', () => {
    const original = baseline();
    for (let id = 2; id <= 3_303; id++) original.provinceOwners[id] = 1;
    Object.freeze(original.provinceOwners);
    Object.freeze(original.armies);
    const next = applyDelta(original, {
      changed: { simulationTick: 2 },
      upserts: { provinceOwners: { 2: 2, 3: 2 } },
      removals: { provinceOwners: ['3'] },
      redactions: [],
    });
    expect(next.provinceOwners[2]).toBe(2);
    expect(next.provinceOwners[3]).toBeUndefined();
    expect(original.provinceOwners[2]).toBe(1);
    expect(original.provinceOwners[3]).toBe(1);
    expect(next.armies).toBe(original.armies);
    expect(Object.keys(next.provinceOwners)).toHaveLength(3_302);
    const later = applyDelta(next, { changed: { simulationTick: 3 }, upserts: {}, removals: {}, redactions: [] });
    expect(later.provinceOwners).toBe(next.provinceOwners);
    expect(later.simulationTick).toBe(3);
  });

  it('applies scalar changes, upserts, removals, and redactions without mutating the baseline', () => {
    const original = baseline();
    original.armies.a = { id: 'a', name: 'A', ownerCountryId: 1, ownerName: 'A', ownerColor: '#fff', x: 0, z: 0, own: true, contact: 'visible', status: 'idle', composition: null, moveOrder: null };
    const next = applyDelta(original, {
      changed: { ownCountry: { id: 1, name: 'Updated' } },
      upserts: { provinceOwners: { 2: 1 } },
      removals: { armies: ['a'] },
      redactions: ['armies.a'],
    });
    expect(next.ownCountry).toEqual({ id: 1, name: 'Updated' });
    expect(next.provinceOwners[2]).toBe(1);
    expect(next.armies.a).toBeUndefined();
    expect(original.armies.a).toBeDefined();
  });
});
