import { describe, expect, it } from 'vitest';
import { FLORA } from '../../unit-art/scene/catalog';
import { paintMiniature } from '../../src/rendering/miniature';
import { foliageAtlas, SPRAY, sprayPaint, sprayUv } from '../../src/rendering/scenery/foliage';
import { floraMesh } from '../../src/rendering/scenery/flora';
import { FOLIAGE_SIZE, SPRAY_FLAG } from '../../src/shaders/foliage';
import { M, scenerySwatches } from '../../src/shaders/scenery-materials';

describe('campaign canopy',()=>{
  it('leaves transparent gutters and coverage for every branch pattern',()=>{
    const pixels=foliageAtlas(),edge=FOLIAGE_SIZE/2;
    const counts=[0,0,0,0];
    let border=0;
    for(let i=0;i<pixels.length;i+=4) {
      const col=(i/4)%FOLIAGE_SIZE, row=Math.floor(i/4/FOLIAGE_SIZE);
      if(!pixels[i+3])continue;
      if(Math.min(col%edge,row%edge,edge-1-col%edge,edge-1-row%edge)<4)border++;
      counts[Math.floor(col/edge)+Math.floor(row/edge)*2]++;
    }
    expect(border).toBe(0);
    for(const n of counts)expect(n/(edge*edge)).toBeGreaterThan(.28);
    expect(new Set(counts).size).toBe(4);
  });

  it('keeps paint in six bits while addressing every corner and fold of the atlas',()=>{
    for(const pattern of Object.values(SPRAY)){
      for(const u of [0,1])for(const v of [0,1/3,2/3,1]){
        const tag=sprayPaint(M.frond,pattern,u,v);
        expect(tag&63).toBe(M.frond);
        const point=sprayUv(tag);
        expect(point.u).toBeCloseTo((pattern%2+u)*.5);
        expect(point.v).toBeCloseTo((Math.floor(pattern/2)+v)*.5);
      }
    }
  });

  it.each(FLORA)('%s reserves cutouts for near views and paints a valid flat-map stamp',name=>{
    const mesh=floraMesh(name,0);
    const distant=floraMesh(name,2);
    const sprays=(vertices:Float32Array)=>vertices.filter((paint,i)=>i%7===6 && paint>=SPRAY_FLAG);
    if(name!=='outcrop') expect(sprays(mesh.vertices).length).toBeGreaterThan(0);
    expect(sprays(distant.vertices).length).toBe(0);
    expect(distant.indices.length/3).toBeLessThan(25);
    expect(mesh.indices.length/3).toBeLessThan(900);
    const pixels=paintMiniature({...mesh,palette:Object.values(scenerySwatches),size:[1,1,1]},
      {width:112,height:112,pitch:1.188,span:12.5});
    expect(pixels.some((n,i)=>n===255&&i%4===3)).toBe(true);
    expect(pixels.some((n,i)=>n>24&&i%4!==3)).toBe(true);
  });
});
