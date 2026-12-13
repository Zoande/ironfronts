import { describe, expect, it } from 'vitest';
import { Meadow, MEADOW_LIMIT } from '../../src/rendering/scenery/meadow';
import { foliageAtlas } from '../../src/rendering/scenery/foliage';
import { FOLIAGE_SIZE } from '../../src/shaders/foliage';

const bounds = { width:317, height:223, wrapX:true };
const newPatch = (wrapX=true, clear=(_x:number,_z:number)=>true) =>
  new Meadow({...bounds,wrapX},clear,(x,z)=>Math.sin(x*.04)+Math.cos(z*.02));

describe('near ground cover',()=>{
  it('paints active cutouts in every quadrant with a transparent perimeter',()=>{
    const mask=foliageAtlas(true);
    const coverage=[0,0,0,0];
    let border=0;
    const side=FOLIAGE_SIZE/2;
    for(let i=3;i<mask.length;i+=4){
      if(!mask[i])continue;
      const x=Math.floor(i/4)%FOLIAGE_SIZE, y=Math.floor(i/4/FOLIAGE_SIZE);
      if(Math.min(x%side,y%side,side-1-x%side,side-1-y%side)<4)border++;
      coverage[Number(x>=side)+2*Number(y>=side)]++;
    }
    expect(border).toBe(0);
    for(const n of coverage) {
      expect(n/(side*side)).toBeGreaterThan(.17);
      expect(n/(side*side)).toBeLessThan(.729);
    }
    expect(new Set(coverage).size).toBe(4);
  });

  it('keeps roots and heights continuous across the wrap and off the far edge of Europe',()=>{
    const meadow=newPatch();
    const a=meadow.gather(1,111,'ultra')!.slice();
    const b=meadow.gather(bounds.width+1,111,'ultra')!;
    expect(a.length).toBeGreaterThan(2000);
    expect(b.length).toBe(a.length);
    let matches=0;
    for(let i=0;i<a.length;i+=4){
      if(Math.abs(b[i]-a[i]-bounds.width)<.00004 && b[i+1]===a[i+1] &&
        b[i+2]===a[i+2] && b[i+3]===a[i+3])matches++;
    }
    expect(matches).toBe(a.length/4);
    const edge=newPatch(false).gather(1,0,'high')!;
    expect(edge.length).toBeLessThan(a.length*.44);
    expect(edge.every((v,i)=>i%2===1 || v>=0)).toBe(true);
  });

  it('culls hidden stems and refreshes the same page after turning',()=>{
    const meadow=newPatch();
    const planes=new Float32Array(24);
    planes.set([1,0,0,-94]);
    const east=meadow.gather(94,57,'high',planes,100)!;
    expect(east.length).toBeGreaterThan(0);
    expect(east.every((v,i)=>i%4!==0 || v>91.89)).toBe(true);
    planes.set([-1,0,0,94]);
    const west=meadow.gather(94,57,'high',planes,101)!;
    expect(west.length).toBeGreaterThan(0);
    expect(west.every((v,i)=>i%4!==0 || v<96.11)).toBe(true);
  });

  it('holds a patch steady, bounds transfers and rebuilds on district changes',()=>{
    let checks=0, clear=true;
    const meadow=newPatch(true,()=>{checks++;return clear;});
    const a=meadow.gather(13,57,'high')!.slice();
    expect(a.length).toBeLessThanOrEqual(MEADOW_LIMIT*4);
    const cost=checks;
    expect(meadow.gather(14,58,'high')).toBeUndefined();
    const medium=meadow.gather(14,58,'medium')!;
    expect(medium.length).toBeLessThan(a.length*.53);
    expect(medium.length).toBeGreaterThan(a.length*.42);
    expect(checks).toBe(cost);
    meadow.gather(34,58,'high');
    expect(checks).toBeLessThan(cost*1.22);
    expect(meadow.gather(13,57,'high')!.every((n,i)=>n===a[i])).toBe(true);
    clear=false;
    meadow.invalidate();
    expect(meadow.gather(13,57,'high')!.length).toBe(0);
  });
});
