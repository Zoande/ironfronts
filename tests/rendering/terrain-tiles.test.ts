import { expect, it } from 'vitest';
import { TerrainTiles } from '../../src/rendering/terrain-tiles';
import type { WorldManifest } from '../../src/rendering/types';
import { boxIntersectsFrustum, castsIntoView } from '../../src/rendering/visibility';
import { subdivisions, tileCode, TILE_MASK } from '../../src/shaders/tile-grid';

const manifest = { terrain: { chunksX: 2, chunksY: 1, gridResolution: 49 },
  world: { width: 800, height: 400, wrapX: true }, fields: { height: { width: 128, height: 64 } } } as WorldManifest;
const levels = [65, 33, 17, 9, 129];

it('covers every original terrain and water grid point exactly, at all levels and on all copies', () => {
  for (const [lod,resolution] of levels.entries()) {
    const n=subdivisions(lod,49);
    for(const size of [resolution,[49,33,17,9,49][lod]]) {
      const steps=(size-1)/n;
      const seen=new Set<number>();
      expect(steps%1).toBe(0);
      for(let cell=0;cell<n*n;cell++){
        const key=tileCode(1535,n,cell);
        expect(key&TILE_MASK).toBe(1535);
        const index=(key>>>16)&63, count=Math.max(1,key>>>22);
        expect(count).toBe(n);
        for(let v=0;v<=steps;v++)for(let u=0;u<=steps;u++){
          const x=(u/steps+index%count)/count;
          const y=(v/steps+Math.floor(index/count))/count;
          seen.add(Math.round(x*(size-1))+Math.round(y*(size-1))*size);
        }
      }
      expect(seen.size).toBe(size*size);
    }
  }
  expect(subdivisions(4,51)).toBe(1);
});

it('culls subtiles outside the view and preserves a peak from an adjacent texel', () => {
  const values=new Float32Array(128*64);
  values[8]=47;
  const grid=new TerrainTiles(manifest,values);
  const scene={instances:Uint32Array.of(0,2,4),draws:[{firstInstance:0,instanceCount:3,lod:4}]};
  const bounds = new Float32Array(24);
  // Isolate x in [18,34] and height > 40. The peak is in the neighboring cell.
  bounds.set([1,0,0,-18,-1,0,0,34,0,1,0,-40]);
  const cast=grid.visible(scene,bounds,grid.capacity);
  expect(cast.instances).toEqual(Uint32Array.of(tileCode(2,8,0)));
  expect(cast.chunks[4]).toBe(1);
  expect(cast.draws).toEqual([{firstInstance:grid.capacity,instanceCount:1,lod:4}]);
  bounds.fill(0);
  expect(grid.visible(scene,bounds,0).instances.length).toBe(3*64);
});

it('retains a boundary touching any frustum plane, including oblique corners', () => {
  const planes=new Float32Array(24);
  planes.set([-.6,.8,0,-7]);
  expect(boxIntersectsFrustum(planes,0,0,0,5,5,1)).toBe(true);
  expect(boxIntersectsFrustum(planes,0,0,0,5,4.9,1)).toBe(false);
});

it('clips offscreen trees only when their entire shadow misses the view',()=>{
  const walls=new Float32Array(24);
  walls.set([-1,0,0,10, 0,0,1,6, 0,0,-1,6]);
  expect(castsIntoView(walls,[.7,.7,0],16,5,0,1,5)).toBe(true);
  expect(castsIntoView(walls,[-.7,.7,0],16,5,0,1,5)).toBe(false);
  expect(castsIntoView(walls,[.7,.7,0],37,5,0,1,5)).toBe(false);
  expect(castsIntoView(walls,[.7,.7,0],16,5,10,1,5)).toBe(false);
  expect(castsIntoView(walls,[0,1,0],9,5,0,1,5)).toBe(true);
});
