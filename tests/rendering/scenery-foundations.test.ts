import { expect, it } from 'vitest';
import { foundationHeight, groundBuildings } from '../../src/rendering/scenery/foundation';

it('keeps shore foundations above the sea and adapts to a rotated downhill lot', () => {
  expect(foundationHeight(1, 2, 1, 3, 0, () => 0.12)).toBeCloseTo(0.73);
  const hillside = (x: number) => 4 + (x - 37) * 0.12;
  const along = foundationHeight(37, 10, 12, 4, 0, hillside);
  const across = foundationHeight(37, 10, 12, 4, Math.PI / 2, hillside);
  expect(along).toBeGreaterThan(across);
  expect(across).toBeGreaterThan(4);
  const disk = Float32Array.of(37, 10, 12, 5, 4, 0, 0.16, 29);
  const gpu = groundBuildings(disk.buffer, hillside, false);
  expect(gpu[7]).toBeCloseTo(along);
  expect(disk[7]).toBe(29);
  expect(Array.from(gpu.subarray(0, 7))).toEqual(Array.from(disk.subarray(0, 7)));
});
