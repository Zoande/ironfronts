import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { loadWorld } from '../../apps/game-server/src/world-loader';
import { shipyardLaunchPoint } from '../../src/game/naval/navigation';
import { BUILDING_IDS } from '../../src/game/building-ids';
import { FLORA, TOWN_MESHES } from '../../unit-art/scene/catalog';
import { FACILITY_ORDER, FACILITY_SIZE, footprint, overlaps, siteOffset, SITE_STRIDE } from '../../unit-art/scene/plots';
import type { WorldManifest } from '../../src/rendering/types';

it.each(['world', 'europe'])('has capacity for every legal facility on %s including river launches', async campaign => {
  const root = 'public/' + campaign;
  const { world } = await loadWorld(root);
  const scene = JSON.parse(await readFile(root + '/hydrology/world.json', 'utf8')) as WorldManifest;
  const data = await readFile(root + '/hydrology/sites.f32');
  const sites = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
  expect(sites.every(Number.isFinite)).toBe(true);
  expect(sites.length % (SITE_STRIDE * FACILITY_ORDER.length)).toBe(0);
  expect(new Set(FACILITY_ORDER)).toEqual(new Set(BUILDING_IDS));
  const missing: string[] = [], collisions: string[] = [];
  let ports = 0;
  for (const province of world.provinces) {
    const group = [];
    for (const key of FACILITY_ORDER) {
      if (key === 'shipyard') {
        if (!shipyardLaunchPoint(world, province.id)) continue;
        ports++;
      } else if (['aircraftFactory', 'tankPlant', 'industry', 'missileSite'].includes(key) && !province.urban) continue;
      else if (key === 'airbase' && province.urban) continue;
      const offset = siteOffset(province.id, key);
      const [x, z, yaw, scale] = sites.subarray(offset, offset + SITE_STRIDE);
      if (!(scale > 0) || x < 0 || x >= world.width || z < 0 || z >= world.height) {
        missing.push(province.id + '/' + key);
        continue;
      }
      const [w, , d] = FACILITY_SIZE[key];
      const rect = footprint(x, z, w * scale, d * scale, yaw);
      for (const item of group) {
        let dx = rect.x - item.rect.x;
        if (scene.world.wrapX) dx -= Math.round(dx / world.width) * world.width;
        if (overlaps(item.rect, rect, -0.01, dx)) collisions.push(province.id + '/' + key + '/' + item.key);
      }
      group.push({ rect, key });
    }
  }
  expect(ports).toBe(campaign === 'world' ? 252 : 78);
  expect(missing).toEqual([]);
  expect(collisions).toEqual([]);
  for (const key of ['trees', 'buildings'] as const) {
    const ranges = scene.propChunks[key];
    const types = key === 'trees' ? FLORA.length : TOWN_MESHES.length;
    expect(ranges.every(range => range.groups.length === types)).toBe(true);
    expect(ranges.reduce((a, r) => a + r.instanceCount, 0)).toEqual(scene.buffers[key].count);
    expect(ranges.every(r => r.groups.reduce((a, g) => a + g.instanceCount, 0) === r.instanceCount)).toBe(true);
  }
}, 60_000);
