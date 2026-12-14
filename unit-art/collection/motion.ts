import { towMotion } from './haulers';
import { porterScale } from './workers';
import { animateCrew, animatePerson } from './footfall';
import { groundPitch } from './attitude';
import { quat } from 'gl-matrix';
import { isAirframe, type Design } from './catalog';
import { sub, plus, type V, type Carving, TAU } from './sculpt';

export interface Track {
  node: number;
  path: 'translation' | 'rotation' | 'scale';
  times: number[];
  values: number[];
}
export interface Take { name: string; tracks: Track[] }
export const landTakes = ['Idle','Walk','Reverse','Fire','Reload','Deploy','Death','Run'] as const;
export const airTakes = ['Cruise','BankLeft','BankRight','Taxi','Retract'] as const;

/** Local bind-space channels shared by glTF export and campaign review. */
export class Pose {
  tracks: Track[] = [];
  constructor(readonly model: Carving, readonly duration: number) {}
  turn(node: number, sample: (t:number)=>V, steps=12) {
    this.add(node,'rotation',t=>{
      const [rx,ry,rz]=sample(t);
      const q=quat.create();
      quat.rotateY(q,q,ry);
      quat.rotateX(q,q,rx);
      quat.rotateZ(q,q,rz);
      return Array.from(q);
    },steps);
  }
  move(node: number, sample: (t:number)=>V, steps=12) {
    const {at,parent}=this.model.bones[node];
    const rest=parent<0?at:sub(at,this.model.bones[parent].at);
    this.add(node,'translation',t=>plus(rest,sample(t)),steps);
  }
  add(node: number, path: Track['path'], sample: (t:number)=>number[], steps=12) {
    const times=[], values=[];
    for (let i=0;i<=steps;i++) {
      times.push(i*this.duration/steps);
      values.push(...sample(i/steps));
    }
    this.tracks.push({node,path,times,values});
  }
}

function flight(model:Carving,design:Design):Take[] {
  const pitch=groundPitch(design.family,design.level);
  return airTakes.map(name=>{
    const pose=new Pose(model,1);
    const taxi=name==='Taxi';
    const bank=name==='BankRight'?-.54:name==='BankLeft'?.54:0;
    for(const [i,bone] of model.bones.entries()) {
      const part=bone.name;
      if(name==='Retract') {
        if(!part.startsWith('Gear.')) continue;
        const tail=part.endsWith('.Tail');
        const side=part.endsWith('.L')?-1:1;
        const axis=part.startsWith('Gear.Fold')?1:-1;
        const ease=(t:number)=>t*t*(3-2*t);
        pose.turn(i,t=>tail?[ease(t)*1.49,0,0]:[pitch*ease(t),0,side*axis*1.52*ease(t)],24);
        // Tuck the wheel behind the closed fairing in the last third.
        pose.add(i,'scale',t=>Array(3).fill(1-.988*ease(Math.max(0,(t-.67)/.33))),24);
      } else if(part.startsWith('Propeller')) {
        pose.add(i,'rotation',t=>{
          const q=quat.create();
          quat.rotateX(q,q,-pitch);
          quat.rotateZ(q,q,TAU*t*(taxi?2:3));
          quat.rotateX(q,q,pitch);
          return Array.from(q);
        },30);
      } else if(part==='Airframe'&&!taxi) {
        pose.add(i,'rotation',t=>{
          const q=quat.create();
          quat.rotateZ(q,q,bank);
          quat.rotateX(q,q,pitch+.009*Math.sin(TAU*t));
          return Array.from(q);
        },24);
      }
    }
    if(!pose.tracks.length)pose.move(0,()=>[0,0,0],1);
    return {name,tracks:pose.tracks};
  });
}

export function animate(model: Carving, design: Design): Take[] {
  if(isAirframe(design.family) && !design.packed)return flight(model,design);
  return landTakes.map(name=>{
    const moving=name==='Walk' || name==='Reverse' || name==='Run';
    const direction=name==='Reverse' ? -1 : 1;
    const pose=new Pose(model,name==='Idle'?2:1);
    if(design.family==='infantry'||design.family==='militia') {
      animatePerson(pose,name,design.family==='militia');
      return {name,tracks:pose.tracks};
    }
    if(design.family==='artillery'||design.family==='anti-air') {
      animateCrew(pose,name,design.level===6,porterScale);
      if(design.level===6) towMotion(pose,name,moving,design.family==='anti-air');
    }
    const wave=(t:number)=>Math.sin(TAU*t);
    const recoil=(t:number)=>Math.exp(-((t-.186)**2)/.0027);
    model.bones.forEach(({name:part},i)=>{
      if(part==='Root') {
        if(name==='Death') {
          pose.turn(i,t=>[t*t*.085,0,t*t*.19]);
          pose.move(i,t=>[0,-t*t*.224,0]);
        } else if(!model.belt && design.family!=='artillery' && design.family!=='anti-air') {
          const bounce=moving ? .018 : .0021;
          pose.move(i,t=>[0,bounce*(1-Math.cos(TAU*2*t)),0]);
        }
      }
      if(part==='Suspension' && moving) {
        pose.move(i,t=>[0,.014*(1-Math.cos(TAU*2*t)),0]);
        pose.turn(i,t=>[.009*wave(t),0,.005*wave(2*t+.2)]);
      }
      if((part.startsWith('Axle.')||part.startsWith('Tow.Axle.')) && moving) pose.turn(i,t=>[direction*TAU*t,0,0],8);
      if(part.startsWith('Link.') && moving && model.belt) {
        const first=Number(part.slice(5)), belt=model.belt;
        const bind=belt.sample(first);
        const travel=(t:number)=>belt.sample(first+direction*belt.advance*t);
        pose.turn(i,t=>[travel(t).pitch-bind.pitch,0,0],30);
        pose.move(i,t=>sub(travel(t).point,bind.point),30);
      }
      if(part.startsWith('Propeller') && moving)
        pose.turn(i,t=>[0,0,direction*TAU*t*2],12);
      if(part.startsWith('Pennant')) pose.turn(i,t=>[.031*wave(t),.223*wave(t*3),0],18);
      if(part.startsWith('Derrick') && !moving) pose.turn(i,t=>[.017*wave(t),0,0]);
      if(part.startsWith('Gun') && name==='Fire') {
        const tip=model.bones.find(b=>b.name==='Muzzle'+part.slice(3));
        const aft=tip && tip.at[2]<model.bones[i].at[2];
        pose.move(i,t=>[0,0,(aft?.116:-.116)*recoil(t)],24);
      }
      if(part==='Turret' && name==='Idle') pose.turn(i,t=>[0,.045*wave(t),0]);
    });
    if(!pose.tracks.length) pose.move(0,()=>[0,0,0],1);
    return {name,tracks:pose.tracks};
  });
}
