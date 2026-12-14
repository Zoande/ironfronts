import { describe, expect, it } from 'vitest';
import { STRUCTURE_ID, STRUCTURES } from '../../unit-art/scene/catalog';
import { FACILITY_ORDER, siteOffset, SITE_STRIDE } from '../../unit-art/scene/plots';
import { CampaignDistricts, lotPoint } from '../../src/rendering/scenery/districts';
import { facilityMesh } from '../../src/rendering/scenery/facilities';
import { GRADE } from '../../src/rendering/scenery/grounds';
import { townMesh } from '../../src/rendering/scenery/town';
import { BLOCK_PITCH, LIFE_STRIDE, TownLife } from '../../src/rendering/scenery/town-life';

const world = { width: 1200, height: 900, overlapX: 0, wrapX: true };
const camera = { revision: 1, distance: 45, target: [0,0,110], position: [0,43,123] };
const all = () => true;
function fixture(type: 'mill' | 'quay' = 'mill') {
  const b = new Float32Array([1198, 110, ...STRUCTURES[type], Math.PI/2, 1.47, STRUCTURE_ID[type]]);
  const grounded = b.slice();
  grounded[7] = 3;
  const row = [{ firstInstance: 0, instanceCount: 1, groups: [] }];
  const empty = [{ firstInstance: 0, instanceCount: 0, groups: [] }];
  const propChunks = { chunksX: 1, chunksY: 1, buildings: row, trees: empty,
    lamps: empty, barriers: empty, signs: empty };
  const sites = new Float32Array(FACILITY_ORDER.length * SITE_STRIDE);
  for (const kind of ['industry','shipyard'] as const) {
    sites.set([1198, 110, Math.PI/3, .81, .049], siteOffset(0,kind));
  }
  const districts = new CampaignDistricts({ world, propChunks }, sites, () => 3, {
    buildingBuffer: b.buffer, treeBuffer: new ArrayBuffer(0), lampBuffer: new ArrayBuffer(0),
    signBuffer: new ArrayBuffer(0), barrierBuffer: new ArrayBuffer(0),
  });
  const scene = new TownLife(world,b,grounded,districts);
  return { scene, districts };
}

describe('life along the waterfront', () => {
  it('moves stacks with nested buildings and follows the exact rotated outlet on either side of the wrap', () => {
    const { scene, districts } = fixture();
    const [mill] = townMesh('mill',0).flues;
    scene.sample(camera, 1, all, 17, 0, 1);
    const a = scene.records;
    expect(scene.puffs).toBeGreaterThan(0);
    expect(a[0]).toBeCloseTo(-2 - mill.z, 0);
    expect(a[1]).toBeGreaterThanOrEqual(3 + mill.y);
    expect(a[1]).toBeLessThan(3 + mill.y + .62);
    expect(a[2]).toBeCloseTo(110 + mill.x, 0);
    const before = a.slice();
    scene.sample(camera, 1, all, 17, 0, 1, true);
    expect(a[0] - before[0]).toBeCloseTo(mill.y/Math.tan(BLOCK_PITCH), 4);
    expect(a[2]).toBeCloseTo(before[2],4);
    scene.sample(camera, 1, all, 17, 0, 1);
    expect(a).toEqual(before);
    districts.update({ 0: { industry: 2 } }, {});
    const lot = districts.lot(0,'industry')!;
    const [mouth] = facilityMesh(lot,0).flues;
    expect(mouth.y).toBeCloseTo(GRADE + 10.37 + .067);
    const p = lotPoint(lot, mouth.x, mouth.z, mouth.y);
    scene.sample(camera, 1, all, 18, 0, 1);
    expect(a[0]).toBeCloseTo(p.x - world.width,0);
    expect(a[2]).toBeCloseTo(p.z,0);
    expect(a[1]).toBeGreaterThanOrEqual(p.y);
  });

  it('never signals future construction and restores the public mill as soon as the projection clears', () => {
    const { scene, districts } = fixture();
    const draw = () => { scene.sample(camera, 1, all, 12, 0, 1); return scene.puffs; };
    const one = draw();
    const original = scene.records.slice(0,one*LIFE_STRIDE);
    districts.update({ 0: {} }, { 0: [{ buildingId: 'industry', targetTier: 1 }] });
    expect(draw()).toBe(0);
    districts.update({ 0: { industry: 1 } }, {});
    expect(draw()).toBe(0);
    districts.update({ 0: { industry: 3 } }, { 0: [{ buildingId: 'industry', targetTier: 4, progressWork: 9, totalWork: 10 }] });
    expect(draw()).toBe(one);
    districts.update({ 0: { industry: 5 } }, {});
    expect(draw()).toBe(one * 2);
    districts.update({}, {});
    expect(draw()).toBe(one);
    expect(scene.records.slice(0,one*LIFE_STRIDE)).toEqual(original);
  });

  it('keeps drifting after a pan, follows the wind, culls far away and stops on a frozen clock', () => {
    const { scene } = fixture();
    scene.sample(camera, 1, all, 8, 0, 1);
    const a = scene.records.slice();
    scene.sample({ ...camera, revision: 2, position: [20,38,112] }, 1, all, 8, 0, 1);
    expect(scene.records).toEqual(a);
    scene.sample(camera, 1, all, 8, 1, 1);
    expect(scene.records[(scene.puffs-1)*LIFE_STRIDE]).toBeGreaterThan(a[(scene.puffs-1)*LIFE_STRIDE]);
    scene.sample({ ...camera, distance: 1610 }, 1, all, 9, 0, 1);
    expect(scene.puffs).toBe(0);
    scene.sample({ ...camera, revision: 3 }, 1, () => false, 9, 0, 1);
    expect(scene.puffs).toBe(0);
  });

  it('keeps the flock at a finished shipyard, wheels over the sea and roosts after sunset', () => {
    const { scene, districts } = fixture('quay');
    scene.sample(camera, 1, all, 0, 0, 1);
    const count = scene.birds;
    expect(count).toBeGreaterThan(0);
    expect(scene.puffs).toBe(0);
    districts.update({ 0: { shipyard: 4 } }, {});
    scene.sample(camera, 1, all, 0, 0, 1);
    expect(scene.birds).toBe(count);
    const x = scene.records[0];
    scene.sample(camera, 1, all, 2, 0, 1);
    expect(scene.records[0]).not.toBe(x);
    scene.sample(camera, 1, all, 2, 0, 0);
    expect(scene.birds).toBe(0);
  });
});
