import { describe, expect, it } from 'vitest';
import { districts } from '../../scripts/world/districts.mjs';
import { lots, regionOf } from '../../scripts/world/district-land.mjs';
import { FLORA, STRUCTURE_ID, TOWN_MESHES } from '../../unit-art/scene/catalog.ts';
import { FACILITY_ORDER, FACILITY_SIZE, footprint, overlaps, siteOffset } from '../../unit-art/scene/plots.ts';

function fixture() {
  const size = 143;
  const n = size * size;
  const surface = new Uint8Array(4 * n);
  const provinceIds = new Uint16Array(n);
  const coastField = new Uint8Array(2 * n);
  for (let k = 0; k < n; k++) {
    if (k % size < 126) {
      provinceIds[k] = 8;
      coastField[k * 2] = 255;
      surface[k * 4 + 3] = 255;
      surface[k * 4 + 1] = 2;
    } else surface[k * 4 + 2] = 19;
  }
  return {
    height: size, width: size, worldWidth: size, worldHeight: size, wrapX: false,
    heights: new Float32Array(n).fill(2), surface, provinceIds,
    coastWidth: size, coastHeight: size, waterwayField: new Uint8Array(n * 2), coastField,
    provinces: [{ id: 7, visualBiome: 'Mediterranean', center: [72, 72], population: 304000, coastal: true, terrainId: 14 }],
    capitalProvinceIds: new Set([7]),
    network: { edges: [{ id: 9, dotted: false, pointOffset: 0, pointCount: 73 }] },
    centers: Float32Array.from({ length: 146 }, (_, i) => i % 2 ? 72 : Math.floor(i / 2)),
  };
}

describe('district compiler', () => {
  it('only writes the terrestrial cover channel and repeats every address and instance exactly', () => {
    const source = fixture();
    const before = structuredClone(source);
    const a = districts(source), b = districts(structuredClone(before));
    for (const key of ['sites', 'trees', 'buildings', 'lamps', 'barriers', 'signs']) {
      expect(a[key]).toEqual(b[key]);
      expect(a[key].every(Number.isFinite)).toBe(true);
    }
    expect(a.trees.length).toBeGreaterThan(0);
    expect(a.buildings.length).toBeGreaterThan(80);
    expect(a.buildings.filter((_, i) => i % 8 === 7).every(id => !!TOWN_MESHES[id])).toBe(true);
    expect(a.trees.filter((_, i) => i % 8 === 3).every(id => !!FLORA[id])).toBe(true);
    expect(source.surface.some((v, i) => i % 4 === 2 && v > 200)).toBe(true);
    expect(source.surface.every((v, i) => (i % 4 === 2 && source.surface[i + 1]) || before.surface[i] === v)).toBe(true);
    expect({ ...source, surface: null }).toEqual({ ...before, surface: null });
    expect(a.audit.byStyle.mediterranean).toBeGreaterThan(0);
    expect(a.audit.districts.missing).toEqual([]);
  });

  it('keeps roads open, separates full campuses and points slipways toward the water', () => {
    const { sites, buildings, trees } = districts(fixture());
    const route = footprint(36, 72, 72, 7, 0);
    const known = [];
    for (const key of FACILITY_ORDER) {
      const offset = siteOffset(7, key);
      const [x, z, yaw, scale] = sites.subarray(offset, offset + 4);
      if (key === 'airbase') { expect(scale).toBe(0); continue; }
      expect(scale, key).toBeGreaterThan(0.5);
      const [w, , d] = FACILITY_SIZE[key];
      const rect = footprint(x, z, w * scale, d * scale, yaw);
      expect(overlaps(rect, route), key).toBe(false);
      for (const other of known) expect(overlaps(other, rect), key).toBe(false);
      known.push(rect);
      if (key === 'shipyard') {
        expect(x).toBeGreaterThan(120);
        expect(x - Math.sin(yaw) * d * scale * 0.5).toBeGreaterThan(126);
      }
    }
    const group = lots(143, false);
    for (let i = 0; i < buildings.length; i += 8) {
      const [x, z, w, , d, yaw, , id] = buildings.subarray(i, i + 8);
      const rect = footprint(x, z, w, d, yaw);
      expect(overlaps(rect, route)).toBe(false);
      expect(group.free(rect)).toBe(true);
      group.add(rect);
      if (id !== STRUCTURE_ID.quay && id !== STRUCTURE_ID.wharf) expect(x + rect.rx).toBeLessThan(126.01);
    }
    for (let i = 0; i < trees.length; i += 8) {
      const rect = footprint(trees[i], trees[i + 1], 0.05, 0.05, 0);
      expect(overlaps(rect, route)).toBe(false);
      expect(group.free(rect)).toBe(true);
    }
  });

  it('accounts for rotation and world wrapping at the last partial cell', () => {
    const grid = lots(13562, true);
    grid.add(footprint(13560, 1400, 4, 17, Math.PI / 2));
    expect(grid.free(footprint(1, 1400, 3, 5, 0.4))).toBe(false);
    expect(grid.free(footprint(1, 1406, 3, 5, 0.4))).toBe(true);
    const bounded = lots(5935, false);
    bounded.add(footprint(5933, 200, 21, 14, 0.44));
    expect(bounded.free(footprint(4, 200, 14, 21, 0.78))).toBe(true);
  });

  it('keeps architecture independent of current ownership', () => {
    const p = fixture().provinces[0];
    for (const [tag, kit] of [['Boreal', 'northern'], ['Jungle', 'tropical'], ['Desert', 'arid'],
      ['Mediterranean', 'mediterranean'], ['', 'industrial']]) {
      const town = { ...p, center: [6400, 1850], visualBiome: tag };
      expect(regionOf({ ...town, owner: 43 }, 13562, 7000)).toBe(kit);
      expect(regionOf({ ...town, owner: 9 }, 13562, 7000)).toBe(kit);
    }
    expect(regionOf({ ...p, center: [11200, 3000], visualBiome: '' }, 13562, 7000)).toBe('eastAsian');
  });
});
