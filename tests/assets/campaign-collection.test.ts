import { describe, expect, it } from 'vitest';
import { collection, designNumber, designFor, levelCounts, isAirframe, type Family } from '../../unit-art/collection/catalog';
import type { Carving } from '../../unit-art/collection/sculpt';
import { groundPitch } from '../../unit-art/collection/attitude';
import { hullSize,hullClearance } from '../../unit-art/collection/tonnage';
import { transportSize, STOW_X } from '../../unit-art/collection/berths';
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

function engineClearance(model: Carving, id:string, pitch:number) {
  const {vertices:v,indices:f,bones,weights}=model;
  const c=Math.cos(pitch),s=Math.sin(pitch);
  const hubs=bones.map((b,node)=>({node,at:b.at,name:b.name,r:0})).filter(h=>h.name.startsWith('Propeller'));
  for(const hub of hubs) {
    const [x,y,z]=hub.at;
    const radial=(j:number)=>Math.hypot(v[j]-x,c*(v[j+1]-y)-s*(v[j+2]-z));
    const depth=(j:number)=>s*(v[j+1]-y)+c*(v[j+2]-z);
    for(let i=0;i<weights.length;i++) if(weights[i]===hub.node)hub.r=Math.max(hub.r,radial(i*7));
    expect(y-hub.r*c,id+' propeller clearance').toBeGreaterThan(.065);
    // Intersect every static triangle with the propeller plane, excluding
    // the centre bearing. This also catches the wing clipping the blades.
    let strikes=0;
    for(let i=0;i<f.length;i+=3) {
      if(weights[f[i]]!==bones[hub.node].parent)continue;
      const a=f[i]*7,b=f[i+1]*7,d=f[i+2]*7;
      const za=depth(a),zb=depth(b),zd=depth(d);
      if(Math.min(za,zb,zd)>.015||Math.max(za,zb,zd)<-.015)continue;
      for(const plane of [-.015,0,.015]){
        const span:[number,number][]=[];
        for(const [u,w] of [[a,b],[b,d],[d,a]]) {
          const t=(plane-depth(u))/(depth(w)-depth(u));
          if(!(t>=0&&t<=1))continue;
          span.push([v[u]-x+t*(v[w]-v[u]),c*(v[u+1]-y+t*(v[w+1]-v[u+1]))-s*(v[u+2]-z+t*(v[w+2]-v[u+2]))]);
        }
        if(span.length<2)continue;
        const [[px,py],[qx,qy]]=span;
        const dx=qx-px,dy=qy-py;
        const t=Math.max(0,Math.min(1,-(px*dx+py*dy)/Math.max(1e-10,dx*dx+dy*dy)));
        const lo=Math.hypot(px+dx*t,py+dy*t);
        const hi=Math.max(Math.hypot(px,py),Math.hypot(qx,qy));
        if(lo<hub.r+.01&&hi>hub.r*.206)strikes++;
      }
    }
    expect(strikes,id+' '+hub.name).toBe(0);
  }
  for(const a of hubs)for(const b of hubs)if(a.node<b.node)
    expect(Math.abs(a.at[0]-b.at[0]),id+' propeller spacing').toBeGreaterThan(a.r+b.r);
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

  it('keeps the loading bay clear of holds, derricks and rigging, including the neutral ship',()=>{
    for (const d of collection.filter(c => c.family==='transport')) {
      const { deck, beam } = transportSize(d.level);
      for (const lod of [0,1,2] as const) {
        const { vertices: v, indices: f, sockets } = carve(d,lod);
        expect(sockets.Boarding).toEqual([beam*.5,deck,0]);
        expect(sockets.Parking).toEqual([STOW_X,deck,0]);
        // Sweep every triangle bound above the coaming, from parking out
        // through the gate. Allow for 3.6 by 7 m models at any detail.
        let overlap=0;
        for(let i=0;i<f.length;i+=3) {
          const a=f[i]*7,b=f[i+1]*7,c=f[i+2]*7;
          if(Math.max(v[a],v[b],v[c])<STOW_X-1.8) continue;
          if(Math.max(v[a+1],v[b+1],v[c+1])<deck+.072) continue;
          if(Math.min(v[a+1],v[b+1],v[c+1])>deck+3.44) continue;
          if(Math.max(v[a+2],v[b+2],v[c+2])<=-3.5 || Math.min(v[a+2],v[b+2],v[c+2])>=3.5) continue;
          overlap++;
        }
        expect(overlap,d.id+' at LOD '+lod).toBe(0);
      }
    }
  });

  for (const family of Object.keys(levelCounts) as Family[]) for(const packed of isAirframe(family)?[false,true]:[false]) {
    it((packed?'packed ':'')+family+' has distinct geometry and compatible distance meshes at every step',()=>{
      const roster = collection.filter(m=>m.family===family && m.packed===packed && m.level>0);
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
        if(isAirframe(family)&&!packed)for(const [i,m] of lods.entries()) {
          engineClearance(m,design.id,groundPitch(family,design.level));
          expect(sizes[i].minY,design.id+' wheel contact').toBeCloseTo(0,5);
        }
        if(packed)for(const m of lods) {
          expect(m.sockets.Cradle).toBeDefined();
          expect(m.sockets.Cockpit).toBeDefined();
          let halfLength=0,halfWidth=0;
          for(let i=0;i<m.vertices.length;i+=7) {
            halfLength=Math.max(halfLength,Math.abs(m.vertices[i+2]));
            halfWidth=Math.max(halfWidth,Math.abs(m.vertices[i]));
          }
          expect(halfLength).toBeLessThan(3.5);
          expect(halfWidth).toBeLessThan(1.8);
        }
        const water=hullSize(design);
        if(water) {
          const margin=hullClearance(design)!;
          for(const [i,m] of lods.entries()){
            const {vertices:v}=m;
            let surface=0;
            for(let j=0;j<v.length;j+=7) if(v[j+1]<.5)
              surface=Math.max(surface,Math.hypot(v[j],v[j+2]));
            expect(surface,design.id).toBeLessThan(margin);
            expect(sizes[i].minY).toBeLessThan(0);
            expect(m.sockets.Bow[2]-m.sockets.Stern[2]).toBeCloseTo(water.length,4);
            expect(m.sockets['Wake.L'][0]).toBeLessThan(0);
            expect(m.sockets['Wake.R'][0]).toBeGreaterThan(0);
          }
        }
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
