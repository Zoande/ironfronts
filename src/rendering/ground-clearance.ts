import { wrappedDeltaX } from '../game/geometry';
import type { GroundPoint } from './engagement-motion';

// Half-width and half-length in campaign units, around the tire, boot or track contacts.
const CONTACTS: Readonly<Record<number, readonly [number,number]>> = {
  0:[.65,.55], 7:[.65,.55], 1:[2.9,5], 2:[3.4,5.1], 3:[2.7,4.3],
  4:[2.6,4.7], 6:[4.1,6], 8:[2.6,4], 13:[2.8,4.1], 17:[2.15,4.9],
};
export const contactSize=(kind:number)=>CONTACTS[kind] ?? CONTACTS[0];

interface Obstacle extends GroundPoint { radius:number }
const BUCKET=32;
export class GroundClearance {
  private obstacles=new Map<number,Obstacle[]>();
  private columns:number;
  constructor(private world:{width:number;height:number;wrapX:boolean},
    private field:{width:number;height:number},private coast:Uint8Array,
    trees:Float32Array,buildings:Float32Array){
    this.columns=Math.ceil(world.width/BUCKET);
    this.addObstacles(trees,true);
    this.addObstacles(buildings,false);
  }

  addObstacles(records:Float32Array,isTree:boolean):void {
      for(let i=0;i<records.length;i+=8){
        const x=records[i],z=records[i+1];
        // Exclude the trunk, leaving the space underneath the crown available.
        const radius=isTree ? records[i+2]*.075 : Math.hypot(records[i+2],records[i+4])*(records[i+7]===4?.74:.42)*.48;
        const entry={x,z,radius};
        for(let iz=Math.floor((z-radius)/BUCKET);iz<=Math.floor((z+radius)/BUCKET);iz++){
          for(let ix=Math.floor((x-radius)/BUCKET);ix<=Math.floor((x+radius)/BUCKET);ix++){
            const key=this.key(ix,iz),bucket=this.obstacles.get(key);
            if(bucket)bucket.push(entry);else this.obstacles.set(key,[entry]);
          }
        }
      }
  }
  private key(x:number,z:number){return z*this.columns+(x%this.columns+this.columns)%this.columns;}

  clear(x:number,z:number,heading:number,kind:number,pad=0):boolean{
    const [w,l]=contactSize(kind),a=w+pad,b=l+pad;
    const c=Math.cos(heading),s=Math.sin(heading);
    const rx=Math.abs(c)*a+Math.abs(s)*b,rz=Math.abs(s)*a+Math.abs(c)*b;
    const world=this.world;
    if(z-rz<0||z+rz>=world.height||(!world.wrapX&&(x-rx<0||x+rx>=world.width)))return false;
    x=((x%world.width)+world.width)%world.width;
    const pw=world.width/this.field.width,ph=world.height/this.field.height;
    for(let j=Math.floor((z-rz)/ph);j<=Math.floor((z+rz)/ph);j++){
      for(let i=Math.floor((x-rx)/pw);i<=Math.floor((x+rx)/pw);i++){
        const ix=(i+this.field.width)%this.field.width;
        if(this.coast[2*(j*this.field.width+ix)]>=128)continue;
        const dx=(i+.5)*pw-x,dz=(j+.5)*ph-z;
        if(Math.abs(dx*c+dz*s)<=a+(pw*Math.abs(c)+ph*Math.abs(s))*.5 &&
           Math.abs(dx*s-dz*c)<=b+(pw*Math.abs(s)+ph*Math.abs(c))*.5)return false;
      }
    }
    // Query wrapped bounds separately since the final bucket can be narrower.
    for(const shift of [0,x-rx<0?world.width:x+rx>=world.width?-world.width:0]){
      for(let j=Math.floor((z-rz)/BUCKET);j<=Math.floor((z+rz)/BUCKET);j++){
        for(let i=Math.max(0,Math.floor((x+shift-rx)/BUCKET));i<=Math.min(this.columns-1,Math.floor((x+shift+rx)/BUCKET));i++){
          for(const obstacle of this.obstacles.get(this.key(i,j)) ?? []){
            const dx=wrappedDeltaX(x,obstacle.x,world.width),dz=obstacle.z-z;
            const right=Math.max(0,Math.abs(dx*c+dz*s)-a),forward=Math.max(0,Math.abs(dx*s-dz*c)-b);
            if(right*right+forward*forward<=obstacle.radius*obstacle.radius)return false;
          }
        }
      }
      if(shift===0 && x-rx>=0 && x+rx<world.width)break;
    }
    return true;
  }
}

