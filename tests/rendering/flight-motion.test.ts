import { describe, expect, it, vi } from 'vitest';
import type { ProjectedArmy } from '@ironfronts/protocol';
import { arrangeFlights } from '../../src/app/flight-presentation';
import { ArmyPicker } from '../../src/client/army-picker';
import type { WorldRenderer } from '../../src/renderer';
import { FlightMotion, visibleFlight, writeFlightPose, type FlightPlan } from '../../src/rendering/flight-motion';
import { POSE_SIZE, SUPPORT } from '../../src/shaders/actor-support';
import { GroundClearance } from '../../src/rendering/ground-clearance';
import { RUNWAY } from '../../src/rendering/scenery/airfields';
import { lotPoint, type FacilityLot } from '../../src/rendering/scenery/districts';
import { footprint } from '../../unit-art/scene/plots';

function base(yaw = 0, scale = 1): FacilityLot {
  return { rect: footprint(80, 50, 52*scale, 22*scale, yaw), yaw, scale, elevation: 3, type: 'airbase',
    tier: 3, stage: 0, style: 1, provinceId: 6 };
}

function sample(now: number, overrides?: Partial<FlightPlan>): FlightPlan {
  return { now, clock: now + 1921, width: 900, center: {x:80, z:50, targetX:80,targetZ:50,remainingMs:0},
    holding: false, bearing: Math.PI/2, speed: 8, airborne: true, mission: 'patrol', phase: .63,
    terrain: () => 3, firstStand: 0, stands: 4, lot: base(), ...overrides };
}

