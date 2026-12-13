import { wrappedDistance,wrappedDeltaX } from '../game/geometry';
import { displayedYaw } from './exchange-pose';
import type { GroundPose } from './ground-clearance';

export const EMBARKATION_PIER_DISTANCE = 1_250;

interface Point {x:number;z:number}
export interface TransferSite {
  stage:Point; berth:Point; heading:number; length:number; height:number; quay:boolean;
  apron?:number;
  source?:'shipyard'|'quay'|'wharf';
}
interface Surfaces {
  land:(x:number,z:number)=>boolean;
  clear:(x:number,z:number,heading:number,kind:number)=>boolean;
  water:(x:number,z:number)=>boolean;
  height:(x:number,z:number)=>number;
}

/** Find both ends together. Reject a narrow inlet if the whole transport cannot berth. */
export function findTransferSite(anchor:Point,quay:boolean,surface:Surfaces,occupied:readonly Point[],width:number):TransferSite|null {
  let best:TransferSite|null=null,bestCost=Infinity;
  const inland=surface.land(anchor.x,anchor.z);
  for(let i=0;i<32;i++){
    const heading=2*Math.PI*i/32,dx=Math.sin(heading),dz=-Math.cos(heading);
    const sign=inland?1:-1;
    let shore:number|undefined;
    for(let d=0;d<=280;d+=4){
      if(surface.land(anchor.x+dx*d*sign,anchor.z+dz*d*sign)!==inland){shore=d*sign;break;}
    }
    if(shore===undefined || Math.abs(shore)>bestCost+20)continue;
    for(let setback=8;setback<=28;setback+=4){
      const stage={x:anchor.x+(shore-setback)*dx,z:anchor.z+(shore-setback)*dz};
      if(!surface.clear(stage.x,stage.z,heading,6))continue;
      for(let off=12;off<=82;off+=4){
        const berth={x:anchor.x+(shore+off)*dx,z:anchor.z+(shore+off)*dz};
        if(!surface.water(berth.x,berth.z))continue;
        if(occupied.some(p=>wrappedDistance(p.x,p.z,berth.x,berth.z,width)<32))continue;
        const cost=Math.abs(shore)+setback+off;
        if(cost<bestCost){
          bestCost=cost;best={stage,berth,heading,length:setback+off,height:surface.height(stage.x,stage.z),quay};
        }
        break;
      }
    }
  }
  return best;
}
const clamp=(t:number)=>Math.max(0,Math.min(1,t));
const ease=(t:number)=>{const a=clamp(t);return a*a*(3-2*a);};

export function transferProgress(phase:{durationMs:number;remainingMs:number;sampledAtEpochMs:number},now:number):number{
  return clamp(1-(phase.remainingMs-Math.max(0,now-phase.sampledAtEpochMs))/Math.max(1,phase.durationMs));
}
export function shorePoint(site:TransferSite,along:number,side:number):Point{
  const c=Math.cos(site.heading),s=Math.sin(site.heading);
  return {x:site.stage.x+s*along+c*side,z:site.stage.z-c*along+s*side};
}
export function transferActor(site:TransferSite,queue:Point,index:number,count:number,foot:boolean,
  progress:number,durationMs:number,unloading:boolean,phase:number):GroundPose & {opacity:number;deck:number;crate:boolean} {
  // Reverse the boarding sequence for unloading. Each crossing has a bounded
  // duration even with the long campaign dwell. Supplies keep moving in the queue.
  const t=unloading?1-progress:progress;
  const width=Math.min(.46,Math.max(.00001,5600/Math.max(1,durationMs)));
  const start=.95-width-(count-1-index)*(.72-width)/Math.max(1,count-1);
  const step=ease((t-start)/width),ramp=Math.max(2,site.length-3.1);
  const seconds=t*durationMs/1000;
  const carryPhase=(seconds/7+phase*.18)%1;
  const work=foot && step===0 && t<start;
  const walk=work?(.5-.5*Math.cos(carryPhase*2*Math.PI))*.67:0;
  const approach=Math.max(walk,clamp(step*2.7));
  const lift=clamp((step-.37)/.63);
  const entrance=shorePoint(site,0,0);
  const rampPoint=shorePoint(site,lift*ramp,0);
  const x=queue.x+(entrance.x-queue.x)*approach+rampPoint.x-entrance.x;
  const z=queue.z+(entrance.z-queue.z)*approach+rampPoint.z-entrance.z;
  const retreat=unloading!==Boolean(work && carryPhase>.5);
  const heading=lift>0?site.heading:Math.atan2(entrance.x-queue.x,queue.z-entrance.z);
  return {x,z,heading:heading+(retreat?Math.PI:0),opacity:1-ease((step-.79)/.21),
    deck:lift>0?site.height+.18+(2.6-site.height-.18)*lift:-1,crate:foot && ((work && carryPhase<.51) || (step>0 && step<.81))};
}

export interface VesselLeg extends Point {
  endX:number;endZ:number;at:number;duration:number;heading:number;turnTo:number;
}
export function displayedVessel(leg:VesselLeg,now:number,width:number):GroundPose{
  const age=Math.max(0,now-leg.at),t=leg.duration>0?clamp(age/leg.duration):0;
  return {x:leg.x+wrappedDeltaX(leg.x,leg.endX,width)*t,z:leg.z+(leg.endZ-leg.z)*t,
    heading:displayedYaw(leg.heading,leg.turnTo,age)};
}
