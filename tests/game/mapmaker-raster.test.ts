import { describe, expect, it } from 'vitest';
import { fillGeneratedPolygon } from '../../scripts/world/source-data.mjs';
import { ID_HEIGHT, ID_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from '../../scripts/world/config.mjs';

describe('Mapmaker ring rasterization', () => {
  it('fills one province around a lake without overwriting an island inside it', () => {
    const raster = new Uint16Array(ID_WIDTH * ID_HEIGHT);
    const square = (a: number, b: number, c: number, d: number) => [
      [a * WORLD_WIDTH, b * WORLD_HEIGHT], [c * WORLD_WIDTH, b * WORLD_HEIGHT],
      [c * WORLD_WIDTH, d * WORLD_HEIGHT], [a * WORLD_WIDTH, d * WORLD_HEIGHT],
    ];
    fillGeneratedPolygon(raster, { outer: square(0.42, 0.42, 0.47, 0.47), holes: [] }, 2);
    fillGeneratedPolygon(raster, { outer: square(0.1, 0.1, 0.9, 0.9), holes: [square(0.3, 0.3, 0.6, 0.6)] }, 1);
    const at = (x: number, y: number) => raster[Math.floor(y * ID_HEIGHT) * ID_WIDTH + Math.floor(x * ID_WIDTH)];
    expect(at(0.2, 0.2)).toBe(1);
    expect(at(0.4, 0.4)).toBe(0);
    expect(at(0.45, 0.45)).toBe(2);
  });
});
