import { wrappedDeltaX, wrappedDistance } from '../game/geometry';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import type { ArmyMotionSample } from './army-motion';
import { presentedArmyPosition } from './army-motion';
import { turnDelta } from './exchange-pose';
import { RUNWAY } from './scenery/airfields';
import { lotPoint, type FacilityLot } from './scenery/districts';

type Point = { x: number; z: number };
type Terrain = (x: number, z: number) => number;
export interface FlightPose extends Point {
  /** Absolute root height, including the raised apron or local terrain. */
  y: number;
  heading: number;
  pitch: number;
  bank: number;
  flying: number;
  size: number;
}

export interface FlightLeg {
  start: FlightPose;
  end: FlightPose;
  at: number;
  duration: number;
}

export interface FlightPlan {
  squadron?: string;
  /** Both clocks advance in seconds. Use the server clock only for formation
   * phase, never to age the last pose the player actually saw. */
  now: number;
  clock: number;
  width: number;
  center: ArmyMotionSample;
  airborne: boolean;
  mission?: string;
  holding: boolean;
  /** Time to the end of a disclosed leg. Never extrapolate the army from it. */
  eta?: number;
  bearing: number;
  speed?: number;
  phase: number;
  lot?: FacilityLot;
  terrain: Terrain;
  obstruction?: (x:number,z:number,radius:number,strip?:FacilityLot) => number;
  /** Neighboring squadrons share the apron. Order is independent of selection. */
  firstStand: number;
  stands: number;
}

type Stage = 'park' | 'departure' | 'cruise' | 'arrival';
interface Flyover { at: number; origin: FlightPose; bearing: number }
interface Track {
  squadron?: string;
  flyover?: Flyover;
  airborne: boolean;
  stage: Stage;
  since: number;
  leg: FlightLeg;
  strip?: Strip;
  hold: number;
}

interface Strip {
  origin: Point;
  lot?: FacilityLot;
  stand: number;
  size: number;
  ground: number;
  yaw: number;
}

