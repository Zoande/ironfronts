import { describe, expect, it } from 'vitest';
import { FRONTIER_REACH, FrontierField } from '../../src/rendering/frontier-field';
import { buildCountryColorBuffer } from '../../src/country-labels/colors';
import type { CountryRecord, WorldManifest } from '../../src/rendering/types';

function map(wrapX = false) {
  return {
    world: { width: 768, height: 128, wrapX },
    fields: { terrainAlbedo: { width: 768, height: 128 } },
  } as WorldManifest;
}
const line = (x: number, a: number, b: number, y0 = 12.5, y1 = 90.5) => [x, y0, x, y1, a, b, 11, 12];

describe('the national colour wash', () => {
  it('uses the nearest point of each land frontier, including its ends and corners', () => {
    const lines = new Float32Array([...line(99.5, 1, 2), ...line(230, 2, 0), ...line(360, 2, 3)]);
    const field = new FrontierField(map(), lines, new Uint32Array([0, 4, 5, 5]));
    const at = (x: number, z: number) => field.pixels[z * field.width + x];
    expect(at(99, 60)).toBe(255);
    expect(at(103, 93)).toBe(at(94, 60));
    expect(at(99 + FRONTIER_REACH, 60)).toBe(0);
    expect(at(99 - FRONTIER_REACH / 2, 60)).toBe(128);
    expect(at(230, 60)).toBe(0);
    expect(at(360, 60)).toBe(0);
  });

  it('does not accumulate ink at joins, repeated segments, or a zero-length segment', () => {
    const owners = new Uint32Array([0, 9, 5]);
    const lines = [...line(141.5, 1, 2, 12.5, 55), ...line(141.5, 1, 2, 55, 90.5), ...line(141.5, 1, 2, 55, 55)];
    const whole = new FrontierField(map(), new Float32Array(line(141.5, 1, 2)), owners);
    const split = new FrontierField(map(), new Float32Array([...lines, ...lines]), owners);
    expect(split.pixels.every((p, i) => p === whole.pixels[i])).toBe(true);
  });

  it('redraws both sides of a transfer, preserves neighbours and touches each affected tile once', () => {
    const owners = new Uint32Array([0, 1, 2, 2, 4]);
    const lines = new Float32Array([...line(244, 1, 2), ...line(274, 2, 3), ...line(306, 3, 4)]);
    const field = new FrontierField(map(), lines, owners);
    owners[2] = 1;
    const updated: number[] = [];
    field.update([2, 2], tile => updated.push(tile.x));
    expect(updated).toEqual([0, 256]);
    const rebuilt = new FrontierField(map(), lines, owners);
    expect(field.pixels.every((p, i) => p === rebuilt.pixels[i])).toBe(true);
  });

  it('wraps and clears the halo only on the campaign with a horizontal seam', () => {
    const owners = new Uint32Array([0, 3, 5]);
    const lines = new Float32Array(line(1, 1, 2));
    const world = new FrontierField(map(true), lines, owners);
    const bounded = new FrontierField(map(), lines, owners);
    const i = 768 * 54 - 1;
    expect(world.pixels[i]).toBeGreaterThan(240);
    expect(bounded.pixels[i]).toBe(0);
    owners[1] = 5;
    world.update([1], () => {});
    expect(world.pixels[i]).toBe(0);
  });
});

describe('campaign pigments', () => {
  it('keeps neutral swatches neutral and retains the original hue and lightness of country colours', () => {
    const data = buildCountryColorBuffer([
      { id: 1, color: '#808080' }, { id: 2, color: '#7895a0' }, { id: 3, color: '#ff00ff' },
    ] as CountryRecord[]);
    expect(data[4]).toEqual(data[6]);
    const [r, g, b] = data.slice(8, 11);
    expect(b - r).toBeGreaterThan(.24);
    expect((g - r) / (b - r)).toBeCloseTo((149 - 120) / (160 - 120));
    expect(r * .25 + g * .65 + b * .1).toBeCloseTo((120 * .25 + 149 * .65 + 160 * .1) / 255);
    expect(data.every(n => n >= 0 && n <= 1)).toBe(true);
  });
});
