import { describe, it, expect, vi } from 'vitest';
import { designFor } from '../../unit-art/collection/catalog';
import { createCombatFeedback } from '../../src/app/combat-feedback';
import { actorLoss, airExchange, FALL_SECONDS } from '../../src/rendering/air-effects';
import { CombatEffectPool, EFFECT_KIND as FX, EFFECT_STRIDE } from '../../src/rendering/combat-effects';
import { FlightMotion, writeFlightPose, type FlightLeg } from '../../src/rendering/flight-motion';
import { FlightTrails } from '../../src/rendering/flight-trails';
import { firstActor, lossFrame, type ActorFrame } from '../../src/rendering/visible-actor';
import { POSE_SIZE, SUPPORT } from '../../src/shaders/actor-support';

const leg: FlightLeg = {
  start:{x:995,z:20,y:33,heading:Math.PI*.48,pitch:-.11,bank:.6,flying:1,size:1},
  end:{x:1005,z:20,y:28,heading:Math.PI*.65,pitch:.1,bank:.93,flying:1,size:1},
  at:20, duration:.5,
};
const height = () => 10;
const open = () => false;
const center = {x:0,z:20};
function visible(now=1200): ActorFrame {
  const {start:a,end:b}=leg;
  const poses=new Float32Array(POSE_SIZE);
  writeFlightPose(poses,0,leg);
  return { records:new Float32Array([a.x,a.z,0x345932,16,1,.97,128|64,b.heading,0,.78,0,a.heading,b.x,b.z,.5,20]),
    poses,designs:new Float32Array([designFor('heavy-bomber-l7')!.index]),at:now,synced:20 };
}
function effects(pool:CombatEffectPool,now:number) {
  const {floats,count}=pool.collect(now,center,3000,320,undefined,1000);
  return Array.from({length:count},(_,i)=>Array.from(floats.subarray(i*EFFECT_STRIDE,(i+1)*EFFECT_STRIDE)));
}

