import { wrappedDistance,wrappedDeltaX } from '../game/geometry';
import { STOW_X, transportSize } from '../../unit-art/collection/berths';
import { displayedYaw, turnDelta } from './exchange-pose';
import type { GroundPose } from './ground-clearance';

export const EMBARKATION_PIER_DISTANCE = 1_250;

interface Point {x:number;z:number}
export interface TransferSite {
  stage:Point; berth:Point; heading:number; length:number; height:number; quay:boolean;
  apron?:number;
  /** A river landing sits on the local graded channel, above the sea. */
  waterLevel?: number;
  /** A pile-supported apron extends a small island's usable dry land. */
  platform?: boolean;
  /** Limited swing room. Keep the broadside at its tested position. */
  sheltered?:boolean;
  source?:'shipyard'|'quay'|'wharf';
}
export interface Surfaces {
  land:(x:number,z:number)=>boolean;
  clear:(x:number,z:number,heading:number,kind:number)=>boolean;
  water:(x:number,z:number)=>boolean;
  space?:(x:number,z:number,heading:number,halfWidth:number,halfLength:number)=>boolean;
  mooring?:(x:number,z:number,heading:number)=>boolean;
  height:(x:number,z:number)=>number;
}

/** Measure the shortest useful pier against both low and high decks.
 * Keep extra piles in the water when a cliff would make a short ramp
 * climb like a ladder. All positions are presentation-only. */
export function pierReach(y: number, waterLevel = .35): number {
  const fall = Math.max(Math.abs(y - waterLevel - 1.254), Math.abs(y - waterLevel - 2.034));
  return Math.max(8, 3.13 + fall / .262);
}

/** Find the two ends of the landing together. Prefer a local, straight
 * approach with enough water to turn, then a stationary berth. A small
 * number of coves need a search along the adjoining shore. */
export function findTransferSite(anchor:Point,quay:boolean,surface:Surfaces,occupied:readonly Point[],width:number):TransferSite|null {
  let best: TransferSite | null = null, bestCost = Infinity;
  function scan(origin: Point, distance: number, reach: number, rays: number) {
    const inland = surface.land(origin.x,origin.z);
    const sign = inland ? 1 : -1;
    for (let i=0;i<rays;i++) {
      const heading = 2*Math.PI*i/rays, dx = Math.sin(heading), dz = -Math.cos(heading);
      let shore: number | undefined;
      for(let d=0;d<=reach;d+=3) {
        if(surface.land(origin.x+dx*d*sign,origin.z+dz*d*sign)!==inland) {shore = d*sign; break;}
      }
      if(shore===undefined || distance+Math.abs(shore)>bestCost)continue;
      const edgeX = origin.x+shore*dx, edgeZ = origin.z+shore*dz;
      // These radii stay close to the high-water mark. At a cliff, choose
      // between a longer deck and an alternative lower point on the beach.
      for(let setback=5;setback<=30;setback+=4) {
        const stage = {x:edgeX-setback*dx,z:edgeZ-setback*dz};
        const base = distance+Math.abs(shore)+setback;
        if(base+8>=bestCost)break;
        if(!surface.land(stage.x,stage.z) || !surface.clear(stage.x,stage.z,heading,6))continue;
        const height = Math.max(.73,surface.height(stage.x,stage.z));
        const needed = pierReach(height);
        const mid=setback*.5;
        let setbackRisk = surface.space && !surface.space(stage.x+mid*dx,stage.z+mid*dz,heading,2.7,mid+1) ? 5 : 0;
        for(let d=3;d<setback-1;d+=3) {
          const y = surface.height(stage.x+dx*d,stage.z+dz*d);
          setbackRisk = Math.max(setbackRisk,y-height);
        }
        let fixed = false;
        for(let off=7;off<=Math.min(126,Math.max(82,needed+6));off+=3) {
          if(base+off>=bestCost)break;
          const berth={x:edgeX+off*dx,z:edgeZ+off*dz};
          if(surface.land(berth.x,berth.z))break;
          const length = setback+off;
          if(length-3.13<(needed-3.13)*.81)continue;
          const price = base+off+setbackRisk*21+Math.max(0,needed-length)*5;
          if(price>=bestCost)continue;
          const swing = surface.water(berth.x,berth.z);
          if(!swing && (fixed || !surface.mooring?.(berth.x,berth.z,heading)))continue;
          if(occupied.some(p=>wrappedDistance(p.x,p.z,berth.x,berth.z,width)<32))continue;
          const cost = price+(swing?0:24);
          if(cost<bestCost) {
            bestCost=cost;
            best={stage,berth,heading,length,height,quay,...(swing?{}:{sheltered:true})};
          }
          if(length>=needed) {
            if(swing)break;
            fixed=true;
          }
        }
      }
    }
  }
  scan(anchor,0,280,32);
  if(!surface.mooring || bestCost<64)return best;
  // Search past a warehouse, wooded point or projecting rock. Stop at
  // the closest viable stretch, not a berth at the opposite end of the bay.
  for(const distance of [16,32,54,78,108]) {
    if(distance*1.45+12>=bestCost)break;
    const steps=Math.ceil(distance*.36)+4;
    for(let i=0;i<steps;i++) {
      const a=i/steps*Math.PI*2;
      scan({x:anchor.x+distance*Math.sin(a),z:anchor.z-distance*Math.cos(a)},distance*1.45,39,12);
    }
    if(bestCost<distance*1.45+64)break;
  }
  return best;
}

