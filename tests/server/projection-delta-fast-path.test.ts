import { describe, expect, it, vi } from 'vitest';
import { diffProjection } from '../../apps/game-server/src/projection-delta';
import type { PlayerProjection } from '../../packages/protocol/src/projection';

function worldProjection(): PlayerProjection {
  const provinceOwners = Object.fromEntries(Array.from({ length: 3_303 }, (_, i) => [i, i % 200]));
  return {
    simulationTick: 10,
    viewerCountryId: 1,
    startCamera: { x: 0, z: 0, distance: 900 },
    countries: { 1: { id: 1, name: 'A', color: '#f00', controller: 'player', alive: true } },
    ownCountry: { id: 1 },
    provinceOwners,
    provinceBuildings: {}, provinceActions: {}, productionQueues: {},
    constructionQueues: {}, provinceEconomies: {}, rallyPoints: {},
    armies: {}, relations: {},
  } as unknown as PlayerProjection;
}

describe('large multiplayer projection CPU fast path', () => {
  it('does not JSON-serialize thousands of unchanged primitive owners', () => {
    const previous = worldProjection();
    const next = structuredClone(previous);
    const stringify = vi.spyOn(JSON, 'stringify');
    try {
      expect(diffProjection(previous, next)).toBeNull();
      // Object fields still undergo deep comparison, but 3303 equal numeric
      // owner entries should bypass the JSON.stringify fallback entirely.
      expect(stringify.mock.calls.length).toBeLessThan(50);
    } finally {
      stringify.mockRestore();
    }
  });

  it('still delivers changed province ownership without dropping redactions', () => {
    const previous = worldProjection();
    const next = structuredClone(previous);
    next.provinceOwners[1600] = 2;
    const delta = diffProjection(previous, next);
    expect(delta?.upserts.provinceOwners?.['1600']).toBe(2);
    expect(previous.provinceOwners[1600]).not.toBe(2);
  });
});
