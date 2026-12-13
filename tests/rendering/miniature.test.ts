import { describe, expect, it } from 'vitest';
import { paintMiniature } from '../../src/rendering/miniature';
import { facilityMesh } from '../../src/rendering/scenery/facilities';
import { FACILITY_ORDER, FACILITY_SIZE } from '../../unit-art/scene/plots';
import { scenerySwatches } from '../../src/shaders/scenery-materials';
import { Kit } from '../../src/rendering/scenery/kit';

describe('orthographic building stamps', () => {
  it('respects front faces, depth and the near-ground cut plane', () => {
    const b = new Kit(0);
    b.box(0, 0, 0, 3, 1, 3, 0);
    b.box(0, 1, 0, 1, 1, 1, 1);
    b.box(0, -4, 0, 5, 2, 5, 2);
    b.face([[-1, 2, -1], [1, 2, -1], [1, 2, 1], [-1, 2, 1]], 2);
    const data = paintMiniature({ ...b.finish(), size: [1, 1, 1], palette: [0xff0000, 0xff00, 0xff] },
      { width: 100, height: 100, span: 5, pitch: Math.PI / 2, shadow: 0 });
    const rgb = (x: number) => Array.from(data.subarray((5000 + x) * 4, (5000 + x + 1) * 4));
    expect(rgb(4)).toEqual([0, 0, 0, 0]);
    expect(rgb(30)).toEqual([255, 0, 0, 255]);
    expect(rgb(50)).toEqual([0, 255, 0, 255]);
  });

  it('bakes a distinct overhead image from every tier', () => {
    const palette = Array.from({ length: 512 }, (_, i) => Object.values(scenerySwatches)[i & 63]);
    const images = new Set<number>();
    for (const type of FACILITY_ORDER) for (let tier = 1; tier <= (type === 'airbase' ? 3 : 5); tier++) {
      const size = FACILITY_SIZE[type];
      const data = paintMiniature({ ...facilityMesh({ type, tier, stage: 0 }, 1), size, palette },
        { width: 128, height: 128, span: size[0] * 1.49, pitch: 1.188 });
      let pixels = 0, hash = 0;
      for (let i = 0; i < data.length; i++) {
        if (i % 4 === 3 && data[i] === 255) pixels++;
        hash = Math.imul(hash ^ data[i], 16777619);
      }
      expect(pixels, type).toBeGreaterThan(1150);
      expect(images.has(hash), type + ' tier ' + tier).toBe(false);
      images.add(hash);
    }
    expect(images.size).toBe(48);
  });
});