const TAU = Math.PI * 2;
const HALF_PI = Math.PI * .5;
const LOOK_AHEAD = .46;
const APPROACH = 4;
const ROLL_OUT = 3.1;
const CLIMB_OUT = 6.8;
// Leave the narrow taxi lane clear before the next wing crosses the apron.
const spacing = 3.18;
const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function ease(a: number, b: number, s: number) {
  const t = clamp((s - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function tween(a: FlightPose, b: FlightPose, t: number, width = 0): FlightPose {
  return {
    x: a.x + wrappedDeltaX(a.x, b.x, width) * t,
    y: mix(a.y, b.y, t), z: mix(a.z, b.z, t),
    heading: a.heading + turnDelta(a.heading, b.heading) * t,
    pitch: mix(a.pitch, b.pitch, t), bank: mix(a.bank, b.bank, t),
    flying: mix(a.flying, b.flying, t), size: mix(a.size, b.size, t),
  };
}

export function visibleFlight(leg: FlightLeg, now: number): FlightPose {
  const pose = tween(leg.start, leg.end, clamp((now - leg.at) / leg.duration));
  if (Math.abs(pose.flying-leg.end.flying) < .0001) pose.flying = leg.end.flying;
  return pose;
}

function stripFor(p: FlightPlan, index: number, kind: number): Strip {
  const st = p.firstStand + index;
  const scale = p.lot?.scale ?? 1;
  const span = kind === 14 ? 10 : kind === 16 ? 15.8 : 12.5;
  // The outside two service circles are smaller than the three painted bays.
  const dense = p.stands > 5;
  const stand = dense ? (st + .5) * 47 / p.stands - 23.5 :
    ([-RUNWAY.spacing, 0, RUNWAY.spacing, 21.32, -21.32][st] ?? 0);
  const bay = dense ? 43 / p.stands : st >= 3 ? 6.58 : 9.18;
  return { origin: p.center, lot: p.lot, stand, yaw: p.lot?.yaw ?? 0,
    size: Math.min(kind === 14 ? .81 : .72, bay / span) * scale,
    ground: p.lot ? p.lot.elevation + scale * RUNWAY.y : .5 };
}

function runway(p: FlightPlan, strip: Strip, x: number, z: number, angle: number, lift = 0, pitch = 0): FlightPose {
  const point = strip.lot ? lotPoint(strip.lot, x, z) : { x: strip.origin.x + x, z: strip.origin.z + z };
  const raised = ease(0, 7, lift);
  const ground = strip.lot ? strip.ground : Math.max(.5, p.terrain(point.x, point.z));
  const y = lift > 0 ? Math.max(ground + lift, p.terrain(point.x, point.z) + 1.3 * raised) : ground;
  return { x: point.x, z: point.z, heading: strip.yaw + angle, y,
    pitch, flying: raised, bank: 0, size: mix(strip.size, 1, ease(.2, 10, lift)) };
}

/** Back-taxi to the threshold, turn onto the painted centerline and build
 * speed. The clearance, wheel animation and pitch are separate channels. */
function departure(p: FlightPlan, strip: Strip, t: number): FlightPose {
  const a = Math.PI, z = RUNWAY.z, x = strip.stand, start = -RUNWAY.threshold;
  if (t <= 0) return runway(p, strip, x, RUNWAY.parkingZ, a);
  if (t < .67) {
    const turn = ease(.14, .84, t);
    return runway(p, strip, x - Math.min(1.7, (x - start) * .5) * turn,
      mix(RUNWAY.parkingZ, 3.08, ease(-.01, .67, t)), a + HALF_PI * turn);
  }
  if (t < 1.96) {
    const angle = Math.PI * ease(1.32, 1.96, t);
    const stop = x - Math.min(1.7, (x - start) * .5) * ease(.14, .84, .67);
    return runway(p, strip, mix(stop, start, ease(.67, 1.32, t)) - 1.61 * Math.sin(angle),
      z - 1.61 * (1 + Math.cos(angle)), a + HALF_PI * ease(.14, .84, t) - angle);
  }
  const roll = clamp((t - 1.96) / 2.48, 0, 1.55);
  const distance = 4 * roll + 42 * roll * roll;
  const height = ease(2.94, 5.3, t) * 18;
  const pitch = ease(3.21, 3.78, t) * (1 - ease(4.52, 5.62, t)) * .231;
  return runway(p, strip, start + distance, z, HALF_PI, height, pitch);
}

/** Zero is the moment the campaign reports touchdown. The far end of this
 * path is the very same stand used by the next departure. */
function arrival(p: FlightPlan, strip: Strip, t: number): FlightPose {
  const x = strip.stand, z = RUNWAY.z;
  const touchdown = -RUNWAY.threshold + 10;
  if (t < 0) {
    const f = clamp(-t / 2.96);
    // Cross the threshold above the painted bars, then flare on the
    // runway. The trees at the edge of a short island site are full size.
    const x = touchdown - 53*f;
    let lift = 16*f*f;
    if (p.obstruction && strip.lot) {
      // Probe the whole approach. Keep the same glide profile between
      // network samples, even if the wing has just passed the tallest roof.
      for (let d=29;d<=56;d+=9) {
        const probe = lotPoint(strip.lot,-d,z);
        const floor = p.obstruction(probe.x,probe.z,7.8,strip.lot);
        lift = Math.max(lift, (floor+2.86-strip.ground) * ease(11, Math.max(19,d-17), -x));
      }
    }
    const pose = runway(p, strip, x, z, HALF_PI, lift,
      -.13 * ease(.12, .48, f) + .073 * ease(.02, .09, f) * (1 - ease(.14, .3, f))
        - .18 * ease(1,6,lift) * (1-ease(.19,.35,f)));
    pose.size = mix(strip.size,1,ease(21,46,-x));
    return pose;
  }
  // Peel off beside this stand. Driving every returning plane to the far
  // end first would send incoming aircraft through a queue on the apron.
  const exit = clamp(x+7,touchdown+4.9,20.8);
  const brake = .9 + .72 * (exit - touchdown) / (2 * RUNWAY.threshold);
  if (t < brake) {
    const phase = t / brake;
    return runway(p, strip, mix(touchdown, exit, 2 * phase - phase * phase), z, HALF_PI);
  }
  if (t < brake + .65) {
    const angle = Math.PI * ease(brake, brake+.65, t);
    return runway(p, strip, exit + 1.8 * Math.sin(angle), z - 1.8 * (1 - Math.cos(angle)), HALF_PI - angle);
  }
  // Tow backward the last few metres so the propellers face the runway.
  const back = ease(brake + 1, ROLL_OUT, t);
  return runway(p, strip, mix(exit,x,ease(brake+.65,brake+1.23,t)), mix(z-3.6,RUNWAY.parkingZ,back),
    -HALF_PI - HALF_PI * ease(brake+.83,brake+1.31,t));
}

/** The entire flight takes a single turn. Wingmen follow the tangent in a
 * shallow diamond. A slow campaign leg gets a short holding circuit around
 * its moving center, an accelerated leg stays in line with its course. */
function cruise(p: FlightPlan, index: number, ahead: number, hold: number): FlightPose {
  const center = presentedArmyPosition(p.center, ahead * 1000);
  const phase = TAU * (((p.clock + ahead) % 13.2) / 13.2 + p.phase);
  const radius = p.holding ? 28 : 19;
  const glide = (1 - hold) * Math.max(3, p.speed ?? 0);
  const orbit = TAU / 13.2 * radius * hold;
  const heading = Math.atan2(glide * Math.sin(p.bearing) - orbit * Math.sin(phase),
    glide * Math.cos(p.bearing) - orbit * Math.cos(phase));
  const side = index === 1 ? -13 : index === 2 ? 13 : 0;
  const back = index === 3 ? 23 : index === 0 ? 0 : 11.5;
  const x = center.x + Math.cos(phase) * radius * hold + Math.cos(heading) * side - Math.sin(heading) * back;
  const z = center.z + Math.sin(phase) * radius * hold + Math.sin(heading) * side + Math.cos(heading) * back;
  const strike = p.mission === 'attack' && p.eta !== undefined ? 1 - ease(.31, 4.1, p.eta - ahead) : 0;
  const height = 17 + (p.holding ? 2 : 0) + index * .83 + .54 * Math.sin(phase * 2 + index * .6) - 6.6 * strike;
  return { x, z, y: Math.max(.5, p.terrain(x,z), p.terrain(center.x, center.z)) + height,
    heading, pitch: .019 * Math.cos(phase * 2 + index * .6) - .136 * strike,
    bank: hold * .78, flying: 1, size: 1 };
}

// Tangent handles prevent the end of the acceleration curve from running
// past a slow-moving formation and then pulling the aircraft backward.
function join(a: FlightPose, b: FlightPose, phase: number, width: number) {
  const t = clamp(phase), s = 1 - t;
  const pose = tween(a,b,t*t*(3-2*t),width);
  const along = wrappedDeltaX(a.x,b.x,width) * Math.sin(a.heading) - (b.z-a.z) * Math.cos(a.heading);
  const bend = (1 - ease(-12, 24, along)) * s*t*48;
  const leave = 3 * s*s*t * 22, enter = 3 * t*t*s * 9;
  pose.x += leave*Math.sin(a.heading) - enter*Math.sin(b.heading) + bend*Math.cos(a.heading);
  pose.z += enter*Math.cos(b.heading) - leave*Math.cos(a.heading) + bend*Math.sin(a.heading);
  return pose;
}

function sample(p: FlightPlan, track: Pick<Track,'stage'|'since'|'strip'|'hold'>, index: number, ahead: number): FlightPose {
  const t = p.now + ahead - track.since;
  const strip = track.strip;
  if (strip) {
    if (track.stage === 'park') return departure(p, strip, 0);
    if (track.stage === 'arrival') {
      const touch = t - index * spacing;
      const landing = arrival(p, strip, touch);
      if (touch >= -2) return landing;
      return join(cruise(p, index, ahead, track.hold), arrival(p,strip,-2),
        (touch+APPROACH)/(APPROACH-2),p.width);
    }
    if (track.stage === 'departure') {
      const push = t - index * spacing;
      const taxi = departure(p, strip, push);
      if (push < 4.07) return taxi;
      const merge = join(departure(p,strip,4.07), cruise(p, index, ahead, track.hold),
        (push-4.07)/(CLIMB_OUT-4.07),p.width);
      merge.flying = Math.max(merge.flying, taxi.flying);
      return merge;
    }
  }
  return cruise(p, index, ahead, track.hold);
}

export class FlightMotion {
  private readonly tracks = new Map<string, Track>();

  /** An observed exchange arrives on the same update which can already
   * carry a return order. Continue through the scene before banking home. */
  onPass(id: string, goal: Point, now: number, width: number) {
    for(const track of this.tracks.values()){
      if(track.squadron!==id || !track.airborne || track.stage!=='cruise')continue;
      if(track.flyover && now-track.flyover.at<1.6)continue;
      const origin=visibleFlight(track.leg,now);
      const dx=wrappedDeltaX(origin.x,goal.x,width), dz=goal.z-origin.z;
      const d=Math.hypot(dx,dz);
      if(d>68 || origin.flying<.6)continue;
      const turn=d>3?turnDelta(origin.heading,Math.atan2(dx,-dz)):0;
      track.flyover={ at:now,origin,bearing:origin.heading+clamp(turn,-.78,.78) };
    }
  }

  /** Re-root every leg at the last interpolated sample. A change of orders or
   * an early packet cannot replay takeoff or discard an in-progress turn. */
  follow(key: string, index: number, kind: number, p: FlightPlan): FlightLeg {
    let old = this.tracks.get(key);
    if (old && (p.now < old.leg.at || p.now - old.leg.at > 2.1 ||
        wrappedDistance(p.center.x,p.center.z,old.leg.end.x,old.leg.end.z,p.width) > 160)) old = undefined;
    const dt = old ? p.now - old.leg.at : 0;
    const returning = p.mission === 'transfer' || p.mission === 'divert' || p.mission === 'return';
    const slow = p.speed === undefined ? 1 : 1 - ease(1.6, 6, p.speed);
    const circuit = p.airborne && p.holding ? 1 : slow * (p.mission === 'attack' ? ease(2, 7, p.eta ?? 8) : 1);
    const hold = old ? mix(old.hold, circuit, 1 - Math.exp(-dt * 2.7)) : circuit;
    let stage: Stage = old?.stage ?? (p.airborne ? 'cruise' : 'park');
    let since = old?.since ?? p.now;
    let strip = old?.strip;
    if (!p.airborne) {
      strip = stripFor(p, index, kind);
      if (old?.airborne) {
        since = stage === 'arrival' ? clamp(since, p.now - 1.2, p.now) : p.now + 2.75;
        stage = 'arrival';
      }
      if (stage !== 'arrival' || p.now - since > ROLL_OUT + index * spacing) stage = 'park';
    } else if (returning && p.eta !== undefined && p.eta <= APPROACH && p.lot) {
      // Only a disclosed destination can start a final approach in advance.
      strip = stripFor(p, index, kind);
      since = p.now + p.eta;
      stage = 'arrival';
    } else if (old && !old.airborne && old.stage === 'park') {
      stage = 'departure';
      since = p.now;
    } else if (stage !== 'departure' || p.now - since > CLIMB_OUT + index * spacing) {
      stage = 'cruise';
      strip = undefined;
    }
    const path = { stage, since, strip, hold };
    const start = old ? visibleFlight(old.leg, p.now) : sample(p, path, index, 0);
    if (!old && p.obstruction && start.flying>.82 && stage==='cruise') {
      start.y=Math.max(start.y,p.obstruction(start.x,start.z,7)+2.55);
    }
    // Keep shader interpolation on one copy of the world at the date line.
    start.x = p.center.x + wrappedDeltaX(p.center.x, start.x, p.width);
    // Finish the final glide on the declared touchdown beat. Restarting a
    // fixed-length leg every packet would leave the wheels easing toward the
    // asphalt even while the aircraft was turning off the runway.
    const untilTouch = stage==='arrival' ? since+index*spacing-p.now : 0;
    const duration = untilTouch>.001 ? Math.min(untilTouch,LOOK_AHEAD) : LOOK_AHEAD;
    let goal = sample(p, path, index, duration);
    const flyover = stage==='cruise' && old?.flyover && p.now-old.flyover.at<2.9 ? old.flyover : undefined;
    if(flyover){
      const {origin,bearing}=flyover;
      const t=p.now+LOOK_AHEAD-flyover.at;
      const run=Math.min(1.46,t);
      const x=origin.x+Math.sin(bearing)*run*13.4;
      const z=origin.z-Math.cos(bearing)*run*13.4;
      const flare=ease(.52,1.6,t);
      const flight={ ...origin,x,z,heading:bearing,bank:turnDelta(origin.heading,bearing)*.84*(1-flare),
        y: Math.max(p.terrain(x,z)+8.7,origin.y - 2*ease(0,.67,t) + 4.65*flare),pitch:mix(-.12,.24,flare) };
      goal=t<1.46?flight:join(flight,goal,(t-1.46)/1.44,p.width);
    }
    // Account for obstacles along the actual leg, including a diversion
    // in the middle of a bank. Only use scenery the player can already see.
    // Keep checking the swept wings until the end of the leg is over
    // the graded approach. A wide airframe can still clip the last row
    // of trees while turning into a short runway.
    const rolling = stage === 'arrival' && p.now + duration - since - index * spacing >= -1.52;
    if (p.obstruction && goal.flying > .29 && !rolling) {
      const dx=wrappedDeltaX(start.x,goal.x,p.width), dz=goal.z-start.z;
      const r=goal.size*(kind===14?4.6:6.8)+2.48;
      const height=p.obstruction(goal.x,goal.z,r,strip?.lot);
      const middle=p.obstruction(start.x+dx*.5,start.z+dz*.5,r,strip?.lot);
      const cover=Math.max(height,middle)+3.42;
      const weight=stage==='departure' ? ease(3.29,3.98,p.now+LOOK_AHEAD-since-index*spacing) : 1;
      goal.y=Math.max(goal.y,mix(goal.y,cover,weight));
    }
    const dx = wrappedDeltaX(start.x, goal.x, p.width), dz = goal.z - start.z;
    const distance = Math.hypot(dx, dz);
    const speed = Math.max(31, (p.speed ?? 0) * 1.5);
    const end = tween(start, goal, Math.min(1, speed * duration / Math.max(distance,.001)), p.width);
    // Finish the gear transition exactly. Otherwise a final subpixel
    // residual would keep both skinning clips active for an entire flight.
    if (Math.abs(end.flying-goal.flying) < .001) end.flying = goal.flying;
    let heading = goal.heading;
    const joining = (flyover && p.now-flyover.at>1.3) || stage === 'departure' && p.now - since - index * spacing > 4 ||
      stage === 'arrival' && p.now - since - index * spacing < -2;
    if ((joining || distance > 12) && goal.flying > .75 && distance > .6) {
      const along = Math.atan2(dx,-dz);
      // The tangent has very little meaning when two orders reverse close
      // together. Ease back to the formation bearing as the gap closes.
      heading += turnDelta(heading, along) * ease(.6, 4, distance);
    }
    const delta = clamp(turnDelta(start.heading, heading), -1.74, 1.74);
    end.heading = start.heading + delta;
    const bank = Math.abs(delta) > .27 ? clamp(delta * 1.57,-1,1) : end.bank;
    end.bank = mix(start.bank, bank, .71) * end.flying;
    const leg = { start, end, at: p.now, duration };
    this.tracks.set(key, { airborne: p.airborne, squadron: p.squadron, flyover, ...path, leg });
    return leg;
  }

  retain(active: ReadonlySet<string>) {
    for (const id of this.tracks.keys()) if (!active.has(id)) this.tracks.delete(id);
  }

  clear() { this.tracks.clear(); }
}

export function writeFlightPose(buffer: Float32Array, index: number, leg: FlightLeg): void {
  const a = leg.start, b = leg.end;
  buffer.set([SUPPORT.flight, a.size, b.size, 0, a.y, a.flying, a.bank, a.pitch,
    b.y, b.flying, b.bank, b.pitch], index * POSE_SIZE);
}
