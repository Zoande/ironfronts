import {expect,it} from 'vitest';
import { STOW_X, transportSize } from '../../unit-art/collection/berths';
import { boardingLane, crossingClock, findTransferSite,shorePoint,transferActor,transferProgress} from '../../src/rendering/shore-transfer';

const surfaces={land:(_:number,z:number)=>z>=0,clear:(_:number,z:number)=>z>=6,
  water:(_:number,z:number)=>z< -13,height:()=>1};
it('selects separate dry staging areas and hull-safe berths for simultaneous transfers',()=>{
  const a=findTransferSite({x:50,z:10},true,surfaces,[],500)!;
  const b=findTransferSite({x:50,z:10},true,surfaces,[a.berth],500)!;
  expect(a.stage.z).toBeGreaterThan(5);expect(a.berth.z).toBeLessThan(-13);
  expect(Math.hypot(a.berth.x-b.berth.x,a.berth.z-b.berth.z)).toBeGreaterThanOrEqual(32);
  expect(findTransferSite({x:0,z:0},false,{...surfaces,water:()=>false},[],500)).toBeNull();
});
it('rejoins the same instant, lands facing shore and keeps the lead actor on deck throughout the handoff',()=>{
  const site=findTransferSite({x:50,z:8},false,surfaces,[],500)!;
  const snapshot={durationMs:12000,remainingMs:4800,sampledAtEpochMs:1000};
  const progress=transferProgress(snapshot,1600);
  expect(progress).toBeCloseTo(.65);
  const queue=shorePoint(site,-6,1);
  const actor=(p:number,unload:boolean)=>transferActor(site,queue,0,1,false,p,12000,unload,.3);
  const loading=actor(progress,false),landing=actor(1-progress,true);
  expect(loading).toEqual(actor(transferProgress({...snapshot,sampledAtEpochMs:1600,remainingMs:4200},1600),false));
  expect(landing.z).not.toBeCloseTo(loading.z);
  expect(actor(1,false)).toEqual(actor(0,true));
  expect(actor(1,false).visible).toBe(true);
  expect(actor(1,true).visible).toBe(true);
  expect(Math.cos(actor(1,true).heading-site.heading)).toBeLessThan(-.9);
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
  expect(frames.some(p=>p.crate && p.deck>0 && p.visible)).toBe(true);
  expect(frames.at(-1)?.crate).toBe(false);
  expect(frames.at(-1)?.visible).toBe(false);
  expect(frames.some(p=>p.visible && p.drop>0 && p.drop<1)).toBe(true);
});

it.each([0,1,2,3,4,5])('matches the landing gate, parking offset and load deck of refit %i', level=>{
  const site=findTransferSite({x:50,z:8},false,surfaces,[],500)!;
  const lane=boardingLane(site,level), hull=transportSize(level);
  const docked=transferActor(site,shorePoint(site,-10,2),1,2,false,1,6000,false,.1,level);
  expect(lane.ramp).toBeCloseTo(site.length-hull.beam*.5);
  expect(docked.wave).toBe(1);
  expect(docked.pitch).toBe(0);
  expect(docked.deck).toBeCloseTo(.35+hull.deck+.058);
  expect(Math.hypot(docked.x-site.berth.x,docked.z-site.berth.z)).toBeCloseTo(STOW_X);
  expect(docked.heading).toBeCloseTo(site.heading+Math.PI/2);
});

it.each([700,6000,18_000,1_800_000])('keeps actors off the moving leaf at a dwell of %i ms',duration=>{
  const site=findTransferSite({x:50,z:8},false,surfaces,[],500)!;
  for (const unload of [false,true]) {
    const clock=crossingClock(.5,duration,unload);
    expect(clock.open).toBe(1);
    expect(crossingClock(0,duration,unload).open).toBe(0);
    expect(crossingClock(1,duration,unload).open).toBe(0);
    const queue=shorePoint(site,-6,1);
    for(let i=0;i<4;i++){
      const actor=(t:number)=>transferActor(site,queue,i,4,i===1,t,duration,unload,.3,2);
      expect(actor(0).visible).toBe(!unload || i===3);
      expect(actor(1).visible).toBe(unload || i===3);
      for(let j=0;j<=200;j++){
        const p=actor(j/200);
        if(p.wave>0 && p.wave<1) expect(crossingClock(j/200,duration,unload).open).toBeCloseTo(1);
      }
    }
  }
});

it('uses a broadside when a transport cannot turn and looks past blocked slipways', () => {
  const island={...surfaces,water:()=>false,mooring:(_:number,z:number)=>z<-6 && z>-14,
    clear:(x:number,z:number)=>x>84 && z>6 && z<14};
  const fixed=findTransferSite({x:4,z:0},true,island,[],0)!;
  expect(fixed.sheltered).toBe(true);
  expect(island.clear(fixed.stage.x,fixed.stage.z)).toBe(true);
  expect(island.mooring(fixed.berth.x,fixed.berth.z)).toBe(true);
  expect(shorePoint(fixed,fixed.length,0).x).toBeCloseTo(fixed.berth.x);
});
