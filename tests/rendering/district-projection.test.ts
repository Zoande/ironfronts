import { describe, expect, it } from 'vitest';
import { FACILITY_ORDER, siteOffset, SITE_STRIDE } from '../../unit-art/scene/plots';
import { CampaignDistricts, lotPoint } from '../../src/rendering/scenery/districts';
import { GroundClearance } from '../../src/rendering/ground-clearance';

function fixture(wrapX = true) {
  const world = { width: 128, height: 128, overlapX: 0, wrapX };
  const group = (firstInstance = 0, instanceCount = 0) => ({ firstInstance, instanceCount, groups: [] });
  const propChunks = {
    chunksX: 2, chunksY: 1, buildings: [group(0, 1), group(1, 1)], trees: [group(0, 1), group(1, 1)],
    lamps: [group(), group()], barriers: [group(), group()], signs: [group(), group()],
  };
  const sites = new Float32Array(SITE_STRIDE * FACILITY_ORDER.length * 3);
  sites.set([2, 34, 0, 1, 1.66], siteOffset(0, 'shipyard'));
  sites.set([62, 33, Math.PI / 2, 1, 1.2], siteOffset(1, 'airbase'));
  sites.set([92, 83, 0, 0.6, 3.2], siteOffset(2, 'industry'));
  const trees = new Float32Array([60, 33, 1, 1, 0, 1, 0, 0, 124, 34, 1, 1, 0, 1, 0, 0]);
  const houses = new Float32Array([3, 32, 3, 5, 4, 0, 0, 0, 118, 34, 13, 6, 8, 0, 0, 0]);
  const scene = new CampaignDistricts({ world, propChunks }, sites, () => 0.94, {
    buildingBuffer: houses.buffer, treeBuffer: trees.buffer, lampBuffer: new ArrayBuffer(0),
    signBuffer: new ArrayBuffer(0), barrierBuffer: new ArrayBuffer(0),
  });
  const clearance = new GroundClearance(world, { width: 128, height: 128 }, new Uint8Array(128 * 128 * 2).fill(255),
    trees, houses, scene.hidden);
  return { scene, clearance };
}

describe('projected campaign districts', () => {
  it('only discloses an occupied plot or the active work order and clears all traces on loss of intel', () => {
    const { scene, clearance } = fixture();
    const publicQueue = [{ buildingId: 'airbase', targetTier: 1, progressWork: 3, totalWork: 7 }];
    expect(scene.update({}, { 1: publicQueue })).toBe(false);
    expect(scene.size).toBe(0);
    expect(scene.update({ 0: { shipyard: 2 }, 1: {}, 2: {} }, { 1: publicQueue, 2: [
      { buildingId: 'barracks' }, { buildingId: 'industry' },
    ] })).toBe(true);
    expect(scene.size).toBe(2);
    expect(scene.lot(2, 'industry')).toBeUndefined();
    expect(scene.lot(1, 'airbase')?.stage).toBe(2);
    expect(Array.from(scene.hidden.buildings)).toEqual([1, 1]);
    expect(Array.from(scene.hidden.trees)).toEqual([1, 1]);
    const packed = scene.pack();
    expect(packed.ranges[0].groups.filter(Boolean)).toHaveLength(2);
    expect(packed.designs.map(d => d.type)).toEqual(['shipyard', 'airbase']);
    clearance.setFacilities(packed.data);
    expect(clearance.clear(62, 53, 0, 0)).toBe(false);
    expect(clearance.clear(76, 33, 0, 0)).toBe(true);
    expect(clearance.clear(118, 34, 0, 0)).toBe(true);
    expect(scene.update({}, {})).toBe(true);
    clearance.setFacilities(scene.pack().data);
    expect(clearance.clear(62, 53, 0, 0)).toBe(true);
    expect(clearance.clear(118, 34, 0, 0)).toBe(false);
    expect(scene.pack().designs).toEqual([]);
    expect(Array.from(scene.hidden.buildings)).toEqual([0, 0]);
    expect(Array.from(scene.hidden.trees)).toEqual([0, 0]);
  });

  it('invalidates cached civilian views on disclosure and restoration, including the seam', () => {
    const { scene } = fixture();
    scene.update({ 0: { shipyard: 1 } }, {});
    const first = Array.from(scene.changed);
    expect(first.every(n => n > 0)).toEqual(true);
    scene.update({ 0: { shipyard: 2 } }, {});
    expect(Array.from(scene.changed)).toEqual(first);
    scene.update({}, {});
    expect(Array.from(scene.changed)).toEqual(first.map(n => n * 2));
    const { scene: bounded } = fixture(false);
    bounded.update({ 0: { shipyard: 1 } }, {});
    expect(Array.from(bounded.changed)).toEqual([1, 0]);
  });

  it('keeps the runway datum through upgrades and avoids GPU updates between visible stages', () => {
    const { scene } = fixture();
    const known = { 1: { airbase: 1 } };
    const update = (done: number) => scene.update(known,
      { 1: [{ buildingId: 'airbase', targetTier: 2, progressHours: done, totalHours: 24 }] });
    expect(update(0)).toBe(true);
    const before = scene.lot(1, 'airbase')!;
    const parked = lotPoint(before, 12, 0, 0.15);
    expect(parked.x).toBeCloseTo(62);
    expect(parked.z).toBeCloseTo(45);
    expect(parked.y).toBeCloseTo(1.09);
    expect(update(2)).toBe(false);
    expect(update(13)).toBe(true);
    expect(update(22)).toBe(true);
    expect(scene.lot(1, 'airbase')!.stage).toBe(3);
    scene.update({ 1: { airbase: 2 } }, {});
    expect(lotPoint(scene.lot(1, 'airbase')!, 12, 0, 0.15)).toEqual(parked);
    expect(scene.occupancyRevision).toBe(1);
    expect(scene.revision).toBe(4);
  });

  it('keeps opposite edges independent in Europe and skips invalid or undisclosed levels', () => {
    const { scene } = fixture(false);
    scene.update({ 0: { shipyard: 3 }, 1: { airbase: 5 }, 2: { industry: -1 }, 3: { fort: 2 } }, {});
    expect(scene.size).toBe(1);
    expect(Array.from(scene.hidden.buildings)).toEqual([1, 0]);
    expect(Array.from(scene.hidden.trees)).toEqual([0, 0]);
  });
});
