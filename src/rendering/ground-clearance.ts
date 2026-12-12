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
      // The tree crown can overhang the lane. Keep the trunk clear.
      const species = records[i+3];
      if (isTree && (species===8 || species===9 || species===12 || species===15)) continue;
      const radius = isTree ? (species===11 ? records[i+2]*1.36 : Math.min(.75,records[i+2]*.23))
        : Math.hypot(records[i+2],records[i+4])*.49;
      const obstacle={x,z,radius};
      const insert=(center:number)=>{
        const left=Math.max(0,Math.floor((center-radius)/BUCKET));
        const right=Math.min(this.columns-1,Math.floor((center+radius)/BUCKET));
        for(let iz=Math.floor((z-radius)/BUCKET);iz<=Math.floor((z+radius)/BUCKET);iz++){
          for(let ix=left;ix<=right;ix++){
            const key=iz*this.columns+ix,bucket=this.obstacles.get(key);
            if(bucket)bucket.push(obstacle);else this.obstacles.set(key,[obstacle]);
          }
        }
      };
      insert(x);
      if(this.world.wrapX && x-radius<0)insert(x+this.world.width);
      if(this.world.wrapX && x+radius>=this.world.width)insert(x-this.world.width);
    }
  }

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
          for(const obstacle of this.obstacles.get(j*this.columns+i) ?? []){
            const dx=world.wrapX?wrappedDeltaX(x,obstacle.x,world.width):obstacle.x-x,dz=obstacle.z-z;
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
  function interval(t:number,span:number,depth:number):boolean{
    const pose=poseAt(leg,(t+.5*span)*leg.duration);
    const padding=extent*span*.5;
    if(clear(pose.x,pose.z,pose.heading,padding))return true;
    if(depth===0||!clear(pose.x,pose.z,pose.heading,0))return false;
    return interval(t,span*.5,depth-1)&&interval(t+.5*span,span*.5,depth-1);
  }
  for(let i=0;i<steps;i++)if(!interval(i/steps,1/steps,2))return false;
  return true;
}

/** When a chassis noses into a trunk or an inlet, look a few car lengths
 * ahead. Cache the whole maneuver so the next projection can finish backing
 * out and steering around the obstacle even if the army center keeps moving. */
function vehicleDetour(start:GroundPose,target:GroundPose,radius:number,clear:ClearPose):GroundPose[] {
  const dx=target.x-start.x,dz=target.z-start.z,distance=Math.hypot(dx,dz);
  if(distance<1)return [];
  const horizon=Math.min(distance,14);
  const x=start.x+dx/distance*horizon,z=start.z+dz/distance*horizon;
  type Node={pose:GroundPose;parent?:Node;cost:number;score:number};
  const open:Node[]=[{pose:start,cost:0,score:horizon}];
  const visited=new Set<string>();
  let best:Node|undefined,bestDistance=horizon;
  for(let n=0;n<96 && open.length;n++){
    let first=0;
    for(let i=1;i<open.length;i++)if(open[i].score<open[first].score)first=i;
    const node=open[first];open[first]=open[open.length-1];open.pop();
    const p=node.pose;
    const key=[Math.round((p.x-start.x)/1.8),Math.round((p.z-start.z)/1.8),
      Math.round(Math.atan2(Math.sin(p.heading),Math.cos(p.heading))/.45)].join('/');
    if(visited.has(key)){n--;continue;}
    visited.add(key);
    const remaining=Math.hypot(p.x-x,p.z-z);
    if(remaining<bestDistance){bestDistance=remaining;best=node;}
    if(remaining<2.8)break;
    for(const step of [3,-3,0]){
      for(const turn of [0,.62,-.62]){
        if(!step&&!turn)continue;
        const axis=p.heading+turn/2;
        const next={x:p.x+Math.sin(axis)*step,z:p.z-Math.cos(axis)*step,heading:p.heading+turn};
        if(!sweptClear({start:p,end:next,at:0,duration:LEG_SECONDS},radius,clear))continue;
        const cost=node.cost+Math.abs(step)*(step<0?1.12:1)+Math.abs(turn)*1.8;
        open.push({pose:next,parent:node,cost,score:cost*.8+Math.hypot(x-next.x,z-next.z)});
      }
    }
  }
  if(bestDistance>horizon-1.2)return [];
  const result:GroundPose[]=[];
  for(let node=best;node?.parent;node=node.parent)result.push(node.pose);
  return result.reverse();
}

