import type { Design } from '../../unit-art/collection/catalog';
import { runningGear } from './running-gear';
import { footprint, overlaps } from '../../unit-art/scene/plots';
import { wrappedDeltaX } from '../game/geometry';
import type { GroundPoint } from './engagement-motion';

// Half-width and half-length in campaign units, around the tire, boot or track contacts.
const CONTACTS: Readonly<Record<number, readonly [number,number]>> = {
  0:[.65,.55], 7:[.65,.55], 1:[2.9,5], 2:[3.4,5.1], 3:[2.7,4.3],
  4:[2.6,4.7], 6:[4.1,6], 8:[2.6,4], 13:[2.8,4.1], 17:[2.15,4.9],
};
export function contactSize(kind: number, design?: Design, parked = false) {
  const gear = runningGear(design);
  return gear ? parked ? gear.parked : gear.body : CONTACTS[kind] ?? CONTACTS[0];
}

// Buckets store offsets into shared instance arrays. Avoid a second object
// with copied coordinates for every tree in a whole campaign.
interface ObstacleBatch {
  records: Float32Array;
  trees: boolean;
  hidden?: Uint8Array;
  cells: Map<number, number[]>;
}
const BUCKET = 32;
const crownHeights = [5.85,5.7,7.78,6.01,6.9,6.84,5.4,3.12,0,0,6.45,2,0,7.1,7.85,0];
const crownRadii = [2.52,1.75,1.84,2.83,.91,1.73,2.65,1.58,0,0,2.03,1.36,0,1.25,3.78,0];
export class GroundClearance {
  private batches: ObstacleBatch[] = [];
  private facilityBatch?: ObstacleBatch;
  private columns: number;
  constructor(private world: { width: number; height: number; wrapX: boolean },
    private field: { width: number; height: number }, private coast: Uint8Array,
    trees: Float32Array, buildings: Float32Array, hidden?: { trees: Uint8Array; buildings: Uint8Array }) {
    this.columns = Math.ceil(world.width / BUCKET);
    this.addObstacles(trees, true, hidden?.trees);
    this.addObstacles(buildings, false, hidden?.buildings);
  }

  setFacilities(records: Float32Array): void {
    if (this.facilityBatch) this.batches = this.batches.filter(batch => batch !== this.facilityBatch);
    this.facilityBatch = this.addObstacles(records, false);
  }

  addObstacles(records: Float32Array, trees: boolean, hidden?: Uint8Array): ObstacleBatch {
    const cells = new Map<number, number[]>();
    const batch = { records, trees, hidden, cells };
    this.batches.push(batch);
    const insert = (i: number, x: number, z: number, rx: number, rz: number) => {
      const left = Math.max(0, Math.floor((x - rx) / BUCKET));
      const right = Math.min(this.columns - 1, Math.floor((x + rx) / BUCKET));
      for (let iz = Math.floor((z - rz) / BUCKET); iz <= Math.floor((z + rz) / BUCKET); iz++) {
        for (let ix = left; ix <= right; ix++) {
          const key = iz * this.columns + ix, bucket = cells.get(key);
          if (bucket) bucket.push(i);
          else cells.set(key, [i]);
        }
      }
    };
    for (let i = 0; i < records.length; i += 8) {
      const x = records[i], z = records[i + 1];
      const species = records[i + 3];
      if (trees && (species === 8 || species === 9 || species === 12 || species === 15)) continue;
      const building = trees ? undefined : footprint(x, z, records[i + 2], records[i + 4], records[i + 5]);
      const radius = trunkRadius(records, i);
      const rx = building?.rx ?? radius, rz = building?.rz ?? radius;
      insert(i, x, z, rx, rz);
      if (this.world.wrapX && x - rx < 0) insert(i, x + this.world.width, z, rx, rz);
      if (this.world.wrapX && x + rx >= this.world.width) insert(i, x - this.world.width, z, rx, rz);
    }
    return batch;
  }

