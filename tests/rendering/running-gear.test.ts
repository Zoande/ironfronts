import { describe, expect, it } from 'vitest';
import { collection, designFor } from '../../unit-art/collection/catalog';
import axles from '../../unit-art/collection/axles.json';
import { chassis, measureGear } from '../../unit-art/collection/measure';
import { carve } from '../../unit-art/collection/workshop';
import { GroundClearance, contactSize } from '../../src/rendering/ground-clearance';
import { runningGear, Suspension } from '../../src/rendering/running-gear';
import { BridgeDecks } from '../../src/rendering/world-sampling';
import { SUPPORT } from '../../src/shaders/actor-support';

describe('ground model envelopes',()=>{
  it('keeps tyre seats and corner bounds in step with every exported chassis',()=>{
    const roster=collection.filter(chassis);
    expect(roster.map(d=>d.id)).toEqual(Object.keys(axles));
    for (const design of roster) {
      expect(measureGear(carve(design,0)),design.id).toEqual(axles[design.id as keyof typeof axles]);
      const gear=runningGear(design)!;
      expect(gear.wheels[0]).toBeGreaterThan(.9);
      expect(gear.wheels[1]).toBeGreaterThan(1.48);
      for (const i of [0,1]) expect(gear.wheels[i]).toBeLessThan(gear.body[i]);
    }
  },18000);

  it('admits a narrow roadster to an alley and keeps a wider redesign outside',()=>{
    const world={width:64,height:64,wrapX:false};
    const buildings=new Float32Array([27,32,6.6,0,20,0,0,0, 37,32,6.6,0,20,0,0,0]);
    const field=new GroundClearance(world,world,new Uint8Array(64*64*2).fill(255),new Float32Array(),buildings);
    expect(field.clear(32,32,0,1,0,designFor('armored-car'))).toBe(true);
    expect(field.clear(32,32,0,4,0,designFor('armored-car-l5'))).toBe(false);
    const tow=designFor('anti-air-l6');
    expect(contactSize(13,tow,true)[0]).toBeGreaterThan(contactSize(13,tow)[0]);
    expect(contactSize(13,tow,true)[1]).toBeLessThan(contactSize(13,tow)[1]);
  });

  it('samples the grade continuously through an interrupted turn and forgets a lost contact',()=>{
    const suspension=new Suspension(), pose=new Float32Array(12);
    const sample=(t:number)=>suspension.write(pose,0,'car',designFor('armored-car')!,
      t,.4,true,0,.78,[.02,.08,.04],[.08,.12,.02]);
    sample(1);
    expect(pose[0]).toBe(SUPPORT.chassis);
    const mid=(pose[8]+pose[4])*.5;
    sample(1.2);
    expect(pose[4]).toBeCloseTo(mid);
    expect(pose[5]).toBeCloseTo(.1);
    expect(pose[6]).toBeCloseTo(.03);
    suspension.retain(new Set());
    sample(1.3);
    expect(pose[4]).toBeCloseTo(.02);
    expect(pose[6]).toBeCloseTo(.04);
  });

  it('filters road pixels before decoding the lift, even across a map seam',()=>{
    const data=new Uint8Array(6*6*4);
    data[0]=255; data[4]=127; data[20]=127; data[24]=128;
    const decks=new BridgeDecks(6,6);
    decks.include(data,0);
    expect(decks.lift(.5/6,.5/6)).toBeCloseTo(10);
    expect(decks.lift(1/6,.5/6)).toBeCloseTo(63/12.7);
    expect(decks.lift(0,.5/6)).toBeCloseTo(63/12.7);
    expect(decks.lift(.5/6,1/6)).toBeCloseTo(5);
    expect(decks.lift(.97,.97)).toBe(0);
  });
});
