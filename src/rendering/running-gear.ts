import axles from '../../unit-art/collection/axles.json';
import { collection, type Design } from '../../unit-art/collection/catalog';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import { TROOP_MODEL_SCALE } from '../shaders/land-animation-constants';

type Size = readonly [halfWidth: number, halfLength: number];
interface Bounds { body: Size; wheels: Size; parked: Size }
const dimensions = new Map<number,Bounds>();

// Always use the same bounds, even while the detail mesh is still in flight.
for (const design of collection) {
  const values = axles[design.id as keyof typeof axles];
  if (!values) continue;
  const extent = (i: number, pad = 0): Size => [
    values[i] * TROOP_MODEL_SCALE + pad, values[i+1] * TROOP_MODEL_SCALE + pad,
  ];
  const body = extent(0,.14);
  dimensions.set(design.index, {body, wheels: extent(2), parked: values.length>4 ? extent(4,.14) : body});
}

export function runningGear(design?: Design) {
  return design && dimensions.get(design.index);
}

type Tilt = [roll: number, pitch: number, rise?: number];
interface Seat { a: Tilt; b: Tilt; start: number; duration: number }

/** Continue from the wheel plane that was actually on screen. Grade and
 * the subtle shift onto the outside wheels share the actor's travel time. */
export class Suspension {
  private seats = new Map<string,Seat>();
  write(poses: Float32Array, index: number, key: string, design: Design, at: number, duration: number,
    moving: boolean, start: number, end: number, a: Tilt, b: Tilt) {
    const bounds = runningGear(design);
    if (!bounds) return;
    const size = moving ? bounds.body : bounds.parked;
    const old = this.seats.get(key);
    const turn = Math.atan2(Math.sin(end-start), Math.cos(end-start));
    if (moving) b[0] += .046 * Math.sin(turn);
    if (old && at >= old.start && at-old.start < 1.55) {
      const t = Math.min(1, (at-old.start)/Math.max(.001,old.duration));
      const channel = (k: number) => (old.a[k] ?? 0)*(1-t)+(old.b[k] ?? 0)*t;
      a = [channel(0),channel(1),channel(2)];
    }
    this.seats.set(key,{a,b,start:at,duration});
    poses.set([SUPPORT.chassis,size[0],size[1],0, a[0],a[1],a[2]??0,0, b[0],b[1],b[2]??0,0],index*POSE_SIZE);
  }
  retain(active: ReadonlySet<string>) {
    for(const key of this.seats.keys()) if(!active.has(key)) this.seats.delete(key);
  }
  clear() { this.seats.clear(); }
}