/** Start each new leg at the interpolated on-screen pose, including its yaw. */
export class GroundMotion {
  private legs=new Map<string,GroundLeg>();
  private detours=new Map<string,GroundPose[]>();
  private lastSearch=new Map<string,number>();
  private searches=0;
  rebase(key:string,pose:GroundPose,now:number):void{
    this.legs.set(key,{start:pose,end:pose,at:now,duration:LEG_SECONDS});
    this.detours.delete(key);
  }
  beginSync():void {this.searches=0;}
  follow(key:string,initial:GroundPose,target:GroundPose|undefined,now:number,width:number,speed:number,kind:number,
    clear:ClearPose):GroundLeg|undefined {
    const old=this.legs.get(key);
    const start=old?poseAt(old,now-old.at):initial;
    if(!old&&!target)return;
    if(!target)this.detours.delete(key);
    target??=start;
    if(!old&&!clear(start.x,start.z,start.heading,0))return;
    const dx=wrappedDeltaX(start.x,target.x,width),dz=target.z-start.z;
    const length=Math.hypot(dx,dz);
    // Recover column spacing after a detour without snapping up to the army.
    const catchup=Math.min(speed*.85,Math.max(0,length-6)*.65);
    const step=Math.min(length,LEG_SECONDS*(speed+catchup));
    const wheeled=kind!==0 && kind!==7;
    const bearing=length>.001?Math.atan2(dx,-dz):target.heading;
    // Steer into a displaced slot. At the end of the leg straighten along
    // the road tangent. This also lets a retreating vehicle turn before driving.
    const facing=wheeled && length>2.5
      ? target.heading+angleDelta(target.heading,bearing)*Math.min(1,(length-2.5)/4)
      : target.heading;
    const radius=Math.hypot(...contactSize(kind));
    const leg={start,end:start,at:now,duration:LEG_SECONDS};
    const accept=()=>sweptClear(leg,radius,clear);
    const followDetour=(plan:GroundPose[])=>{
      while(plan.length && Math.hypot(plan[0].x-start.x,plan[0].z-start.z)<.65 &&
        Math.abs(angleDelta(start.heading,plan[0].heading))<.16)plan.shift();
      if(!plan.length)return false;
      const next=plan[0],distance=Math.hypot(next.x-start.x,next.z-start.z);
      const yaw=angleDelta(start.heading,next.heading);
      const t=Math.min(1,LEG_SECONDS*speed/Math.max(.001,distance),1.25/Math.max(.001,Math.abs(yaw)));
      leg.end={x:start.x+(next.x-start.x)*t,z:start.z+(next.z-start.z)*t,heading:start.heading+yaw*t};
      if(!accept())return false;
      this.legs.set(key,leg);return true;
    };
    const plan=this.detours.get(key);
    // A changed order can send the column back through the same bottleneck.
    const exit=plan?.at(-1);
    if(exit && (exit.x-start.x)*dx+(exit.z-start.z)*dz>=0 && followDetour(plan!))return leg;
    this.detours.delete(key);
    for(const fraction of [1,.5,.18]){
      for(const bias of [0,.55,-.55,1.1,-1.1]){
        const turn=Math.max(-1.25,Math.min(1.25,angleDelta(start.heading,facing+bias)))*fraction;
        const axis=wheeled?start.heading+turn*.5:bearing+bias;
        const alignment=wheeled?Math.max(0,Math.cos(angleDelta(axis,bearing))):1;
        const advance=step*fraction*alignment;
        leg.end={x:start.x+Math.sin(axis)*advance,z:start.z-Math.cos(axis)*advance,heading:start.heading+turn};
        if(accept()){this.legs.set(key,leg);return leg;}
        if(wheeled && fraction===1 && bias===0 && length>2 && this.searches<4
          && now-(this.lastSearch.get(key)??-Infinity)>.8){
          this.searches++;
          this.lastSearch.set(key,now);
          const escape=vehicleDetour(start,{...target,x:start.x+dx},radius,clear);
          if(followDetour(escape)){this.detours.set(key,escape);return leg;}
        }
      }
    }
    // A long chassis can fit along the bank with no space to pivot. Roll
    // clear along its current axis, then try the turn on the next sync.
    if(wheeled && length>1){
      const side=Math.cos(angleDelta(start.heading,bearing))>=0?1:-1;
      for(const sign of [side,-side]){
        for(const amount of [1,.4,.12]){
          const advance=step*amount*sign;
          leg.end={x:start.x+Math.sin(start.heading)*advance,z:start.z-Math.cos(start.heading)*advance,
            heading:start.heading};
          if(accept()){this.legs.set(key,leg);return leg;}
        }
      }
    }
    leg.end=start;
    this.legs.set(key,leg);return leg;
  }
  retain(active:Set<string>):void{for(const key of this.legs.keys())if(!active.has(key)){this.legs.delete(key);this.detours.delete(key);this.lastSearch.delete(key);}}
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
