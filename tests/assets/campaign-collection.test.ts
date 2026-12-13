import { describe, expect, it } from 'vitest';
import { collection, designNumber, designFor, levelCounts, isAirframe, type Family } from '../../unit-art/collection/catalog';
import type { Carving } from '../../unit-art/collection/sculpt';
import { carve } from '../../unit-art/collection/workshop';
import { UNIT_TYPES } from '../../src/game/units/unit-catalog';
import { TRANSPORT_MAX_LEVEL } from '../../src/game/naval/transport';
import { paintMiniature } from '../../src/rendering/miniature';

function inspect(c: Carving, id: string) {
  const { vertices: v, indices: f, weights, bones } = c;
  expect(v.length).toBe(weights.length*7);
  expect(f.length%3).toBe(0);
  expect(f.every(i => i<weights.length)).toBe(true);
  expect(weights.every(i => i<bones.length)).toBe(true);
  expect(bones.every((b,i) => b.parent<i && b.at.every(Number.isFinite))).toBe(true);
  expect(new Set(bones.map(b => b.name)).size).toBe(bones.length);
  expect(v.every(Number.isFinite),id).toBe(true);
  let minY=Infinity, maxY=-Infinity, radius=0, err=0, invalid=0;
  for(let i=0; i<v.length; i+=7) {
    radius = Math.max(radius,Math.hypot(v[i],v[i+2]));
    minY = Math.min(minY,v[i+1]);
    maxY = Math.max(maxY,v[i+1]);
    err = Math.max(err,Math.abs(1-Math.hypot(v[i+3],v[i+4],v[i+5])));
    if(!c.palette[v[i+6]]) invalid++;
  }
  expect(invalid,id).toBe(0);
  expect(err,id).toBeLessThan(.0001);
  expect(radius).toBeLessThan(32);
  expect(radius).toBeGreaterThan(.1);
  return { radius, minY, maxY };
}

function outlines(model: Carving, span: number, aim: number) {
  return [0,1.05].map(pitch => paintMiniature(model, {
    width: 180, height: 180, span, aim, pitch, yaw: pitch ? .65 : Math.PI*.5, shadow: 0,
  }).filter((_,i) => i%4===3));
}

function difference(a: Uint8ClampedArray[], b: Uint8ClampedArray[]) {
  let sum = 0, changed = 0;
  for(let i=0;i<a.length;i++) for(let j=0;j<a[i].length;j++) {
    if(a[i][j] || b[i][j]) sum++;
    if(a[i][j] !== b[i][j]) changed++;
  }
  return changed / sum;
}

const families: Family[] = ['armored-car'];

describe('campaign miniatures',()=>{
  it('covers the live catalog, stowed airframes, convoys and neutral states with stable keys',()=>{
    expect(collection.length).toBe(139);
    expect(new Set(collection.map(m=>m.id)).size).toBe(collection.length);
    for(const d of collection) expect(designNumber(d.index)).toBe(d);
    for(const unit of UNIT_TYPES) {
      expect(designFor(unit.id)).toMatchObject({ family: unit.baseId, level: unit.level, packed: false });
      if(isAirframe(unit.baseId)) expect(designFor(unit.id,true)).toMatchObject({ family:unit.baseId, level:unit.level,packed:true });
    }
    expect(levelCounts.transport).toBe(TRANSPORT_MAX_LEVEL);
    expect(designFor('transport-unknown')?.level).toBe(0);
    expect(designFor('airplane-truck')?.level).toBe(0);
    expect(designFor('unknown')).toBeUndefined();
  });

  for (const family of families) {
    it(family+' has distinct geometry and compatible distance meshes at every step',()=>{
      const roster = collection.filter(m=>m.family===family && !m.packed && m.level>0);
      expect(roster).toHaveLength(levelCounts[family]);
      const meshes = roster.map(design=>{
        const lods = ([0,1,2] as const).map(lod=>carve(design,lod));
        let triangles = Infinity;
        for(const m of lods) {
          expect(m.bones,design.id).toEqual(lods[0].bones);
          expect(m.sockets,design.id).toEqual(lods[0].sockets);
          expect(m.indices.length/3,design.id).toBeLessThan(triangles);
          expect(m.indices.length/3,design.id).toBeGreaterThan(100);
          triangles=m.indices.length/3;
        }
        const sizes=lods.map(m=>inspect(m,design.id));
        return {lods,sizes,design};
      });
      // Fixed cameras across the family. Compare only occupied pixels.
      const radius = Math.max(...meshes.map(m=>m.sizes[0].radius));
      const height = Math.max(...meshes.map(m=>m.sizes[0].maxY));
      for (const lod of [0,1,2]) {
        const silhouettes=meshes.map(m=>outlines(m.lods[lod],2.35*Math.max(radius,height*.56),height*.39));
        for(let i=1;i<silhouettes.length;i++) {
          const label=meshes[i].design.id+' at LOD '+lod;
          expect(difference(silhouettes[i-1],silhouettes[i]),label).toBeGreaterThan(.014);
        }
        expect(difference(silhouettes[0],silhouettes.at(-1)!)).toBeGreaterThan(.13);
      }
    });
  }
});
