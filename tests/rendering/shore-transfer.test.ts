import {expect,it} from 'vitest';
import {findTransferSite,shorePoint,transferActor,transferProgress} from '../../src/rendering/shore-transfer';

const surfaces={land:(_:number,z:number)=>z>=0,clear:(_:number,z:number)=>z>=6,
  water:(_:number,z:number)=>z< -13,height:()=>1};
it('selects separate dry staging areas and hull-safe berths for simultaneous transfers',()=>{
  const a=findTransferSite({x:50,z:10},true,surfaces,[],500)!;
  const b=findTransferSite({x:50,z:10},true,surfaces,[a.berth],500)!;
  expect(a.stage.z).toBeGreaterThan(5);expect(a.berth.z).toBeLessThan(-13);
  expect(Math.hypot(a.berth.x-b.berth.x,a.berth.z-b.berth.z)).toBeGreaterThanOrEqual(32);
  expect(findTransferSite({x:0,z:0},false,{...surfaces,water:()=>false},[],500)).toBeNull();
});
it('reconstructs the same actor on the same ramp on rejoin and reverses the handoff on landing',()=>{
  const site=findTransferSite({x:50,z:8},false,surfaces,[],500)!;
  const snapshot={durationMs:12000,remainingMs:4800,sampledAtEpochMs:1000};
  const progress=transferProgress(snapshot,1600);
  expect(progress).toBeCloseTo(.65);
  const queue=shorePoint(site,-6,1);
  const actor=(p:number,unload:boolean)=>transferActor(site,queue,0,1,false,p,12000,unload,.3);
  const loading=actor(progress,false),landing=actor(1-progress,true);
  expect(landing.x).toBeCloseTo(loading.x);expect(landing.z).toBeCloseTo(loading.z);
  expect(actor(1,false).opacity).toBe(0);expect(actor(1,true).opacity).toBe(1);
  expect(actor(1,true).z).toBeCloseTo(queue.z);
});

it('samples a sailing hull and its turn at the moment it hands off to the berth',async()=>{
  const {displayedVessel}=await import('../../src/rendering/shore-transfer');
  const leg={x:499,z:10,endX:3,endZ:16,at:1,duration:.4,heading:Math.PI-.1,turnTo:-Math.PI+.1};
  const middle=displayedVessel(leg,1.2,500);
  expect(middle.x).toBeCloseTo(501);expect(middle.z).toBeCloseTo(13);
  expect(Math.abs(middle.heading-Math.PI)).toBeLessThan(.02);
});

it('carries a crate up the ramp and hands it off before the soldier clears the deck',()=>{
  const site=findTransferSite({x:50,z:8},true,surfaces,[],500)!;
  const queue=shorePoint(site,-6,1);
  const frames=Array.from({length:101},(_,i)=>transferActor(site,queue,0,3,true,i/100,6000,false,.3));
  expect(frames.some(p=>p.crate && p.deck>0 && p.opacity>.7)).toBe(true);
  expect(frames.at(-1)?.crate).toBe(false);
  expect(frames.at(-1)?.opacity).toBe(0);
});