describe('air, ground and sea exchange poses',()=>{
  it('uses the rendered height, heading and x/z of a turning aircraft on the same display clock',()=>{
    const actor=firstActor(visible(),20.25,height,-1,1250)!;
    expect(actor.x).toBe(1000);
    expect(actor.z).toBe(20);
    expect(actor.height).toBeCloseTo(21.9);
    expect(actor.heading).toBeCloseTo(Math.PI*.565);
    expect(actor.pitch).toBeCloseTo(-.005);
    expect(actor.bank).toBeCloseTo(.765);
    expect(actor.family).toBe('heavy-bomber');
    expect(firstActor(visible(),20.25,height,-1,4100)).toBeUndefined();
    expect(firstActor(visible(),20.25,height,13,1210)).toBeUndefined();
  });

  it('keeps the previous course through an observed pass even when the new order already points home',()=>{
    const flight=new FlightMotion();
    const p={now:1,clock:1,squadron:'blue',center:{x:985,z:20,targetX:991,targetZ:20,remainingMs:500},
      width:1000,airborne:true,mission:'attack',eta:.75,holding:false,speed:11,bearing:Math.PI/2,phase:0,
      terrain:height,firstStand:0,stands:1};
    const inbound=flight.follow('key',0,16,p);
    flight.onPass('blue',center,1.22,1000);
    const outbound=flight.follow('key',0,16,{...p,now:1.45,bearing:-Math.PI/2,mission:'return',eta:50});
    expect(outbound.end.x).toBeGreaterThan(inbound.end.x);
    expect(outbound.end.pitch).toBeLessThan(0);
    const exit=flight.follow('key',0,16,{...p,now:2.1,mission:'return',eta:49});
    expect(exit.end.pitch).toBeGreaterThan(0);
  });

  it('emits connected wingtip trails only from recent visible segments',()=>{
    const effectsPool=new CombatEffectPool();
    const trails=new FlightTrails();
    trails.follow('key',leg,34,1);
    const at=(now:number)=>trails.update(effectsPool,now,1000,()=>[6,1,1],height,1000*now);
    at(20);at(20.13);
    const smoke=effects(effectsPool,20150);
    expect(smoke.map(row=>row[2])).toEqual([FX.vapor,FX.vapor]);
    expect(Math.abs(smoke[1][8]-smoke[0][8])).toBeGreaterThan(2);
    trails.retain(new Set());
    at(21);at(21.2);
    expect(effects(effectsPool,21200)).toEqual([]);
  });

  it('preserves the sampled loss pose while excluding attached cargo, sealed passengers and stale snapshots',()=>{
    const frame=visible();
    frame.records=Float32Array.from([...frame.records,...frame.records,...frame.records]);
    frame.poses=Float32Array.from([...frame.poses!,...frame.poses!,...frame.poses!]);
    frame.poses[POSE_SIZE]=SUPPORT.cargo;
    frame.poses[POSE_SIZE*2]=SUPPORT.ramp;
    frame.poses[POSE_SIZE*2+6]=frame.poses[POSE_SIZE*2+10]=1;
    const loss=lossFrame(frame,20.25,height,1280)!;
    expect(loss.records).toHaveLength(16);
    expect(loss.records[0]).toBe(1000);
    expect(loss.poses[4]).toBeCloseTo(30.5);
    expect(loss.records[6]).toBe(144);
    expect(lossFrame(frame,20.25,height,3500)).toBeUndefined();
    const pool=new CombatEffectPool();
    actorLoss(pool,loss.actors[0],1000,()=>true,height);
    expect(effects(pool,2000).filter(row=>row[2]===FX.smoke).length).toBeGreaterThan(1);
    expect(effects(pool,1001+FALL_SECONDS*1000).some(row=>row[2]===FX.splash)).toBe(true);
    expect(effects(pool,12000)).toEqual([]);
  });

  it('crosses the short map seam and keeps water spray distinct from land smoke',()=>{
    for(const water of [true,false]){
      const pool=new CombatEffectPool();
      const elapsed=airExchange(pool,{now:0,from:{x:995,z:20,height:16},target:{x:4,z:20,height:.4},
        amount:1,sequence:0,type:'drop',width:1000,water:()=>water});
      const release=effects(pool,elapsed*.4);
      expect(release).toHaveLength(1);
      expect(release[0][2]).toBe(FX.falling);
      expect(release[0][9]).toBe(9);
      const pulse=effects(pool,elapsed+220);
      expect(pulse.some(r=>r[2]===FX.ripple)).toBe(water);
      expect(pulse.some(r=>r[2]===FX.ash)).toBe(!water);
      expect(pulse.some(r=>r[2]===FX.explosion)).toBe(!water);
    }
  });

  it('drops pending follow-up releases if the source leaves contact and never replays a stale event',()=>{
    const pool=new CombatEffectPool();
    const wing={contact:'visible'};
    const session={state:{armies:{wing},provinceOwners:{}},playerCountryId:1,pendingShortages:[],
      pendingBuildings:[],pendingCaptures:[],pendingCompletions:[],pendingCombat:[
        {kind:'bombardment',weapon:'air',attacker:1,defender:2,armyId:'wing',x:4,z:20},
      ]};
    const renderer={unitAnimationTime:20,manifest:{world:{width:1000,wrapX:true}},sampleHeight:height,provinceIdAtWorld:()=>12};
    const frame=visible(Date.now());
    const feedback=createCombatFeedback(session as never,renderer as never,{} as never,{} as never,vi.fn(),pool,{
      lastArmyLandModels:new Map([['wing',frame]]),landBombardmentTargets:new Map(),hasVisibleShooter:()=>true,cameraDistance:()=>200,
    });
    feedback.drainSessionEvents();
    feedback.releaseAir();
    wing.contact='contact';
    renderer.unitAnimationTime+=.18;
    feedback.releaseAir();
    wing.contact='visible';
    renderer.unitAnimationTime+=1.3;
    feedback.releaseAir();
    const falls=effects(pool,Date.now()+10).filter(r=>r[2]===FX.falling);
    expect(falls).toHaveLength(1);
    expect(falls[0][0]).toBeCloseTo(995-.36*Math.cos(leg.start.heading),3);
  });
});
