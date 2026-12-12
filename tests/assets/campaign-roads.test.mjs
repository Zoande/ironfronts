import { expect, it } from 'vitest';
import { buildCampaignRoads } from '../../scripts/world/campaign-roads.mjs';
import { sculptLandscape, shelfDistance } from '../../scripts/world/landscape.mjs';

function fixture(dotted = false) {
  const size = 72;
  const waterwayField = new Uint8Array(size * size * 2);
  for (let z = 0; z < size; z++) {
    for (let x = 33; x < 39; x++) waterwayField[(z * size + x) * 2] = 255;
  }
  return {
    height: size, width: size, worldWidth: size, worldHeight: size,
    heights: new Float32Array(size * size).fill(5),
    coastWidth: size, coastHeight: size, waterwayField,
    coastField: new Uint8Array(size * size * 2).fill(255),
    waterways: new Float32Array(),
    network: { edges: [{ id: 8, dotted, pointOffset: 0, pointCount: size }] },
    centers: Float32Array.from({ length: 2 * size }, (_, i) => i % 2 ? 36.5 : Math.floor(i / 2) + 0.5),
  };
}

it('grades a supported crossing on a physical edge, keeping the route and terrain unchanged', () => {
  const input = fixture();
  const original = input.centers.slice();
  const roads = buildCampaignRoads(input);
  expect(roads.bridges).toHaveLength(1);
  expect(roads.bridges[0].edge).toBe(8);
  expect(roads.roadField[(36 * 72 + 36) * 2]).toBeGreaterThan(128);
  expect(roads.roadField[(36 * 72 + 4) * 2]).toBeLessThan(128);
  const materials = new Set(roads.roadVertices.filter((_, i) => i % 9 === 8));
  expect(materials).toEqual(new Set([0, 2, 3, 4, 5]));
  expect(roads.roadVertices.every(Number.isFinite)).toBe(true);
  expect(roads.roadIndices.every(i => i < roads.roadVertices.length / 9)).toBe(true);
  expect(roads.chunkRanges.roads.reduce((n, c) => n + c.indexCount, 0)).toBe(roads.roadIndices.length);
  expect(input.centers).toEqual(original);
  expect(input.heights.every(v => v === 5)).toBe(true);
});

it('leaves abstract links dotted without a deck, lane or placement exclusion', () => {
  const roads = buildCampaignRoads(fixture(true));
  expect(roads.bridges).toHaveLength(0);
  expect(roads.roadVertices).toHaveLength(0);
  expect(roads.roadClearance.some(Boolean)).toBe(false);
  expect(roads.hiddenConnectionVertices.length).toBeGreaterThan(0);
});

it('pins the four terrain samples under every route and keeps the shelf periodic', () => {
  const input = fixture();
  const surface = new Uint8Array(72 * 72 * 4).fill(255);
  for (let i = 0; i < surface.length; i += 4) surface[i] = 2;
  sculptLandscape({ ...input, roads: input.centers, surface });
  expect(input.heights.some(v => v > 5)).toBe(true);
  expect(input.heights.subarray(36 * 72, 38 * 72).every(v => v === 5)).toBe(true);
  const shore = new Uint8Array(30 * 24);
  shore[12 * 30] = 1;
  const d = shelfDistance(shore, 30, 24);
  expect(d[12 * 30 + 1]).toBeCloseTo(d[12 * 30 + 29]);
  expect(d[12 * 30 + 5]).toBeCloseTo(d[12 * 30 + 25]);
});