  /** Highest disclosed surface inside a flight corridor. Use the same
   * hidden masks as the model batches and never probe inactive plots. */
  flightFloor(x:number,z:number,radius:number,terrain:(x:number,z:number)=>number, airfield?:{x:number;z:number}):number {
    const { width, wrapX }=this.world;
    if(wrapX)x=(x%width+width)%width;
    let high=Math.max(.35,terrain(x,z));
    const pad=radius+5;
    const shift=x-pad<0?width:x+pad>=width?-width:0;
    const bottom=Math.floor((z+pad)/BUCKET);
    for(let copy=0;copy<(wrapX&&shift?2:1);copy++){
      const left=Math.max(0,Math.floor((x+copy*shift-pad)/BUCKET));
      const right=Math.min(this.columns-1,Math.floor((x+copy*shift+pad)/BUCKET));
      for(let j=Math.floor((z-pad)/BUCKET);j<=bottom;j++)for(let i=left;i<=right;i++)for(const batch of this.batches){
        const bucket=batch.cells.get(j*this.columns+i);
        if(!bucket)continue;
        const a=batch.records;
        for(const n of bucket){
          if(batch.hidden?.[n/8])continue;
          const dx=wrapX?wrappedDeltaX(x,a[n],width):a[n]-x,dz=a[n+1]-z;
          if(batch.trees) {
            const species=a[n+3],scale=a[n+2];
            const reach=radius+scale*(crownRadii[species]??2);
            if(dx*dx+dz*dz>reach*reach)continue;
            high=Math.max(high,terrain(a[n],a[n+1])+scale*a[n+5]*(crownHeights[species]??6));
          } else {
            if(batch===this.facilityBatch && airfield && a[n]===airfield.x && a[n+1]===airfield.z)continue;
            const c=Math.cos(a[n+5]),s=Math.sin(a[n+5]);
            const u=Math.max(0,Math.abs(dx*c+dz*s)-a[n+2]*.5);
            const v=Math.max(0,Math.abs(dz*c-dx*s)-a[n+4]*.5);
            if(u*u+v*v>radius*radius)continue;
            high=Math.max(high,a[n+7]+a[n+3]+(batch===this.facilityBatch?4.7:2.22));
          }
        }
      }
    }
    return high;
  }

