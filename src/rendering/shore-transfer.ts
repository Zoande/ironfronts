import { wrappedDistance,wrappedDeltaX } from '../game/geometry';
import { STOW_X, transportSize } from '../../unit-art/collection/berths';
import { displayedYaw, turnDelta } from './exchange-pose';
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

// A transfer has four clocks, all derived from the disclosed phase. Long
// campaigns spend the spare time on the quay, never halfway down the ramp.
export function crossingClock(progress: number, durationMs: number, unloading: boolean) {
  const duration = Math.max(1, durationMs);
  const dock = Math.min(2900, duration * (unloading ? .134 : .098));
  const rig = Math.min(1580, duration * .069);
  const depart = Math.min(2350, duration * .098);
  const elapsed = progress * duration, left = duration - elapsed;
  return {
    elapsed, dock,
    arrival: ease(elapsed / dock), departure: unloading ? ease(1 - left / depart) : 0,
    open: ease((elapsed - dock) / rig) * ease((left - (unloading ? depart : 0)) / rig),
    first: dock + rig,
    last: duration - rig - (unloading ? depart : 0),
  };
}

export function boardingLane(site: TransferSite, level: number) {
  const ship = transportSize(level);
  const ramp = site.length - ship.beam * .5;
  return { ramp, parking: site.length - STOW_X, deck: .35 + ship.deck + .058, shore: site.height + .064 };
}

export interface CrossingPose extends GroundPose {
  deck: number;
  wave: number;
  drop: number;
  pitch: number;
  visible: boolean;
  onLand: boolean;
  crate: boolean;
}

export function passageWindow(index: number, count: number, foot: boolean,
  durationMs: number, unloading: boolean, ramp: number) {
  const { first, last } = crossingClock(0, durationMs, unloading);
  const available = last - first;
  const duration = Math.min((foot ? 9200 : 7800) + Math.max(0, ramp - 15) * 145,
    available / (1 + (count - 1) * .69));
  const order = unloading ? count - 1 - index : index;
  const position = count === 1 ? (unloading ? .16 : .7) : order / (count - 1);
  const begin = first + position * (available - duration);
  return { begin, duration };
}

// Accelerate once on the apron and coast through the slope. The last part
// of the run eases into a tight turn instead of racing over the hinge.
function roll(t: number) {
  const edge=.235;
  const x=clamp(t), a=Math.min(x,1-x);
  const d=(a<edge ? .5*a*a/edge : a-edge*.5)/(1-edge);
  return x>.5 ? 1-d : d;
}

/** The largest representative goes on last and stays in the painted bay.
 * Other representatives descend on the lift, below the opaque cargo deck.
 * On arrival the outside lane is cleared first, with a separate inward turn. */
export function transferActor(site: TransferSite, queue: Point, index: number, count: number, foot: boolean,
  progress: number, durationMs: number, unloading: boolean, phase: number, level = 0): CrossingPose {
  const { ramp, parking, deck, shore } = boardingLane(site, level);
  const lead = index === count - 1;
  const elapsed = progress * durationMs;
  const { begin, duration } = passageWindow(index,count,foot,durationMs,unloading,ramp);
  const t = clamp((elapsed - begin) / duration);
  const apron = site.apron ?? 0;
  const gate = shorePoint(site, -apron, 0);
  const approach = Math.atan2(gate.x - queue.x, queue.z - gate.z);
  const inbound = site.heading + Math.PI;
  const parked = site.heading + .5 * Math.PI;
  let along: number, side = 0, heading: number, drop = 0;
  let road = 1;
  const turn = (a: number, b: number, f: number) => a + turnDelta(a, b) * f;
  if (!unloading) {
    // Bleed off lateral approach before entering the narrow lane. Allow
    // wheelbase for the quarter turn as the front wheels reach the deck.
    road = ease(t / .257);
    along = -apron + (parking + apron) * roll((t - .153) / .677);
    const steering = ease((along - ramp + 2.85) / (parking - ramp + 2.85));
    heading = turn(turn(approach, site.heading, ease((t - .06) / .17)), parked, steering);
    side = -(.34 + .14 * phase) * Math.sin(Math.PI * steering);
    if (!lead) drop = ease((t - .83) / .17);
  } else {
    if (!lead) drop = 1 - ease(t / .17);
    const inward = roll((t - (lead ? 0 : .15)) / (lead ? .801 : .651));
    along = parking - (parking + apron) * inward;
    const steering = ease((parking - along) / (parking - ramp + 3.8));
    side = (.49 + .08 * phase) * Math.sin(Math.PI * steering);
    road = 1 - ease((t - .72) / .28);
    heading = turn(turn(parked, inbound, steering), approach + Math.PI, ease((t - .70) / .23));
  }
  const onLand = road < 1;
  const point = shorePoint(site, along, side);
  const x = point.x + (queue.x - gate.x) * (1 - road);
  const z = point.z + (queue.z - gate.z) * (1 - road);
  const contact = clamp(along / ramp);
  const run = ease((along + 1.53) / 3.06) * (1 - ease((along - ramp + 1.53) / 3.06));
  const pitch = foot || !run ? 0 : (unloading ? -1 : 1) * run * Math.atan2(deck - shore, ramp);
  return { x, z, heading, wave: contact, deck: shore + (deck - shore) * contact,
    pitch, onLand, drop, visible: drop < 1,
    crate: foot && !lead && drop < .08 && t > .01 && t < .99 };
}

export interface VesselLeg extends Point {
  endX:number;endZ:number;at:number;duration:number;heading:number;turnTo:number;
}
export function displayedVessel(leg:VesselLeg,now:number,width:number):GroundPose{
  const age=Math.max(0,now-leg.at),t=leg.duration>0?clamp(age/leg.duration):0;
  return {x:leg.x+wrappedDeltaX(leg.x,leg.endX,width)*t,z:leg.z+(leg.endZ-leg.z)*t,
    heading:displayedYaw(leg.heading,leg.turnTo,age)};
}
