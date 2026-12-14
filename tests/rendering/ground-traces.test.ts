import { describe, expect, it } from 'vitest';
import { designFor } from '../../unit-art/collection/catalog';
import { type CollectResult, EFFECT_KIND as FX, EFFECT_STRIDE } from '../../src/rendering/combat-effects';
import { BELT, GroundTraces, MAX_TRACES, PRINT, TYRE } from '../../src/rendering/ground-traces';
import { runningGear } from '../../src/rendering/running-gear';

function fixture(type='armored-car-l3', wet=0, width=0) {
  const traces = new GroundTraces();
  const design = designFor(type)!;
  const empty = {floats:new Float32Array(),count:0};
  const move = (at:number, x:number, travelled:number, visible=true,moving=true,units=1) => {
    traces.begin();
    if (visible) for (let i=0; i<units; i++) traces.follow('actor'+i,design,
      {x,z:12+i*4,at,heading:Math.PI*.5,travelled},moving,false,.12,width,wet);
    traces.end(at);
  };
  const read = (now:number,zoom=32,enabled=true,events:CollectResult=empty) => {
    const {floats,count}=traces.collect(events,now,zoom,enabled);
    return Array.from({length:count},(_,i)=>floats.slice(i*EFFECT_STRIDE,(i+1)*EFFECT_STRIDE));
  };
  return {design,traces,move,read};
}

describe('ground contact history',()=>{
  it('carries each rear wheel across the seam on its own course',()=>{
    const {move,read,design}=fixture('armored-car-l3',1,72);
    move(1,71.5,0);
    move(1.2,.7,1.2);
    const marks=read(1.2);
    expect(marks.map(m=>m[2])).toEqual([TYRE,TYRE]);
    const [w,rear]=runningGear(design)!.wheels;
    expect(marks[0][0]).toBeCloseTo(71.5-.93*rear);
    expect(marks[0][1]-marks[1][1]).toBeCloseTo((w-marks[0][5])*2);
    for(const mark of marks) {
      expect(mark[8]).toBeCloseTo(1.2);
      expect(mark[9]).toBeCloseTo(0);
    }
    move(1.4,1.82,2.32);
    expect(read(1.45)).toHaveLength(4);
    move(1.5,1.82,2.32,false);
    expect(read(1.5)).toEqual([]);
  });

  it('alternates heel strikes on the exported stride and never connects a teleport or a rejoin',()=>{
    const {move,read,traces}=fixture('infantry-l4');
    move(0,0,0);
    move(.2,2.5,2.5);
    const steps=read(.2);
    expect(steps.every(s=>s[2]===PRINT)).toBe(true);
    expect(steps).toHaveLength(3);
    expect(steps[0][1]).toBeCloseTo(steps[2][1]);
    expect(steps[1][1]).not.toBeCloseTo(steps[0][1]);
    expect(steps[0][0]-steps[2][0]).toBeCloseTo(1.269*1.3);
    move(.4,59,48);
    expect(read(.4)).toHaveLength(3);
    move(3,60,49);
    expect(read(3)).toEqual([]);
    move(3.2,62,51);
    expect(read(3.2).length).toBeGreaterThan(0);
    traces.clear();
    expect(read(3.2)).toEqual([]);
  });

  it('holds a wet tread past the dry print, and throws dust only on dry ground',()=>{
    for (const wet of [0,1]) {
      const {move,read}=fixture('medium-tank-l4',wet);
      move(0,0,0);
      move(.3,4,4);
      const initial=read(.3);
      expect(initial.filter(m=>m[2]===BELT)).toHaveLength(6);
      expect(initial.some(m=>m[2]===FX.dust)).toBe(!wet);
      expect(read(.4,420)).toEqual([]);
      expect(read(.4,68,false)).toEqual([]);
      for (let i=1;i<=16;i++) move(.3+i*.25,4,4,true,false);
      expect(read(4.3)).toHaveLength(wet?6:0);
    }
  });

  it('shares a bounded budget, leaving all combat slots available',()=>{
    const {move,read}=fixture('medium-tank-l4');
    for(let i=0;i<8;i++)move(i*.2,i*4,i*4,true,true,64);
    const floats=new Float32Array(320*EFFECT_STRIDE);
    for(let i=0;i<320;i++)floats[i*EFFECT_STRIDE+2]=FX.falling;
    const marks=read(1.45,51,true,{floats,count:320});
    expect(marks).toHaveLength(MAX_TRACES+320);
    expect(marks.slice(-320).every(t=>t[2]===FX.falling)).toBe(true);
    expect(marks.every(t=>t.every(Number.isFinite))).toBe(true);
  });
});
