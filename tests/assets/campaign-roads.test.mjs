import { expect, it } from 'vitest';
import { buildCampaignRoads } from '../../scripts/world/campaign-roads.mjs';
import { alpineSampler, sculptLandscape, shelfDistance } from '../../scripts/world/landscape.mjs';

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

it('keeps the mountain mesh periodic and shares its profile with the high-frequency material', () => {
  const width = 13562;
  const h = alpineSampler(width);
  const samples = [];
  for (let x = -127; x < 820; x += 3.72) {
    const z = 1633.82 + x * .225;
    expect(h(x, z)).toBeCloseTo(h(x + width, z), 8);
    samples.push(h(x, z));
  }
  expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(.45);
});

it('preserves water mesh samples and town footprints while breaking up the shape between parallel passes', () => {
  const size = 160;
  const make = () => {
    const heights = new Float32Array(size * size).fill(32);
    const surface = new Uint8Array(size * size * 4).fill(255);
    for (let i = 0; i < heights.length; i++) surface[i*4] = i%size < 10 ? 4 : 2;
    const roads = [];
    for (const z of [38.5, 120.5]) for (let x=0; x<size; x++) roads.push(x+.5, z);
    const water = [28.85, 32, 75.98, 0, 0, 0, 0, 0, 0, 0];
    sculptLandscape({ heights, surface, width:size, height:size, worldWidth:size, worldHeight:size,
      roads: new Float32Array(roads), waterways: new Float32Array(water) });
    return heights;
  };
  const h = make(), other = make();
  expect(h.every((n,i) => n === other[i] && n >= 32)).toBe(true);
  expect(h.every((n,i) => i%size >= 10 || n === 32)).toBe(true);
  for (const z of [75,76]) for (const x of [28,29]) expect(h[z*size+x]).toBe(32);
  const pass = h.slice(80*size + 15, 81*size);
  expect(Math.max(...pass) - Math.min(...pass)).toBeGreaterThan(6);
});

it('joins the raised approaches and leaves the inside of a bridge fork free of walls', () => {
  const input = fixture();
  const centers = [];
  const nodes = [{ id: 0, x: 27.5, z: 31.5 }];
  const edges = [];
  for (const [stepX,stepZ,count] of [[1,0,39],[1,.36,39],[-1,0,24],[1,.1,37]]) {
    const id = edges.length;
    edges.push({id, from:0, to:id+1, pointOffset:centers.length / 2, pointCount:count, dotted:id===3});
    for (let k=0; k<count; k++) centers.push(27.5+stepX*k,31.5+stepZ*k);
    nodes.push({id:id+1,x:centers.at(-2),z:centers.at(-1)});
  }
  input.network = {edges,nodes};
  input.centers = new Float32Array(centers);
  const road = buildCampaignRoads(input);
  const [a,b] = road.bridges;
  expect(road.bridges.map(t => t.edge)).toEqual([0,1]);
  expect(a.crest).toBe(b.crest);
  expect(a.gaps.length).toBe(a.to-a.from);
  expect(b.gaps.length).toBe(b.to-b.from);
  expect(a.gaps).toContain(2);
  expect(b.gaps).toContain(1);
  expect(a.gaps.every(mask => mask < 4)).toBe(true);
  const surface = (x,z) => 5 + Math.max(0, road.roadField[(z*72+x)*2]-128) / 12.7;
  expect(surface(27,31)).toBeCloseTo(a.crest,1);
  expect(surface(25,31)).toBeCloseTo(a.crest,1);
  expect(surface(9,31)).toBeLessThan(5.5);
  expect(road.roadVertices.every(Number.isFinite)).toBe(true);
  expect(road.roadIndices.every(i => i < road.roadVertices.length / 9)).toBe(true);
});
