import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/game/construction';
import { M } from '../../src/shaders/scenery-materials';
import { facilityMesh, maxFacilityTier } from '../../src/rendering/scenery/facilities';
import { FACILITY_ORDER } from '../../unit-art/scene/plots';

describe('detailed facilities follow the playable catalog', () => {
  it('has a full set of 48 tiers, including all military and civilian designs', () => {
    expect([...FACILITY_ORDER].sort()).toEqual(Object.keys(BUILDINGS).sort());
    expect(FACILITY_ORDER.reduce((n, type) => n + maxFacilityTier(type), 0)).toBe(48);
    for (const type of FACILITY_ORDER) expect(maxFacilityTier(type)).toBe(BUILDINGS[type].tiers.length);
  });

  for (const type of FACILITY_ORDER) {
    it(type + ' has a unique shape at each tier and distance, plus three states of active work', () => {
      const paletteLength = Object.keys(M).length;
      const seen = new Set<string>();
      for (let tier = 1; tier <= maxFacilityTier(type); tier++) {
        for (const stage of [0, 1, 2, 3] as const) {
          let previous = Infinity;
          for (const lod of [0, 1, 2] as const) {
            const { vertices, indices } = facilityMesh({ type, tier, stage }, lod);
            const ctx = [type, tier, stage, lod].join(' ');
            expect(vertices.length % 7, ctx).toBe(0);
            expect(indices.length % 6, ctx).toBe(0);
            expect(indices.length, ctx).toBeLessThan(previous);
            previous = indices.length;
            expect(indices.length / 3, ctx).toBeLessThan([16000, 3600, 905][lod]);
            expect(vertices.every(Number.isFinite), ctx).toBe(true);
            expect(indices.every(i => i < vertices.length / 7), ctx).toBe(true);
            let width = 0, depth = 0, base = Infinity, peak = 0;
            const xyz = new Float32Array(vertices.length / 7 * 3);
            for (let i = 0; i < vertices.length; i += 7) {
              const mat = vertices[i + 6];
              if (!Number.isInteger(mat) || mat < 0 || (mat & 63) >= paletteLength || mat >= 8 * 64) throw Error('paint ' + mat);
              const k = i / 7 * 3;
              xyz[k] = vertices[i]; xyz[k + 1] = vertices[i + 1]; xyz[k + 2] = vertices[i + 2];
              width = Math.max(width, Math.abs(xyz[k]));
              depth = Math.max(depth, Math.abs(xyz[k + 2]));
              base = Math.min(base, xyz[k + 1]);
              peak = Math.max(peak, xyz[k + 1]);
            }
            expect(width, ctx).toBeLessThan(0.55);
            expect(depth, ctx).toBeLessThan(0.57);
            expect(base, ctx).toBeLessThan(0);
            expect(peak, ctx).toBeGreaterThan(0.24);
            // Compare positions rather than color changes, even on distant meshes.
            const digest = createHash('sha256').update(xyz).digest('hex');
            expect(seen.has(digest), ctx).toBe(false);
            seen.add(digest);
          }
        }
      }
      expect(() => facilityMesh({ type, tier: 0, stage: 0 }, 0)).toThrow(RangeError);
    });
  }
});
