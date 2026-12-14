import { expect, it } from 'vitest';
import { designFor } from '../../unit-art/collection/catalog';
import { RiverChannels } from '../../src/rendering/river-channels';
import { NavalModelWater } from '../../src/rendering/naval-model-placement';
import { SeaTrails } from '../../src/rendering/sea-trails';
import { boardingLane, shorePoint, transferActor } from '../../src/rendering/shore-transfer';
import { lashCargo, writeGangway } from '../../src/rendering/shore-convoy';
import { sampleActor, lossFrame } from '../../src/rendering/visible-actor';
import { SUPPORT, POSE_SIZE } from '../../src/shaders/actor-support';

const strip = (z: number) => Array.from({length:60},(_,i)=>[i*2,z,12+i*.02,5.5,6.2,i?0:1]).flat();
const channels = new RiverChannels(Float32Array.from([...strip(36),...strip(94)]),0);

it('keeps separate reaches separate and aligns both directions along the center of the bend',()=>{
  expect(channels.nearest({x:59,z:65})).toBeUndefined();
  const water=new NavalModelWater({width:120,height:120,wrapX:false,overlapX:0},
    {width:120,height:120,format:'rg8unorm',url:''},new Uint8Array(120*120*2).fill(255),channels);
  const position={start:{x:54,z:32},end:{x:62,z:36}};
  const river=water.place(position,position,{x:1,z:0},13)!;
  expect(river.start).toEqual({x:54,z:36});
  expect(river.end).toEqual(position.end);
  expect(river.river!.first).toBeCloseTo(12.54);
  expect(river.river!.last).toBeCloseTo(12.62);
  expect(river.river!.heading).toBeCloseTo(Math.PI*.5);
  expect(water.place(position,position,{x:-1,z:0},13)!.river!.turnTo).toBeCloseTo(-Math.PI*.5);
});

it('ties the ferry to a clear bank and puts the ramp, lead passenger and hinge on one water datum',()=>{
  const shore={height:()=>14,land:(_:number,z:number)=>z>=43,water:()=>false,clear:(_:number,z:number)=>z>=49};
  const site=channels.landing({x:60,z:36},true,shore,[])!;
  expect(site.sheltered).toBe(true);
  expect(site.waterLevel).toBeCloseTo(12.6);
  expect(site.stage.z).toBeGreaterThanOrEqual(49);
  const lane=boardingLane(site,5);
  const actor=transferActor(site,shorePoint(site,-6,0),0,1,false,1,16000,false,.4,5);
  expect(actor.deck).toBeCloseTo(lane.deck);
  expect(actor.wave).toBe(0);
  const pier=new Float32Array(16);
  writeGangway(pier,0,{site,level:5,progress:.45,duration:16000,unloading:false,now:2});
  expect(pier[6]).toBeCloseTo(actor.deck);
  expect(pier[14]).toBe(0);
});

it.each([true,false])('keeps ship, loss, cargo and selection aligned with or without a wake (%s)',moving=>{
  const poses=new Float32Array(2*POSE_SIZE), records=new Float32Array(32);
  records.set([50,36,0,5,1,1,2,0,0,0,0,0,60,36,1]);
  records.copyWithin(16,0,16);
  records[19]=6;
  const river={first:12,last:13,heading:0,turnTo:0};
  new SeaTrails().write(poses,0,'column',designFor('transport-l4')!,
    {x:50,z:36,endX:60,endZ:36,heading:0,turnTo:0,at:0,duration:1},0,moving,!moving,river);
  lashCargo(poses,1,4,river);
  expect(poses[0]).toBe(SUPPORT.river);
  expect(poses[3]>0).toBe(moving);
  const frame={poses,records,at:0,synced:0};
  expect(sampleActor(frame,0,.4,()=>11)?.root).toBeCloseTo(12.4);
  expect(sampleActor(frame,1,.4,()=>11,400,true)?.root).toBeCloseTo(12.4+poses[POSE_SIZE+2]);
  expect(sampleActor(frame,1,.4,()=>11)).toBeUndefined();
  const loss=lossFrame(frame,.4,()=>11,400)!;
  expect(loss.actors.length).toBe(1);
  expect(loss.poses[4]).toBeCloseTo(12.4);
  expect(loss.poses[8]).toBeCloseTo(12.4);
});
