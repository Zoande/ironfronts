import type { Design } from '../../unit-art/collection/catalog';
import { hullSize } from '../../unit-art/collection/tonnage';
import { wrappedDeltaX, wrappedDistance } from '../game/geometry';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import type { RiverLeg } from './river-channels';
import type { GroundPose } from './ground-clearance';
import { displayedVessel, type VesselLeg } from './shore-transfer';

interface Track {
  samples: GroundPose[];
  design: number;
  last: number;
  stop?: number;
  strength: number;
}

const clamp = (x:number,max:number) => Math.max(-max,Math.min(x,max));

/** Two points on the path back from the stern, in units of half a hull
 * length. Sampling along the wake by distance avoids a dependence on the
 * update rate. Extend a short history on its old bearing after a turn. */
function controls(position:GroundPose, samples:GroundPose[], half:number, world:number) {
  const c=Math.cos(position.heading), s=Math.sin(position.heading);
  const local=(point:GroundPose)=>{
    const dx=wrappedDeltaX(position.x,point.x,world)/half;
    const dz=(point.z-position.z)/half;
    return {
      x:dx*c+dz*s+Math.sin(position.heading-point.heading),
      z:dz*c-dx*s+Math.cos(position.heading-point.heading),
    };
  };
  let at={x:0,z:1}, length=0;
  let next=0;
  const path:number[]=[];
  for(let i=0;i<=samples.length;i++){
    const prev=samples[i-1] ?? position;
    const turn=position.heading-prev.heading;
    const angle=clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),1.06);
    const p=i<samples.length ? local(samples[i]) : { x:at.x+4*Math.sin(angle), z:at.z+4*Math.cos(angle) };
    const d=Math.hypot(p.x-at.x,p.z-at.z);
    if(d<.003)continue;
    while(next<2){
      const offset=next===0?2.16:3.26;
      if(length+d<offset)break;
      const t=(offset-length)/d;
      // A ship reversing into a berth must not fold the wake across its bow.
      const x=clamp(at.x+(p.x-at.x)*t,offset*.86);
      const z=at.z+(p.z-at.z)*t;
      path.push(x,Math.max(1+offset*.52,Math.min(1+offset,z)));
      next++;
    }
    if(next===2)break;
    length+=d;
    at=p;
  }
  return path;
}

/** All history belongs to a disclosed formation slot. No detached ripple
 * particles outlive that slot when a contact goes out of sight. */
export class SeaTrails {
  private readonly paths = new Map<string,Track>();

  write(out:Float32Array,index:number,key:string,design:Design,leg:VesselLeg,
    width:number,moving:boolean,moored:boolean,river?:RiverLeg) {
    const hull=hullSize(design);
    if(!hull)return;
    const now=leg.at, half=hull.length*.5;
    // A ship at rest still needs its river level even with no visible wake.
    if(river)out.set([SUPPORT.river,hull.beam*.5,half,0,river.first,3.16,0,4.26,
      river.last,3.16,0,4.26],index*POSE_SIZE);
    let track=this.paths.get(key);
    const prev=track?.samples[0];
    const distance=prev ? wrappedDistance(prev.x,prev.z,leg.x,leg.z,width) : 0;
    if(!track || now-track.last>1.55 || now<track.last || distance>hull.length*2.7 || track.design!==design.index){
      track={samples:[],last:now,design:design.index,strength:0};
      this.paths.set(key,track);
    }
    const dt=now-track.last;
    if(moving){
      const speed=leg.duration>.001 ? wrappedDistance(leg.x,leg.z,leg.endX,leg.endZ,width)/leg.duration
        : dt>.01?distance/dt:0;
      const desired=(moored?.34:1)*(.51+.49*Math.min(1,Math.sqrt(speed/6)));
      track.strength=dt>0 && track.strength>0
        ? track.strength+(desired-track.strength)*Math.min(1,dt*2.8) : desired;
      track.stop=undefined;
    } else {
      track.stop??=now;
      track.strength*=Math.exp(-dt*(moored?2.36:.73));
      if(track.strength<.018 || now-track.stop>4) {
        this.paths.delete(key);
        return;
      }
    }
    const start=displayedVessel(leg,now,width);
    const end=displayedVessel(leg,now+Math.min(.46,leg.duration),width);
    const first=controls(start,track.samples,half,width);
    if(!track.samples.length || distance>.32 ||
      Math.abs(Math.sin(start.heading-track.samples[0].heading))>.036){
      track.samples.unshift(start);
      if(track.samples.length>61)track.samples.pop();
    }
    const last=controls(end,track.samples,half,width);
    if(river){
      // Compress the wake in narrow channels. Use the far tangent to
      // reconstruct its lateral bend and keep the first float for water Y.
      first[0]=river.first;
      last[0]=river.last;
    }
    out.set([river ? SUPPORT.river : SUPPORT.vessel,hull.beam*.5,half,track.strength,...first,...last],index*POSE_SIZE);
    track.last=now;
  }

  retain(active: ReadonlySet<string>) {
    for(const key of this.paths.keys())if(!active.has(key))this.paths.delete(key);
  }

  clear() { this.paths.clear(); }
}
