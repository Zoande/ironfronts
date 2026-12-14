import { expect, it } from 'vitest';
import { SEA_LEVEL, solveRiverProfiles } from '../../scripts/world/river-profiles.mjs';
import { carveProfileBeds } from '../../scripts/world/river-overlay-terrain.mjs';
import { buildVisualRiverField } from '../../scripts/world/visual-rivers.mjs';

it('keeps an uphill reach near its bed and a lowland outlet at sea level', () => {
  const width = 25;
  const height = 11;
  const row = 5;
  const size = width * height;
  const provinceIds = new Uint16Array(size).fill(1);
  const movementMask = new Uint8Array(size);
  const visualMask = new Uint8Array(size);
  const heights = new Float32Array(size);
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = z * width + x;
      if (x < 3 || (z >= 2 && z <= 4 && x >= 18 && x <= 20)) provinceIds[index] = 0;
      heights[index] = x < 3 ? 0 : Math.max(1.2, 30 - Math.abs(14 - x) * 2.6);
      if (z === row && x >= 3 && x <= 22) visualMask[index] = 255;
    }
  }
  const result = solveRiverProfiles({
    provinceIds, movementMask, visualMask, heights, heightWidth: width, heightHeight: height,
    width, height, worldWidth: width, worldHeight: height, wrapX: false,
  });
  const elevation = (x) => result.levelAt(x + 0.5, row + 0.5);
  expect(elevation(3)).toBeCloseTo(SEA_LEVEL);
  expect(elevation(14)).toBeGreaterThan(28);
  expect(elevation(14)).toBeGreaterThan(elevation(19) + 10);
  expect(elevation(19)).toBeGreaterThan(15);
});

it('limits excavation even when a low reach lies beside a steep bank', () => {
  const width = 15;
  const height = 15;
  const size = width * height;
  const heights = new Float32Array(size).fill(40);
  const riverMask = new Uint8Array(size);
  const center = 7 * width + 7;
  riverMask[center] = 1;
  const report = carveProfileBeds({
    heights, width, height, worldWidth: width, worldHeight: height, wrapX: false,
    profiles: { samples: [{ worldX: 7.5, worldZ: 7.5, level: SEA_LEVEL }], report: { seaLevel: SEA_LEVEL } },
    terrainTopology: new Uint8Array(size).fill(1), riverMask, maskWidth: width, maskHeight: height,
  });
  expect(heights[center]).toBe(37);
  expect(heights[0]).toBeGreaterThan(39);
  expect(report.maximumCut).toBeLessThanOrEqual(report.cutLimit);
});

it('retains the narrow edges of an upland basin and keeps a coastal inlet open', () => {
  const width = 44;
  const height = 32;
  const build = (elevation, coastal) => {
    const provinceIds = Uint16Array.from({ length: width * height }, (_, index) => {
      const x = index % width;
      const z = Math.floor(index / width);
      const basin = x >= 10 && x <= 33 && z >= 8 && z <= 24;
      const opening = coastal && x >= 21 && x <= 32 && z < 8;
      return basin || opening ? 0 : 1;
    });
    return buildVisualRiverField({
      provinceIds, movementMask: new Uint8Array(provinceIds.length),
      networkData: { nodes: [] }, connectionData: { segments: [] },
      width, height, worldWidth: width, worldHeight: height, wrapX: false,
      shorelineTerrain: { width, height, heights: new Float32Array(provinceIds.length).fill(elevation) },
    }).report;
  };
  const lowland = build(1, false);
  const upland = build(20, false);
  const coastal = build(20, true);
  expect(lowland.openWaterComponents).toBeGreaterThan(0);
  expect(upland.retainedUplandComponents).toBe(lowland.openWaterComponents);
  expect(upland.joinedUplandPixels).toBeGreaterThan(0);
  expect(coastal.openWaterComponents).toBeGreaterThan(0);
  expect(coastal.retainedUplandComponents).toBe(0);
  expect(coastal.joinedUplandPixels).toBe(0);
});

it('prevents an inlet across a watershed from lifting a navigable river above a low valley', () => {
  const width = 151, height = 7, size = width * height;
  const heights = new Float32Array(size);
  const provinceIds = new Uint16Array(size).fill(1);
  const movementMask = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) {
    const x = i % width;
    if (x < 3) provinceIds[i] = 0;
    else heights[i] = Math.min(20, 1 + (x - 3) * .52, 4 + Math.max(0, 130 - x) * .49);
    if (x >= 3 && Math.floor(i / width) === 3) movementMask[i] = 255;
  }
  const profile = solveRiverProfiles({
    provinceIds, movementMask, visualMask: new Uint8Array(size), heights, heightWidth: width, heightHeight: height,
    width, height, worldWidth: width, worldHeight: height, wrapX: false,
  });
  expect(profile.report.bankLimited).toBeGreaterThan(0);
  expect(profile.report.maximumDrainageGrade).toBeLessThanOrEqual(profile.report.gradeLimit + .00001);
  expect(profile.levelAt(142.5, 3.5)).toBeCloseTo(3.4);
  expect(profile.levelAt(74.5, 3.5)).toBeGreaterThan(18);
  expect(profile.levelAt(3.5, 3.5)).toBeCloseTo(SEA_LEVEL);
});