  /** Short segment from the subject to the eye. Stay above the roof
   * nearest the actor, including its eaves, instead of steering sideways
   * at every house. The buildings and masks are the same ones as clear(). */
  sightline(actor: { x:number; y:number; z:number }, dx:number, dz:number, terrain:(x:number,z:number)=>number):number {
    const length=Math.hypot(dx,dz);
    if(length<.1)return 0;
    const fx=dx/length, fz=dz/length;
    const {width,wrapX}=this.world;
    const x=wrapX ? (actor.x%width+width)%width : actor.x, z=actor.z;
    // Allow room for the shoulders and a little anticipation at street corners.
    const minX=x+Math.min(0,dx)-5,maxX=x+Math.max(0,dx)+5;
    const top=Math.floor((z+Math.min(0,dz)-5)/BUCKET);
    const bottom=Math.floor((z+Math.max(0,dz)+5)/BUCKET);
    let pitch=0;
    const shift=minX<0?width:maxX>width?-width:0;
    for(let copy=0;copy<(wrapX&&shift?2:1);copy++){
      const left=Math.max(0,Math.floor((minX+copy*shift)/BUCKET));
      const right=Math.min(this.columns-1,Math.floor((maxX+copy*shift)/BUCKET));
      for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++)for(const batch of this.batches){
        const bucket=batch.cells.get(j*this.columns+i);
        if(!bucket)continue;
        const r=batch.records;
        for(const n of bucket){
          if(batch.hidden?.[n/8])continue;
          const u=wrapX?wrappedDeltaX(x,r[n],width):r[n]-x,v=r[n+1]-z;
          let d:number, roof:number;
          if(batch.trees){
            const species=r[n+3],size=r[n+2];
            const radius=(crownRadii[species]??2)*size+.91;
            const cross=u*fz-v*fx;
            d=u*fx+v*fz;
            if(d<1 || d>length+radius || Math.abs(cross)>radius)continue;
            d-=.53*Math.sqrt(radius*radius-cross*cross);
            roof=terrain(r[n],r[n+1])+(crownHeights[species]??6)*size*r[n+5];
          } else {
            const c=Math.cos(r[n+5]),s=Math.sin(r[n+5]);
            const w=r[n+2]*.5;
            let l=r[n+4]*.5;
            const a=u*c+v*s;
            let b=v*c-u*s;
            // Both flight facilities share a 52-unit frontage. Only the
            // strip behind the apron holds tall hangars and a tower.
            if(batch===this.facilityBatch && w>2*l) {
              b-=w*6.92/26;
              l=w*4.29/26;
            }
            // Skip the current apron or harbor. Its occupied footprint also
            // includes runways, empty yards and the gap between the cranes.
            if(Math.abs(a)<=w && Math.abs(b)<=l)continue;
            const f=fx*c+fz*s || .000001,g=fz*c-fx*s || .000001;
            const nearX=a/f-(w+1.15)/Math.abs(f),nearZ=b/g-(l+1.15)/Math.abs(g);
            const farX=a/f+(w+1.15)/Math.abs(f),farZ=b/g+(l+1.15)/Math.abs(g);
            d=Math.max(nearX,nearZ);
            if(Math.min(farX,farZ,length)<Math.max(.5,d))continue;
            roof=r[n+7]+r[n+3]+1.78;
          }
          if(roof>actor.y) pitch=Math.max(pitch,Math.atan2(roof-actor.y+.84,Math.max(2.5,d)));
        }
      }
    }
    return Math.min(1.09,pitch);
  }

  clear(x:number,z:number,heading:number,kind:number,pad=0,design?: Design,parked=false):boolean{
    const [w,l]=contactSize(kind,design,parked);
    return this.clearRect(x,z,heading,w+pad,l+pad,true);
  }

  /** The footprint of a pier can span water. Its piles and lane must
   * still avoid the same buildings and trunks as a vehicle on a road. */
  clearDeck(x:number,z:number,heading:number,halfWidth:number,halfLength:number):boolean {
    return this.clearRect(x,z,heading,halfWidth,halfLength,false);
  }

  private clearRect(x:number,z:number,heading:number,a:number,b:number,dry:boolean):boolean {
    const c=Math.cos(heading),s=Math.sin(heading);
    const rx=Math.abs(c)*a+Math.abs(s)*b,rz=Math.abs(s)*a+Math.abs(c)*b;
    const world=this.world;
    if(z-rz<0||z+rz>=world.height||(!world.wrapX&&(x-rx<0||x+rx>=world.width)))return false;
    x=((x%world.width)+world.width)%world.width;
    const pw=world.width/this.field.width,ph=world.height/this.field.height;
    if(dry)for(let j=Math.floor((z-rz)/ph);j<=Math.floor((z+rz)/ph);j++){
      for(let i=Math.floor((x-rx)/pw);i<=Math.floor((x+rx)/pw);i++){
        const ix=(i+this.field.width)%this.field.width;
        if(this.coast[2*(j*this.field.width+ix)]>=128)continue;
        const dx=(i+.5)*pw-x,dz=(j+.5)*ph-z;
        if(Math.abs(dx*c+dz*s)<=a+(pw*Math.abs(c)+ph*Math.abs(s))*.5 &&
           Math.abs(dx*s-dz*c)<=b+(pw*Math.abs(s)+ph*Math.abs(c))*.5)return false;
      }
    }
    // Query wrapped bounds separately since the last bucket can be narrower.
    const unit = footprint(x, z, a * 2, b * 2, heading);
    const shift = x - rx < 0 ? world.width : x + rx >= world.width ? -world.width : 0;
    for (let k = 0; k < (world.wrapX && shift ? 2 : 1); k++) {
      const center = x + k * shift;
      const left = Math.max(0, Math.floor((center - rx) / BUCKET));
      const right = Math.min(this.columns - 1, Math.floor((center + rx) / BUCKET));
      for (let j = Math.floor((z - rz) / BUCKET); j <= Math.floor((z + rz) / BUCKET); j++) {
        for (let i = left; i <= right; i++) {
          for (const batch of this.batches) {
            const bucket = batch.cells.get(j * this.columns + i);
            if (!bucket) continue;
            const r = batch.records;
            for (const n of bucket) {
              if (batch.hidden?.[n / 8]) continue;
              const dx = world.wrapX ? wrappedDeltaX(x, r[n], world.width) : r[n] - x;
              const dz = r[n + 1] - z;
              if (batch.trees) {
                const side = Math.max(0, Math.abs(dx * c + dz * s) - a);
                const fore = Math.max(0, Math.abs(dz * c - dx * s) - b);
                const radius = trunkRadius(r, n);
                if (side * side + fore * fore <= radius * radius) return false;
              } else if (overlaps(unit, footprint(r[n], r[n + 1], r[n + 2], r[n + 4], r[n + 5]), 0, dx, dz)) return false;
            }
          }
        }
      }
    }
    return true;
  }
}

function trunkRadius(records: Float32Array, i: number): number {
  return records[i + 3] === 11 ? records[i + 2] * 1.36 : Math.min(0.75, records[i + 2] * 0.23);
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
  current(key:string,now:number):GroundPose|undefined{
    const leg=this.legs.get(key);
    if(!leg)return;
    const age=now-leg.at;
    if(age<0 || age>1.55) {
      this.legs.delete(key);this.detours.delete(key);this.lastSearch.delete(key);
      return;
    }
    return poseAt(leg,age);
  }
  rebase(key:string,pose:GroundPose,now:number,end=pose,duration=LEG_SECONDS):void{
    this.legs.set(key,{start:pose,end,at:now,duration});
    this.detours.delete(key);
  }
  beginSync():void {this.searches=0;}
  follow(key:string,initial:GroundPose,target:GroundPose|undefined,now:number,width:number,speed:number,kind:number,
    clear:ClearPose,design?: Design,parked=false):GroundLeg|undefined {
    const old=this.current(key,now);
    const start=old??initial;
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
    const radius=Math.hypot(...contactSize(kind,design,parked));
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