/** When even a single vehicle cannot stand on a small islet, start
 * with a foot-sized dry connection, extend a loading apron towards
 * open water, and check the whole ship at its far end. */
export function islandLanding(anchor: Point, surface: Surfaces,
  occupied: readonly Point[], width: number): TransferSite | null {
  let fallback: TransferSite | null = null;
  for (let distance=0;distance<=12;distance+=1.5) {
    const samples=distance ? 16 : 1;
    for (let k=0;k<samples;k++) {
      const angle=k*2*Math.PI/samples;
      const x=anchor.x+Math.sin(angle)*distance, z=anchor.z-Math.cos(angle)*distance;
      if (!surface.land(x,z) || !surface.clear(x,z,0,0)) continue;
      const height=Math.max(1.47,surface.height(x,z)+.23);
      for (let i=0;i<32;i++) {
        const heading=i*Math.PI/16, dx=Math.sin(heading), dz=-Math.cos(heading);
        const stage={x:x+dx*13.8,z:z+dz*13.8};
        if (surface.land(stage.x,stage.z) || surface.land(x+dx*7,z+dz*7)) continue;
        for (let length=Math.max(11,pierReach(height));length<34;length+=2) {
          const berth={x:stage.x+dx*length,z:stage.z+dz*length};
          if (surface.land(berth.x,berth.z)) break;
          if (!surface.water(berth.x,berth.z)) continue;
          if (occupied.some(p=>wrappedDistance(p.x,p.z,berth.x,berth.z,width)<32)) continue;
          const site={stage,berth,heading,length,height,quay:true,platform:true};
          if(!surface.space || surface.space(stage.x-8*dx,stage.z-8*dz,heading,9.52,8))return site;
          fallback ??= site;
          break;
        }
      }
    }
  }
  return fallback;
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
  return { ramp, parking: site.length - STOW_X, deck: (site.waterLevel ?? .35) + ship.deck + .058, shore: site.height + .064 };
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
  // Two parallel bays share a compact jetty. The next representative
  // appears at the back only after the previous one has cleared its bay.
  const neighbor=index-2;
  let visible=drop<1;
  if(site.platform && neighbor>=0) {
    const other=passageWindow(neighbor,count,foot,durationMs,unloading,ramp);
    visible=visible && (unloading ? elapsed<other.begin+other.duration*.63
      : elapsed>other.begin+other.duration*.5);
  }
  const onLand = road < 1;
  const point = shorePoint(site, along, side);
  const x = point.x + (queue.x - gate.x) * (1 - road);
  const z = point.z + (queue.z - gate.z) * (1 - road);
  const contact = clamp(along / ramp);
  const run = ease((along + 1.53) / 3.06) * (1 - ease((along - ramp + 1.53) / 3.06));
  const pitch = foot || !run ? 0 : (unloading ? -1 : 1) * run * Math.atan2(deck - shore, ramp);
  return { x, z, heading, wave: site.waterLevel === undefined ? contact : 0, deck: shore + (deck - shore) * contact,
    pitch, onLand, drop, visible,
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
