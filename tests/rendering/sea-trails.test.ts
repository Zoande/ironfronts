import { describe, expect, it } from 'vitest';
import { designFor } from '../../unit-art/collection/catalog';
import { hullSize } from '../../unit-art/collection/tonnage';
import { SeaTrails } from '../../src/rendering/sea-trails';
import { POSE_SIZE, SUPPORT } from '../../src/shaders/actor-support';

const width=13562;
function trail() {
  const tracks=new SeaTrails();
  const buffer=new Float32Array(2*POSE_SIZE);
  function frame(at:number,x:number,z:number,heading:number,speed=6,id='destroyer',moored=false){
    buffer.fill(0);
    tracks.write(buffer,1,'fleet',designFor(id)!,{x,z,endX:x+Math.sin(heading)*speed*.4,
      endZ:z-Math.cos(heading)*speed*.4,at,duration:.4,heading,turnTo:heading},
      width,speed>0,moored);
    return buffer.slice(POSE_SIZE);
  }
  return {frame,tracks};
}

describe('visible wake history',()=>{
  it('uses the exact waterline at each refit and starts straight without history',()=>{
    for(const id of ['battleship','battleship-l6','cruiser-l3','transport-l2','submarine-l7']){
      const {frame}=trail();
      const p=frame(187,35,510,.7,6,id);
      const hull=hullSize(designFor(id)!)!;
      expect(p[0]).toBe(SUPPORT.vessel);
      expect(p[1]).toBeCloseTo(hull.beam*.5);
      expect(p[2]).toBeCloseTo(hull.length*.5);
      expect(p[3]).toBeCloseTo(1);
      expect(p[4]).toBeCloseTo(0);
      expect(p[5]).toBeCloseTo(3.16);
      expect(p[6]).toBeCloseTo(0);
      expect(p[7]).toBeCloseTo(4.26);
      expect([...p].every(Number.isFinite)).toBe(true);
    }
  });

  it('carries the old wake around a curved path and across the antimeridian',()=>{
    const a=trail(), b=trail();
    let turn=0;
    for(let i=0;i<38;i++){
      const angle=i*.042;
      const x=41*Math.sin(angle)-9, z=28+41*Math.cos(angle);
      const p=a.frame(i*.4,(x+width)%width,z,Math.PI*.5-angle);
      const q=b.frame(i*.4,x+33,z,Math.PI*.5-angle);
      expect([...p].every((v,k)=>Math.abs(q[k]-v)<.00001)).toBe(true);
      turn=Math.max(turn,Math.abs(p[6]));
    }
    expect(turn).toBeGreaterThan(.61);
  });

  it('does not spin the wake when a short turn passes the angle seam',()=>{
    const a=trail(), b=trail();
    a.frame(0,40,40,Math.PI-.17);
    b.frame(0,40,40,-Math.PI-.17);
    const p=a.frame(.4,40,41,-Math.PI+.17);
    const q=b.frame(.4,40,41,-Math.PI+.17);
    expect([...p]).toEqual([...q]);
  });

  it('drops the history on lost contact, a gap, a relocated stack or a changed design',()=>{
    for(const event of ['hidden','gap','jump','refit']){
      const {frame,tracks}=trail();
      frame(0,20,20,0);
      const turn=frame(.4,22,18,.54);
      expect(Math.abs(turn[6])).toBeGreaterThan(.5);
      if(event==='hidden')tracks.retain(new Set());
      const shown=frame(event==='gap'?4:.8,event==='jump'?184:24,16,.91,6,
        event==='refit'?'destroyer-l2':'destroyer');
      expect(shown[6]).toBeCloseTo(0);
    }
  });

  it('damps in the berth, dissipates on a stop and leaves no idle ghost',()=>{
    const {frame}=trail();
    const moving=frame(0,1,55,0);
    const docking=frame(.42,1,52,0,2,'destroyer',true);
    expect(docking[3]).toBeLessThan(moving[3]);
    const easing=frame(.84,1,51,0,0,'destroyer',true);
    expect(easing[3]).toBeLessThan(docking[3]);
    expect(easing[3]).toBeGreaterThan(0);
    for(let i=3;i<15;i++)frame(i*.42,1,51,0,0,'destroyer',true);
    expect(frame(6.3,1,51,0,0).every(v=>v===0)).toBe(true);
  });
});
