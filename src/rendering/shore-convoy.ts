import { STOW_X, transportSize } from '../../unit-art/collection/berths';
import { afloat, isAirframe } from '../../unit-art/collection/catalog';
import { wrappedDeltaX, wrappedDistance } from '../game/geometry';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import type { ArmyFormationGroup, ProjectedTroopGroup } from './army-map-presentation';
import { isFoot } from './engagement-motion';
import type { RiverLeg } from './river-channels';
import { turnDelta } from './exchange-pose';
import type { ClearPose, GroundMotion, GroundPose } from './ground-clearance';
import { boardingLane, crossingClock, passageWindow, shorePoint, transferActor, type TransferSite } from './shore-transfer';

/** The sea projection knows the manifest but no longer sets 'truck'. Never
 * unpack an airframe on a merchant ship or draw an escort as cargo. */
export function transported(group: ProjectedTroopGroup) {
  return isAirframe(group.typeId.replace(/-l[2-8]$/, '')) ? { ...group, truck: true } : group;
}

export function deckRepresentative(formation: readonly ArmyFormationGroup[]) {
  return boardingOrder(formation.filter(g=>!afloat(g.design.family))).at(-1);
}

export function boardingOrder(formation: readonly ArmyFormationGroup[]) {
  // Keep the relative order of equal designs, including their slot identities.
  // Reserve the visible top of the lift for a distinctive vehicle.
  function score(group: ArmyFormationGroup) {
    return (group.kind >= 9 && group.kind <= 12 ? -1 : isFoot(group.kind) ? 0
      : group.kind === 3 || group.kind === 13 ? 1 : group.kind === 17 ? 2 : 3) * 10 + group.design.level;
  }
  return formation.slice().sort((a, b) => score(a) - score(b));
}

export function lashCargo(poses: Float32Array, index: number, level: number, river?: RiverLeg) {
  poses.set([SUPPORT.cargo, STOW_X, transportSize(level).deck + .058, river ? 1 : 0,
    river?.first ?? 0, 0, 0, 0, river?.last ?? 0, 0, 0, 0], index * POSE_SIZE);
}

export interface Crossing {
  site: TransferSite;
  level: number;
  progress: number;
  duration: number;
  unloading: boolean;
  now: number;
}

export const LOOK_AHEAD = .46;
export const crossingLegSeconds = (c: Crossing) =>
  Math.max(.001,Math.min(LOOK_AHEAD,(1-c.progress)*c.duration/1000));
const later = (crossing: Crossing) => Math.min(1, crossing.progress + LOOK_AHEAD * 1000 / Math.max(1, crossing.duration));

export function writeGangway(records: Float32Array, index: number, crossing: Crossing) {
  const { site, level, progress, duration, unloading, now } = crossing;
  const { ramp, deck, shore } = boardingLane(site, level);
  const a = crossingClock(progress, duration, unloading);
  const b = crossingClock(later(crossing), duration, unloading);
  records.set([site.stage.x, site.stage.z, site.quay ? 1 : 2, ramp, shore, 1, deck, site.heading,
    site.berth.x, site.berth.z, now, a.open, b.open, site.length, site.waterLevel !== undefined ? 0 : unloading ? -1 : 1, site.apron ?? 0], 16 * index);
}

/** Return a nominal leg for the water solver. On rejoin a ship with no
 * previous observation is already moored. Never replay a stale approach. */
export function dockingLeg(crossing: Crossing, approach: GroundPose | undefined, width: number) {
  const { site, progress, duration, unloading } = crossing;
  const { berth } = site;
  const heading = site.heading + Math.PI * .5;
  if (site.sheltered) return { start:{...berth,heading}, end:{...berth,heading} };
  const arrival = approach && wrappedDistance(approach.x, approach.z, berth.x, berth.z, width) < 70 ? approach
    : { ...shorePoint(site, site.length + (unloading ? 0 : 7), unloading ? 0 : -14), heading };
  const dock = (t: number) => {
    const { arrival: docked, departure } = crossingClock(t, duration, unloading);
    const exit = shorePoint(site, site.length + departure * 9, departure * 23);
    return {
      x: exit.x + wrappedDeltaX(berth.x, arrival.x, width) * (1 - docked),
      z: exit.z + (arrival.z - berth.z) * (1 - docked),
      heading: heading + turnDelta(heading, arrival.heading) * (1 - docked) - .42 * departure,
    };
  };
  return { start: dock(progress), end: dock(later(crossing)) };
}

type Point = { x: number; z: number };
type HullLeg = {start: Point; end: Point};
export function fittedDock(crossing: Crossing, approach: GroundPose | undefined, width: number,
  fit: (leg: HullLeg, fallback: HullLeg, forward: Point) => HullLeg | null) {
  const { berth }=crossing.site;
  const { start, end }=dockingLeg(crossing,approach,width);
  if (crossing.site.sheltered) return {start,end};
  const fallback={start:berth,end:berth};
  const solved=fit({start,end},fallback,{x:Math.sin(start.heading),z:-Math.cos(start.heading)}) ?? fallback;
  return {start:{...solved.start,heading:start.heading},end:{...solved.end,heading:end.heading}};
}