describe('projected air operations', () => {
  it.each([[0,1],[1.26,.53],[-2.82,.21]])('uses the elevated apron and painted stand at yaw %s and scale %s',(yaw,scale)=>{
    const motion = new FlightMotion(), lot = base(yaw,scale);
    const plan = sample(0, { airborne: false, lot });
    for (let i=0;i<3;i++) {
      const expected=lotPoint(lot,(i-1)*RUNWAY.spacing,RUNWAY.parkingZ,RUNWAY.y);
      const {start,end}=motion.follow('wing'+i,i,14,plan);
      expect(start).toMatchObject({ ...expected, heading:yaw+Math.PI, flying:0, pitch:0, bank:0 });
      expect(end).toEqual(start);
    }
  });

  it('observes taxi, alignment, acceleration, lift and retraction on one uninterrupted leg',()=>{
    const motion=new FlightMotion();
    let previous=motion.follow('lead',0,14,sample(-.2,{airborne:false}));
    const heights: number[] = [], x: number[] = [];
    for (let frame=0;frame<43;frame++) {
      const now=frame*.2;
      const leg=motion.follow('lead',0,14,sample(now,{center:{x:80+7*now,z:50,targetX:83.5+7*now,targetZ:50,remainingMs:500}}));
      const shown=visibleFlight(previous,now);
      for(const field of ['x','z','y','heading','pitch','bank','size','flying'] as const) {
        expect(leg.start[field]).toBeCloseTo(shown[field],7);
      }
      if (frame===11) {
        expect(leg.start.z).toBeCloseTo(50+RUNWAY.z,0);
        expect(Math.cos(leg.start.heading)).toBeCloseTo(0,0);
        expect(leg.start.x).toBeLessThan(63);
      }
      if(frame===19) expect(leg.start.pitch).toBeGreaterThan(.1);
      if(frame>=12) x.push(leg.start.x);
      heights.push(leg.start.y);
      previous=leg;
    }
    expect(Math.max(...heights.slice(0,12))).toBeCloseTo(3+RUNWAY.y);
    expect(x.slice(1).every((n,i)=>n>x[i])).toBe(true);
    expect(previous.end.flying).toBe(1);
    expect(previous.end.y).toBeGreaterThan(18);
  });

  it.each(['outbound','inbound'])('meters a four-plane %s queue clear of the active runway',direction=>{
    const inbound=direction==='inbound', motion=new FlightMotion();
    let minimum=Infinity;
    for(let i=inbound?-28:-1;i<=82;i++){
      const now=i*.2, airborne=inbound ? now<0 : now>=0;
      const x=80+(airborne?7*now:0);
      const p=sample(now,{airborne,holding:!airborne,mission:airborne?(inbound?'return':'patrol'):undefined,
        eta:inbound?-now:50-now,center:{x,z:50,targetX:x+3.5,targetZ:50,remainingMs:airborne?500:0}});
      const poses=Array.from({length:4},(_,j)=>motion.follow('p'+j,j,14,p).start);
      for (let j=0;j<4;j++) {
        const a=poses[j];
        if (i===82) {
          expect(a.flying).toBeCloseTo(inbound?0:1,6);
          if(inbound) expect(a.z).toBeCloseTo(50+RUNWAY.parkingZ,2);
        }
        for(const b of poses.slice(j+1)){
          if (a.flying>.6 && b.flying>.6) continue;
          minimum=Math.min(minimum,Math.hypot(a.x-b.x,a.z-b.z,2*(a.y-b.y)));
        }
      }
    }
    expect(minimum).toBeGreaterThan(5);
  });

  it('reconstructs the same banked diamond on rejoining patrol and erases lost contacts',()=>{
    const motion=new FlightMotion();
    const p=sample(2,{holding:true});
    const group=Array.from({length:4},(_,i)=>motion.follow('p'+i,i,16,p));
    for (const {start} of group) {
      expect(start.flying).toBe(1);
      expect(start.heading).toBe(group[0].start.heading);
      expect(start.bank).toBeGreaterThan(.6);
    }
    expect(Math.hypot(group[1].start.x-group[2].start.x,group[1].start.z-group[2].start.z)).toBeCloseTo(26);
    motion.retain(new Set());
    const rejoined=motion.follow('p0',0,16,{...p,now:2.1,clock:p.clock+.1});
    expect(rejoined.start).not.toEqual(visibleFlight(group[0],2.1));
    expect(rejoined.start).toEqual(new FlightMotion().follow('p0',0,16,{...p,now:19,clock:p.clock+.1}).start);
  });

  it('carries height, heading and bank through a seam, a diversion and a long inactive tab',()=>{
    const motion=new FlightMotion();
    const a=motion.follow('one',0,14,sample(1,{center:{x:898,z:250,targetX:904,targetZ:250,remainingMs:480}}));
    const b=motion.follow('one',0,14,sample(1.3,{bearing:-.7,mission:'divert',center:{x:2,z:250,targetX:-1,targetZ:246,remainingMs:450}}));
    const seen=visibleFlight(a,1.3);
    expect(Math.abs(b.start.x)).toBeLessThan(3);
    expect(b.start.heading).toBeCloseTo(seen.heading);
    expect(b.start.y).toBeCloseTo(seen.y);
    expect(b.end.bank).toBeLessThan(-.2);
    const buf=new Float32Array(2*POSE_SIZE);
    writeFlightPose(buf,1,b);
    expect(buf[POSE_SIZE]).toBe(SUPPORT.flight);
    expect(buf[POSE_SIZE+4]).toBeCloseTo(seen.y);
    expect(buf[POSE_SIZE+10]).toBeCloseTo(b.end.bank);
    const parked=motion.follow('one',0,14,sample(250,{airborne:false}));
    expect(parked.start.flying).toBe(0);
  });

  it('keeps the glide above the roof at the threshold before turning off the strip',()=>{
    const motion=new FlightMotion(),lot=base();
    const heights:number[]=[];
    const roof=(x:number,_z:number,r:number)=>Math.abs(x-48)<r+4?15:3;
    let lastX=-Infinity;
    for(let i=-25;i<=5;i++){
      const now=i*.2,airborne=now<0, x=80+(airborne?7*now:0);
      const leg=motion.follow('wing',0,14,sample(now,{lot,airborne,
        mission:airborne?'return':undefined,eta:-now,obstruction:roof,
        center:{x,z:50,targetX:x+3.5,targetZ:50,remainingMs:airborne?500:0}}));
      for(let j=0;j<4;j++){
        const pose=visibleFlight(leg,now+j*.05);
        if(now<-2)continue;
        if (now===0 && j===0) expect(pose.y).toBeCloseTo(lot.elevation+RUNWAY.y,4);
        if(pose.x<56) expect(pose.y).toBeGreaterThan(roof(pose.x,pose.z,3.83*pose.size));
        if(now<.5) expect(pose.x).toBeGreaterThanOrEqual(lastX-.001);
        lastX=pose.x;
        heights.push(pose.y);
      }
    }
    expect(heights.at(-1)).toBeCloseTo(lot.elevation+RUNWAY.y,2);
  });

  it('shares the wrapped building and tree masks and omits the active runway platform',()=>{
    const buildings=Float32Array.of(298,35,3,7,5,.24,0,2);
    const trees=Float32Array.of(3,34,1,2,0,1.1,0,0);
    const hidden={trees:new Uint8Array(1),buildings:new Uint8Array(1)};
    const scene=new GroundClearance({width:300,height:180,wrapX:true},{width:1,height:1},new Uint8Array(),trees,buildings,hidden);
    const terrain=()=>2;
    const top=scene.flightFloor(1,35,4,terrain);
    expect(top).toBeGreaterThan(11);
    hidden.buildings[0]=1;
    expect(scene.flightFloor(1,35,4,terrain)).toBeLessThan(top);
    expect(scene.flightFloor(1,35,4,terrain)).toBeGreaterThan(10);
    hidden.trees[0]=1;
    scene.setFacilities(Float32Array.of(299,35,29,6,14,.32,.6,3));
    expect(scene.flightFloor(1,35,4,terrain)).toBeGreaterThan(12);
    expect(scene.flightFloor(1,35,4,terrain,{x:299,z:35})).toBe(2);
  });

  it('reserves different stands without depending on selection and never looks up an unknown contact',()=>{
    const lot=base();
    const facilityLot=vi.fn((_:number,type:string)=>type==='airbase'?lot:undefined);
    const renderer={facilityLot,provinceIdAtWorld:()=>6} as unknown as WorldRenderer;
    const fake=(id:string)=>({id,contact:'visible',air:{homeProvinceId:6},composition:{airMode:'grounded',
      groups:[{typeId:'light-fighter',count:2,health:1}]}} as unknown as ProjectedArmy);
    const a=fake('a'),b=fake('b');
    const slots=arrangeFlights([b,a,{...fake('unknown'),contact:'contact'}],renderer);
    expect(slots.size).toBe(2);
    expect(slots.get('a')?.firstStand).toBe(0);
    expect(slots.get('b')?.firstStand).toBe(2);
    expect(slots.get('b')?.apron.stands).toBe(4);
    expect(facilityLot.mock.calls.filter(([,type])=>type==='airbase')).toHaveLength(2);
    expect(arrangeFlights([a,b],renderer)).toEqual(slots);
  });

  it('keeps the existing runway during an upgrade and falls back to the factory only until the first strip opens',()=>{
    const airfield = base(), factory = {...base(.96), type: 'aircraftFactory' as const};
    const renderer={facilityLot:(_:number,type:string)=>type==='airbase'?airfield:factory,
      provinceIdAtWorld:()=>6} as unknown as WorldRenderer;
    const a={id:'a',contact:'visible',air:{homeProvinceId:6},composition:{airMode:'grounded',
      groups:[{typeId:'light-fighter',count:1,health:1}]}} as unknown as ProjectedArmy;
    const current=()=>arrangeFlights([a],renderer).get('a')?.lot;
    for (const stage of [1,2,3] as const) {
      Object.assign(airfield,{stage,tier:1});
      Object.assign(factory,{stage,tier:1});
      expect(current()).toBeUndefined();
      factory.tier=2;
      expect(current()).toBe(factory);
      airfield.tier=2;
      expect(current()).toBe(airfield);
    }
  });

  it('picks the real airborne model in front of a distant ground point and around the world seam',()=>{
    const picker=new ArmyPicker();
    picker.update([{id:'wing',x:998,z:53,y:17,targetX:1006,targetZ:47,targetY:23,remainingMs:400}],0);
    const ray={origin:[2,44,82],direction:[0,-.6,-.8]};
    expect(picker.pick(2,23,20,1000,.2,ray)).toBe('wing');
    expect(picker.pickAll(NaN,NaN,20,1000,.2,ray)).toEqual(['wing']);
    expect(picker.pick(2,23,20,0,.2,ray)).toBeNull();
    expect(picker.pick(2,23,20,1000,.2,{...ray,direction:[0,.6,.8]})).toBeNull();
  });
});
