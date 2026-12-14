import { effectOrigin, wingtip } from '../../src/rendering/effect-anchors';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { collection, isAirframe } from '../../unit-art/collection/catalog';
import { overheadFrame, overheadLayout, overheadType } from '../../unit-art/collection/overhead';
import sheets from '../../unit-art/collection/overhead-spans.json';

it('packs each overhead design into one alpha sheet at its own metre scale', () => {
  const keys=collection.map(d=>d.id);
  const dir='public/models/overhead';
  expect(Object.keys(sheets)).toEqual(keys);
  expect(readdirSync(dir).sort()).toEqual(keys.map(id=>id+'.webp').sort());
  const hashes=new Set<string>();
  for (const design of collection) {
    const {id}=design;
    const {tile,columns,frames}=overheadLayout(overheadType(design));
    const file=readFileSync(dir+'/'+id+'.webp');
    expect(file.toString('ascii',8,16),id).toBe('WEBPVP8X');
    expect(file[20]&16,id).toBe(16);
    expect(file.readUIntLE(24,3)+1,id).toBe(columns*tile);
    expect(file.readUIntLE(27,3)+1,id).toBe(Math.ceil(frames.length/columns)*tile);
    const [span,stride,...size]=sheets[id as keyof typeof sheets];
    expect(span,id).toBeGreaterThan(0);
    expect(size,id).toHaveLength(3);
    for(const extent of size)expect(extent,id).toBeGreaterThan(0);
    expect(stride,id).toBeGreaterThan(0);
    hashes.add(createHash('sha256').update(file).digest('hex'));
  }
  expect(hashes.size).toBe(keys.length);
});

it('matches strides through a stop, retreat, and tow transfer without sliding the parked tractor aboard', () => {
  const foot=(d:number,flags=2)=>overheadFrame('foot',flags,25,.25,d,1,false,0);
  expect(foot(.5)).toBe(10);
  expect(foot(130.5)).toBe(10);
  expect(foot(.5,6)).toBe(18);
  expect(foot(.5,0)).toBeLessThan(4);
  const tow=(age:number,flags:number,aboard=false)=>overheadFrame('tow',flags,0,0,0,age,aboard,0);
  expect(tow(0,2)).toBe(0);
  expect(tow(.77,2)).toBe(4);
  expect(tow(2,2)).toBe(7);
  expect(tow(0,256)).toBe(7);
  expect(tow(2,256)).toBe(0);
  expect(tow(2,256,true)).toBe(7);
  expect(overheadFrame('air',0,1.2,0,0,1,false,0)).toBe(0);
  expect(overheadFrame('air',0,1.2,0,0,1,false,.8)).toBeGreaterThan(0);
});

it('retains the rig attachment points even when a mesh is offline',()=>{
  for(const d of collection){
    const tip=wingtip(d.index);
    const origin=effectOrigin(0,0,d.index);
    if(isAirframe(d.family) && !d.packed) {
      expect(tip?.length,d.id).toBe(3);
      expect(tip?.[0],d.id).toBeGreaterThan(1);
      expect(origin,d.id).toBeUndefined();
    } else {
      expect(tip,d.id).toBeUndefined();
      if(d.packed || d.family==='transport')expect(origin,d.id).toBeUndefined();
      else {
        expect(origin?.point.every(Number.isFinite),d.id).toBe(true);
        for(let i=1;i<origin!.mountCount;i++)
          expect(effectOrigin(0,i,d.index)?.point.every(Number.isFinite),d.id).toBe(true);
        expect(effectOrigin(0,origin!.mountCount,d.index),d.id).toBeUndefined();
      }
    }
  }
});
