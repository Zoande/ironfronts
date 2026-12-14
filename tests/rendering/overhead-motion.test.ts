import { ActorTransitions } from '../../src/rendering/land-animation';
import { expect, it } from 'vitest';
import { actorDesign } from '../../src/rendering/army-map-presentation';
import { firstActor, lossFrame, sampleActor } from '../../src/rendering/visible-actor';
import { POSE_SIZE, SUPPORT } from '../../src/shaders/actor-support';
import { StrategyCamera } from '../../src/rendering/camera';
import { MapView } from '../../src/rendering/canvas2d/map-view';

it('keeps stowed cargo on the rotating hull without offering it as a second exchange target',()=>{
  const poses=new Float32Array(POSE_SIZE);
  poses.set([SUPPORT.cargo,1.25,2.1,0]);
  const records=new Float32Array([10,12,0,2,1,1,2,Math.PI,0,0,0,0,14,14,.42,0]);
  const frame={poses,records,at:0,synced:0};
  const terrain=()=>0;
  records[7]=Math.PI*.5;
  const item=sampleActor(frame,0,.21,terrain,210,true)!;
  expect(item.heading).toBeCloseTo(Math.PI*.25);
  expect(item.x).toBeCloseTo(12+1.25/Math.SQRT2);
  expect(item.z).toBeCloseTo(13+1.25/Math.SQRT2);
  expect(item.root).toBeCloseTo(2.45);
  expect(firstActor(frame,.21,terrain,undefined,210)).toBeUndefined();
  expect(lossFrame(frame,.21,terrain,210)).toBeUndefined();
  poses.set([SUPPORT.ramp,0,0,0,2,0,.12,0,3,0,.98,0]);
  expect(sampleActor(frame,0,.21,terrain,210,true)?.root).toBeCloseTo(2.5);
  expect(firstActor(frame,.21,terrain,undefined,210)).toBeUndefined();
});

it('shares renderer preview identities without discovering an undisclosed transport',()=>{
  expect(actorDesign(2,0)?.id).toBe('medium-tank');
  expect(actorDesign(5,0)?.id).toBe('transport-unknown');
  expect(actorDesign(17,0)?.id).toBe('airplane-truck');
  expect(actorDesign(99,0)).toBeUndefined();
});

it('includes a trailing wake when the bow is just outside the seam, only on the wrapped map',()=>{
  const camera=new StrategyCamera();
  camera.configureWorld(1200,800);
  camera.useOrthographicMap();
  camera.resize(1200,600);
  camera.pitch=1.5;
  camera.yaw=0;
  camera.distance=35;
  camera.target[0]=78;
  camera.update(0);
  const world={width:1200,height:800,overlapX:0,wrapX:true};
  const view=new MapView(camera,1200,600,world);
  expect(view.copies).toEqual([0]);
  expect(view.extendedCopies(world,100)).toEqual([-1200,0]);
  expect(view.extendedCopies({...world,wrapX:false},100)).toEqual([0]);
});

it('runs the same short transition in both renderers and resets it after a hidden interval',()=>{
  const state=new ActorTransitions();
  const data=new Float32Array(16);
  data[3]=3;
  data[9]=.529;
  state.apply(data,1,7);
  data[6]=2;
  state.apply(data,1,11);
  expect(data[10]).toBe(11);
  state.apply(data,1,11.5);
  expect(data[10]).toBe(11);
  data[6]=0;
  state.apply(data,1,12);
  expect(data[6]>>8).toBe(1);
  state.apply(data,0,13);
  state.apply(data,1,13.2);
  expect(data[6]>>8).toBe(0);
  expect(data[10]).toBeCloseTo(11.2);
});