export type ClearPose=(x:number,z:number,heading:number,pad:number)=>boolean;
export interface GroundPose extends GroundPoint {heading:number}
interface GroundLeg {start:GroundPose;end:GroundPose;at:number;duration:number}
const clamp=(t:number)=>Math.max(0,Math.min(1,t));
const angleDelta=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const ease=(t:number)=>t*t*(3-2*t);
const TURN_SECONDS=.42;
const LEG_SECONDS=.46;

function poseAt(leg:GroundLeg,elapsed:number):GroundPose{
  const t=clamp(elapsed/leg.duration);
  return {x:leg.start.x+(leg.end.x-leg.start.x)*t,z:leg.start.z+(leg.end.z-leg.start.z)*t,
    heading:leg.start.heading+angleDelta(leg.start.heading,leg.end.heading)*ease(clamp(elapsed/TURN_SECONDS))};
}

function sweptClear(leg:GroundLeg,radius:number,clear:ClearPose):boolean {
  const turn=Math.abs(angleDelta(leg.start.heading,leg.end.heading));
  const length=Math.hypot(leg.end.x-leg.start.x,leg.end.z-leg.start.z);
  // Upper bound on corner speed for the shader's smoothstep turn and linear slide.
  const extent=length+1.5*turn*radius*leg.duration/TURN_SECONDS;
  const steps=Math.max(1,Math.ceil(extent/1.5));
  const padding=extent/(2*steps);
  for(let i=0;i<steps;i++){
    const pose=poseAt(leg,(i+.5)*leg.duration/steps);
    if(!clear(pose.x,pose.z,pose.heading,padding))return false;
  }
  return true;
}

/** Start each new leg at the interpolated on-screen pose, including its yaw. */
export class GroundMotion {
  private legs=new Map<string,GroundLeg>();
  follow(key:string,initial:GroundPose,target:GroundPose|undefined,now:number,width:number,speed:number,kind:number,
    clear:ClearPose):GroundLeg|undefined {
    const old=this.legs.get(key);
    const start=old?poseAt(old,now-old.at):initial;
    if(!old&&!target)return;
    target??=start;
    if(!old&&!clear(start.x,start.z,start.heading,0))return;
    const dx=wrappedDeltaX(start.x,target.x,width),dz=target.z-start.z;
    const length=Math.hypot(dx,dz),step=Math.min(length,LEG_SECONDS*speed);
    const turn=angleDelta(start.heading,target.heading);
    const yaw=Math.max(-1,Math.min(1,turn));
    const radius=Math.hypot(...contactSize(kind));
    const leg={start,end:start,at:now,duration:LEG_SECONDS};
    // Try the direct leg first. Side steps bypass trunks and fold a blocked
    // shoulder back onto a narrow road. A blocked actor holds its legal pose.
    for(const fraction of [1,.5,.18]){
      for(const bias of [0,.48,-.48,.95,-.95,1.45,-1.45]){
        const advance=length>.001?step*fraction/length:0,c=Math.cos(bias),s=Math.sin(bias);
        leg.end={x:start.x+(dx*c-dz*s)*advance,z:start.z+(dz*c+dx*s)*advance,heading:start.heading+yaw*fraction};
        if(sweptClear(leg,radius,clear)){this.legs.set(key,leg);return leg;}
      }
    }
    leg.end=start;
    this.legs.set(key,leg);return leg;
  }
  retain(active:Set<string>):void{for(const key of this.legs.keys())if(!active.has(key))this.legs.delete(key);}
}

/** Keep longitudinal separation when the preferred shoulder is blocked. Search
 * nearby parallel lanes first and only then change the distance along the road. */
export function nearestClearSlot(preferred:GroundPose,spine:GroundPose,clear:ClearPose):GroundPose|undefined{
  if(clear(preferred.x,preferred.z,preferred.heading,0))return preferred;
  const c=Math.cos(spine.heading),s=Math.sin(spine.heading);
  for(const along of [0,-5,5,-11,11,-20,20]){
    for(const side of [0,-2,2,-5,5,-9,9,-15,15,-23,23]){
      const x=spine.x+side*c+along*s,z=spine.z+side*s-along*c;
      if(clear(x,z,spine.heading,0))return {x,z,heading:spine.heading};
    }
  }
}
