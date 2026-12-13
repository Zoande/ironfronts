import { STOW_X, transportSize } from '../../unit-art/collection/berths';
import { afloat, isAirframe } from '../../unit-art/collection/catalog';
import { wrappedDeltaX, wrappedDistance } from '../game/geometry';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import type { ArmyFormationGroup, ProjectedTroopGroup } from './army-map-presentation';
import { isFoot } from './engagement-motion';
import { turnDelta } from './exchange-pose';
import type { GroundPose } from './ground-clearance';
import { boardingLane, crossingClock, shorePoint, transferActor, type TransferSite } from './shore-transfer';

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

export function lashCargo(poses: Float32Array, index: number, level: number) {
  poses.set([SUPPORT.cargo, STOW_X, transportSize(level).deck + .058, 0,
    0, 0, 0, 0, 0, 0, 0, 0], index * POSE_SIZE);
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
const later = (crossing: Crossing) => Math.min(1, crossing.progress + LOOK_AHEAD * 1000 / Math.max(1, crossing.duration));

export function writeGangway(records: Float32Array, index: number, crossing: Crossing) {
  const { site, level, progress, duration, unloading, now } = crossing;
  const { ramp, deck, shore } = boardingLane(site, level);
  const a = crossingClock(progress, duration, unloading);
  const b = crossingClock(later(crossing), duration, unloading);
  records.set([site.stage.x, site.stage.z, site.quay ? 1 : 2, ramp, shore, 1, deck, site.heading,
    site.berth.x, site.berth.z, now, a.open, b.open, site.length, unloading ? -1 : 1, site.apron ?? 0], 16 * index);
}

/** Return a nominal leg for the water solver. On rejoin a ship with no
 * previous observation is already moored. Never replay a stale approach. */
export function dockingLeg(crossing: Crossing, approach: GroundPose | undefined, width: number) {
  const { site, progress, duration, unloading } = crossing;
  const { berth } = site;
  const heading = site.heading + Math.PI * .5;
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

export function passengerLeg(crossing: Crossing, queue: GroundPose, index: number, count: number,
  foot: boolean, phase: number, height: (x: number, z: number) => number) {
  const { site, level, progress, duration, unloading } = crossing;
  const sample = (t: number) => transferActor(site, queue, index, count, foot, t, duration, unloading, phase, level);
  const start = sample(progress), end = sample(later(crossing));
  const grade = (at: typeof start) => {
    if (!at.onLand) return at.deck;
    const gate = shorePoint(site, -(site.apron ?? 0), 0);
    const approach = Math.min(1, Math.hypot(at.x - gate.x, at.z - gate.z) / 3.65);
    return at.deck + (Math.max(.7, height(at.x, at.z)) - at.deck) * approach;
  };
  const a = grade(start), b = grade(end);
  return { start, end, a, b, pose: [SUPPORT.ramp, site.berth.x, site.berth.z, 0,
    a, start.wave, start.drop, start.pitch, b, end.wave, end.drop, end.pitch] };
}
