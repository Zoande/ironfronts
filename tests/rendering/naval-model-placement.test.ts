import { describe, expect, it } from 'vitest';
import { NavalModelWater } from '../../src/rendering/naval-model-placement';

function coastMap(isLand: (x: number, z: number) => boolean, wrapX = false): NavalModelWater {
  const width = 256, height = 160;
  const coast = new Uint8Array(width * height * 2);
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) coast[(z * width + x) * 2] = isLand(x, z) ? 255 : 0;
  }
  return new NavalModelWater(
    { width, height, wrapX, overlapX: 0 },
    { width, height, url: 'coast.rg8', format: 'rg8unorm' },
    coast,
  );
}

describe('ship hull placement', () => {
  it('keeps forward offsets in open water and shifts an overlapping hull back from the fleet center at a coast', () => {
    const water = coastMap(x => x >= 160);
    const forward = { x: 1, z: 0 };
    const anchor = { start: { x: 100, z: 80 }, end: { x: 110, z: 80 } };
    const preferred = { start: { x: 115, z: 80 }, end: { x: 125, z: 80 } };
    expect(water.place(preferred, anchor, forward, 6)).toEqual(preferred);

    const coastalAnchor = { start: { x: 156, z: 80 }, end: { x: 158, z: 80 } };
    const coastalSlot = { start: { x: 170, z: 80 }, end: { x: 175, z: 80 } };
    const placement = water.place(coastalSlot, coastalAnchor, forward, 6)!;
    expect(placement.start.x + 6).toBeLessThan(160);
    expect(placement.end.x + 6).toBeLessThan(160);
    expect(placement.start.z).toBe(80);
  });

  it('stops a model interpolation that would cross land between two water positions', () => {
    const water = coastMap((x, z) => x >= 123 && x <= 130 && z >= 65 && z <= 80);
    const leg = { start: { x: 110, z: 72 }, end: { x: 145, z: 72 } };
    const placement = water.place(leg, leg, { x: 1, z: 0 }, 4)!;
    expect(placement.start).toEqual(leg.start);
    expect(placement.end.x).toBeGreaterThan(110);
    expect(placement.end.x + 4).toBeLessThan(123);
  });
});

it('fits a broadside in a narrow sound and leaves enough room for both ends', () => {
  const sound=coastMap((x,z)=>z<74 || z>85 || x>=120);
  expect(sound.fitsHull(80,80,14.5)).toBe(false);
  expect(sound.fitsMooring(80,80,0)).toBe(true);
  expect(sound.fitsMooring(80,80,Math.PI/2)).toBe(false);
  expect(sound.fitsMooring(107,80,0)).toBe(false);
  expect(sound.fitsMooring(3,80,0)).toBe(false);
  expect(coastMap(()=>false,true).fitsMooring(3,80,0)).toBe(true);
});