/** Keep the lead attached to the solved ship all the way through docking,
 * even when a headland forced it off the nominal approach. */
export function mooredCargo(crossing: Crossing, vessel: ReturnType<typeof fittedDock>) {
  const {progress,duration,unloading}=crossing;
  return unloading && progress*duration < crossingClock(progress,duration,true).dock
    && (wrappedDistance(vessel.start.x,vessel.start.z,vessel.end.x,vessel.end.z,0)>.001 ||
      Math.abs(turnDelta(vessel.start.heading,vessel.end.heading))>.001);
}

export function passengerLeg(crossing: Crossing, queue: GroundPose, index: number, count: number,
  foot: boolean, phase: number, height: (x: number, z: number) => number,
  approach?: { motion: GroundMotion; key: string; width: number; group: ArmyFormationGroup; clear: ClearPose }) {
  const { site, level, progress, duration, unloading } = crossing;
  const sample = (t: number) => transferActor(site, queue, index, count, foot, t, duration, unloading, phase, level);
  const start = sample(progress), end = sample(later(crossing));
  // A freshly observed operation starts at its projected progress. For a
  // column already on screen keep its exact pose while making for the queue.
  if (!site.platform && !unloading && approach && start.onLand) {
    const {motion,key,width,group,clear}=approach;
    const previous=motion.current(key,crossing.now);
    const lane=boardingLane(site,level);
    const { begin }=passageWindow(index,count,foot,duration,unloading,lane.ramp);
    const remaining=(begin-progress*duration)/1000;
    if (previous && remaining>0 && wrappedDistance(previous.x,previous.z,queue.x,queue.z,width)<118) {
      const d=wrappedDistance(previous.x,previous.z,queue.x,queue.z,width);
      if (remaining>1.18) {
        const speed=Math.max(foot?4.6:6.4,Math.min(22,d*1.72/remaining));
        const leg=motion.follow(key,previous,start,crossing.now,width,speed,group.kind,clear,group.design);
        if(leg) { Object.assign(start,leg.start); Object.assign(end,leg.end); }
      } else {
        const f=Math.min(1,LOOK_AHEAD/remaining);
        Object.assign(start,previous);
        end.x=previous.x+wrappedDeltaX(previous.x,end.x,width)*f;
        end.z=previous.z+(end.z-previous.z)*f;
        end.heading=previous.heading+turnDelta(previous.heading,end.heading)*f;
      }
    }
  }
  const grade = (at: typeof start) => {
    if (site.platform || !at.onLand) return at.deck;
    const gate = shorePoint(site, -(site.apron ?? 0), 0);
    const approach = Math.min(1, Math.hypot(at.x - gate.x, at.z - gate.z) / 3.65);
    return at.deck + (Math.max(.7, height(at.x, at.z)) - at.deck) * approach;
  };
  const a = grade(start), b = grade(end);
  return { start, end, a, b, pose: [SUPPORT.ramp, site.berth.x, site.berth.z, 0,
    a, start.wave, start.drop, start.pitch, b, end.wave, end.drop, end.pitch] };
}

/** A small stores trolley works between the shore and the hatch. Reserve
 * the entire ramp for each unit and run complete round trips only in the
 * long gaps. Everything follows the server's phase, including on rejoin. */
export function dockShift(crossing: Crossing, passengers: readonly ArmyFormationGroup[]) {
  const { site, level, progress, duration, unloading, now } = crossing;
  if (duration<24_000 || !passengers.length) return;
  const { ramp, deck, shore } = boardingLane(site,level);
  if (ramp<5.4) return;
  const { elapsed, first, last }=crossingClock(progress,duration,unloading);
  let start=first+420, finish=last-750;
  for (let i=0;i<passengers.length;i++) {
    const w=passageWindow(i,passengers.length,isFoot(passengers[i].kind),duration,unloading,ramp);
    if(elapsed<w.begin)finish=Math.min(finish,w.begin-930);
    else start=Math.max(start,w.begin+w.duration+780);
  }
  if(elapsed<start || elapsed>=finish)return;
  const span=finish-start;
  const roundTrips=Math.floor(span/(6200+Math.max(3,ramp-2)*1090));
  if(!roundTrips)return;
  const phase=(elapsed-start)*roundTrips/span;
  const alpha=Math.min(1,(elapsed-start)/770,(finish-elapsed)/770);
  return [site.stage.x,site.stage.z,4,ramp,shore,alpha,deck,site.heading,
    site.berth.x,site.berth.z,now,phase-Math.floor(phase),1000*roundTrips/span,unloading?1:0,site.waterLevel !== undefined ? 1 : 0,0];
}
