import { wrappedDeltaX } from '../game/geometry';
import type { RiverChannels, RiverLeg } from './river-channels';
import type { WorldManifest } from './types';

type Point = { x: number; z: number };
export interface NavalModelLeg {
  start: Point;
  end: Point;
  river?: RiverLeg;
}

/** Places visual hulls over water using the same shoreline raster as WebGPU. */
export class NavalModelWater {
  private readonly pixelWidth: number;
  private readonly pixelHeight: number;
  private readonly edgePadding: number;

  constructor(
    private readonly world: WorldManifest['world'],
    private readonly field: WorldManifest['fields']['coast'],
    private readonly coast: Uint8Array,
    readonly channels?: RiverChannels,
  ) {
    this.pixelWidth = world.width / field.width;
    this.pixelHeight = world.height / field.height;
    // The shader bilinearly filters the raster, so allow one shoreline texel beyond the hull.
    this.edgePadding = Math.max(this.pixelWidth, this.pixelHeight);
  }

  fitsHull(x:number,z:number,radius:number):boolean {
    return this.clear({x,z},{x,z},radius+this.edgePadding);
  }

  /** A vessel tied broadside can enter narrower water than a rotating
   * one. Check each land cell against the full footprint of the longest
   * and widest transport, including half a texel for filtered edges. */
  fitsMooring(x: number, z: number, seaward: number): boolean {
    const { pixelWidth: pw, pixelHeight: ph, field, world } = this;
    const c = Math.cos(seaward), s = Math.sin(seaward);
    const length = 13.85, beam = 3.46;
    const rx = length * Math.abs(c) + beam * Math.abs(s) + pw * .5;
    const rz = length * Math.abs(s) + beam * Math.abs(c) + ph * .5;
    if (z < rz || z + rz >= world.height || (!world.wrapX && (x < rx || x + rx >= world.width))) return false;
    const a = length + pw * Math.abs(c) + ph * Math.abs(s);
    const b = beam + pw * Math.abs(s) + ph * Math.abs(c);
    const right = Math.floor((x + rx) / pw), bottom = Math.floor((z + rz) / ph);
    for (let j = Math.floor((z-rz)/ph); j <= bottom; j++) {
      for (let i = Math.floor((x-rx)/pw); i <= right; i++) {
        const col = ((i % field.width) + field.width) % field.width;
        if (this.coast[2*(j*field.width + col)] < 128) continue;
        const dx = (i+.5)*pw - x, dz = (j+.5)*ph - z;
        if (Math.abs(dx*c + dz*s) <= a && Math.abs(dx*s - dz*c) <= b) return false;
      }
    }
    return true;
  }

  place(preferred: NavalModelLeg, anchor: NavalModelLeg, forward: Point, hullRadius: number): NavalModelLeg | null {
    const clearance = hullRadius + this.edgePadding;
    if (this.channels && !this.clear(anchor.start, anchor.start, clearance)) {
      const river = this.channels.place(preferred, anchor, forward);
      if (river) return river;
    }
    const start = this.fit(preferred.start, anchor.start, forward, clearance);
    if (!start) return null;
    const end = this.fit(preferred.end, anchor.end, forward, clearance);
    if (!end) return { start, end: start };
    if (this.world.wrapX) end.x = start.x + wrappedDeltaX(start.x, end.x, this.world.width);
    if (this.clear(start, end, clearance)) return { start, end };

    // The renderer interpolates in a straight line. Limit the sweep if two
    // safe positions lie on different sides of a headland.
    const dx = end.x - start.x, dz = end.z - start.z;
    const steps = Math.ceil(Math.hypot(dx, dz) / Math.max(4, hullRadius / 2));
    let safe = start;
    for (let step = 1; step <= steps; step++) {
      const next = { x: start.x + dx * step / steps, z: start.z + dz * step / steps };
      if (!this.clear(safe, next, clearance)) break;
      safe = next;
    }
    return { start, end: safe };
  }

  private fit(preferred: Point, anchor: Point, forward: Point, clearance: number): Point | null {
    if (this.clear(preferred, preferred, clearance)) return { ...preferred };
    const step = Math.max(4, clearance / 2);
    const setback = Math.hypot(preferred.x - anchor.x, preferred.z - anchor.z) + clearance * 2;
    for (let distance = step; distance <= setback; distance += step) {
      const behind = { x: preferred.x - forward.x * distance, z: preferred.z - forward.z * distance };
      if (this.clear(behind, behind, clearance)) return behind;
    }
    if (this.clear(anchor, anchor, clearance)) return { ...anchor };

    // A ship can be parallel to the shore or facing out to sea. Search around
    // the fleet center if backing up kept it against the bank.
    const stern = Math.atan2(-forward.z, -forward.x);
    for (let distance = step; distance <= clearance * 4; distance += step) {
      for (let direction = 0; direction < 8; direction++) {
        const angle = stern + direction * Math.PI / 4;
        const candidate = { x: anchor.x + Math.cos(angle) * distance, z: anchor.z + Math.sin(angle) * distance };
        if (this.clear(candidate, candidate, clearance)) return candidate;
      }
    }
    return null;
  }

  private clear(start: Point, end: Point, clearance: number): boolean {
    const { width, height } = this.field;
    const top = Math.floor((Math.min(start.z, end.z) - clearance) / this.pixelHeight);
    const bottom = Math.floor((Math.max(start.z, end.z) + clearance) / this.pixelHeight);
    if (top < 0 || bottom >= height) return false;
    const left = Math.floor((Math.min(start.x, end.x) - clearance) / this.pixelWidth);
    const right = Math.floor((Math.max(start.x, end.x) + clearance) / this.pixelWidth);
    if (!this.world.wrapX && (left < 0 || right >= width)) return false;
    const first = ((left % width) + width) % width;
    const columns = Math.min(width, right - left + 1);
    for (let y = top; y <= bottom; y++) {
      const row = y * width;
      for (let offset = 0; offset < columns; offset++) {
        const x = first + offset;
        const cell = row + (x < width ? x : x - width);
        if (this.coast[cell * 2] >= 128) return false;
      }
    }
    return true;
  }
}
