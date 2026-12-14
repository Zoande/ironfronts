import { STRUCTURES, TOWN_MESHES } from '../../../unit-art/scene/catalog';
import type { WorldManifest } from '../types';
import { type CampaignDistricts, lotPoint, operatingTier } from './districts';
import { facilityMesh } from './facilities';
import { type Flue, TAU } from './kit';
import { townMesh } from './town';

// Roof stamps project height along the building's own negative Z axis.
export const BLOCK_PITCH = 1.188;
const STEPS = 18;
const STREAMS = 20;
const FLOCKS = 3;
const BIRDS = 5;
export const LIFE_STRIDE = 8;
const band = 196;
const limit = (x: number) => Math.min(1, Math.max(0, x));
const fraction = (v: number) => v - Math.floor(v);

interface Source extends Flue {
  building: number;
  seed: number;
  mill: boolean;
  yaw?: number;
  flatX?: number;
  flatZ?: number;
}
interface Candidate { source: Source; x: number; score: number; opacity: number }
interface View {
  revision: number;
  distance: number;
  position: ArrayLike<number>;
  target: ArrayLike<number>;
}

const townFlues = new Map<number, readonly Flue[]>();
const facilityFlues = new Map<string, readonly Flue[]>();

/** One shared simulation for both projections. No lifetime queues, so a
 * camera cut or newly disclosed district never starts a synchronized puff. */
export class TownLife {
  readonly records = new Float32Array(LIFE_STRIDE * (STEPS * STREAMS + BIRDS * FLOCKS));
  puffs = 0;
  birds = 0;
  private bands = new Map<number,Source[]>();
  private facilities: Source[] = [];
  private local: Candidate[] = [];
  private version = -1;
  private view = -1;
  private quality = -1;

  constructor(
    private readonly world: WorldManifest['world'],
    buildings: Float32Array, grounded: Float32Array,
    private readonly districts?: CampaignDistricts,
  ) {
    for (let i = 0; i < buildings.length; i += 8) {
      const index = buildings[i+7], mesh = TOWN_MESHES[index];
      const yaw = grounded[i+5], region = Math.floor(grounded[i+6]);
      const seed = fraction(grounded[i+6] * 13.103 + grounded[i] * .041);
      const x = grounded[i], z = grounded[i+1], y = grounded[i+7];
      const building = i / 8;
      if (mesh === 'quay' || mesh === 'wharf') {
        this.add({ x, z, y, seed, yaw, building, mill: false, radius: 0 });
        continue;
      }
      const mill = mesh === 'mill';
      if (!mesh || (!mill && seed > (region === 2 ? .34 : region === 0 ? .208 : .146))) continue;
      if (!townFlues.has(index)) townFlues.set(index, townMesh(mesh, 1).flues);
      const [width, height, depth] = STRUCTURES[mesh];
      for (const flue of townFlues.get(index)!) {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        const scale = grounded[i+2] / width;
        const u = flue.x * scale, v = flue.z * grounded[i+4] / depth;
        const projected = (flue.z - flue.y / Math.tan(BLOCK_PITCH)) * scale - v;
        this.add({ x: x + u*c - v*s, y: y + flue.y * grounded[i+3] / height, z: z + u*s + v*c,
          flatX: -s * projected, flatZ: c * projected,
          radius: flue.radius * scale, building, mill, seed: fraction(seed * 5.231) });
      }
    }
  }

  private add(source: Source) {
    const key = Math.floor(source.z / band);
    if (!this.bands.has(key)) this.bands.set(key, []);
    this.bands.get(key)!.push(source);
  }

  /** Only the completed, currently projected facilities are eligible.
   * In particular, hiding a plot also hides its civilian chimney. */
  private updateFactories() {
    this.facilities.length = 0;
    for (const lot of this.districts!.lots) {
      const tier = operatingTier(lot);
      if (!tier) continue;
      if (lot.type === 'shipyard') {
        this.facilities.push({ ...lotPoint(lot, 0, 3), yaw: lot.yaw, building: -1, mill: false,
          radius: 0, seed: fraction(lot.style + lot.rect.x * .041) });
        continue;
      }
      if (!['industry','tankPlant','ordnance'].includes(lot.type)) continue;
      const key = lot.type + tier;
      if (!facilityFlues.has(key)) facilityFlues.set(key, facilityMesh({ type: lot.type, tier, stage: 0 }, 1).flues);
      for (const flue of facilityFlues.get(key)!) {
        const position = lotPoint(lot, flue.x, flue.z, flue.y);
        const shift = lot.scale * flue.y / Math.tan(BLOCK_PITCH);
        this.facilities.push({ ...position, flatX: lot.rect.s * shift, flatZ: -lot.rect.c * shift, building: -1, mill: true, radius: flue.radius * lot.scale,
          seed: fraction(position.x*.398 + position.z*.722) });
      }
    }
  }

  private select(camera: View, quality: number, visible: (x: number, z: number, r: number) => boolean) {
    const revision = this.districts?.revision ?? 0;
    if (revision === this.version && this.view === camera.revision && quality === this.quality) return;
    if (revision !== this.version && this.districts) this.updateFactories();
    this.version = revision;
    this.view = camera.revision;
    this.quality = quality;
    this.local.length = 0;
    const { width, wrapX } = this.world;
    const [eyeX, eyeY, eyeZ] = Array.from(camera.position);
    const consider = (source: Source) => {
      if (source.building >= 0 && this.districts?.hidden.buildings[source.building]) return;
      const x = source.x + (wrapX ? width * Math.round((camera.target[0]-source.x) / width) : 0);
      const range = (source.mill ? 407 : source.yaw === undefined ? 243 : 181) * quality;
      if (Math.abs(x-eyeX) > range || Math.abs(eyeZ-source.z) > range) return;
      const d = Math.hypot(x - eyeX, source.z - eyeZ, source.y - eyeY);
      if (d >= range || !visible(source.x, source.z, source.yaw !== undefined ? 48 : 25)) return;
      const focus = Math.hypot(x - camera.target[0],source.z - camera.target[2]);
      this.local.push({ source, x, score: (d*.42 + focus) / range, opacity: limit((1 - d / range) * 3.42) });
    };
    const reach = 410 * quality;
    for (let row = Math.floor((eyeZ-reach)/band); row <= Math.floor((eyeZ+reach)/band); row++) {
      this.bands.get(row)?.forEach(consider);
    }
    this.facilities.forEach(consider);
    this.local.sort((a,b) => a.score - b.score);
  }

  sample(camera: View, quality: number, visible: (x: number, z: number, r: number) => boolean,
    time: number, rain: number, daylight: number, flat = false) {
    this.birds = this.puffs = 0;
    if (camera.distance > 535 * quality) return;
    this.select(camera, quality, visible);
    for (const item of this.local) {
      if (item.source.yaw !== undefined) continue;
      this.stack(item, time, rain, flat);
      if (this.puffs >= STREAMS * STEPS) break;
    }
    if (daylight > .02) for (const item of this.local) {
      if (item.source.yaw === undefined) continue;
      this.flock(item, time, daylight * (1 - .86 * rain));
      if (this.birds >= FLOCKS * BIRDS) break;
    }
  }

  private stack({ source, x, opacity }: Candidate, time: number, rain: number, flat: boolean) {
    const { z, y, seed, radius, mill } = source;
    const phase = seed * TAU;
    const life = (mill ? 5.09 : 3.77) * (.93 + seed * .164);
    const size = mill ? 1.6 : .858;
    const k = TAU * Math.round(this.world.width * .013 / TAU) / this.world.width;
    const cycles = (time / life + seed) * STEPS;
    const a = this.records;
    for (let j = 0; j < STEPS; j++) {
      // Work from the youngest section at the lip to the oldest, which
      // remembers the wind at emission. Faster rise while the air is hot.
      const age = (fraction(cycles) + j) / STEPS;
      const birth = time - age*life;
      const gust = .9 + .1 * Math.sin(birth*1.3 + k*x + .052*z);
      const drift = age * (age + .31) * 4.37 * size * (1 + 1.1 * rain) * gust;
      const sway = Math.sin(birth*3.1 + phase)*age*.51*size;
      const swirl = Math.sin(birth*4.32 + phase)*.132;
      const lift = age * (6.2 - 2.4*age + swirl) * size;
      const i = this.puffs++ * LIFE_STRIDE;
      a[i] = x + drift*.94 - sway*.34 + (flat ? source.flatX ?? 0 : 0);
      a[i+1] = y + lift;
      a[i+2] = z + drift*.34 + sway*.94 + (flat ? source.flatZ ?? 0 : 0);
      a[i+3] = radius * 1.39 + size * (.173 + age * (1.71 + swirl));
      a[i+4] = age;
      a[i+5] = opacity * ((mill ? .445 : .269) + swirl) * (1-age) ** 1.72 * limit(age * 56);
      a[i+6] = fraction(birth * 1.321 + seed);
      a[i+7] = Number(mill);
    }
  }

  private flock({ source, x, opacity }: Candidate, time: number, light: number) {
    const { seed, y, z } = source;
    const heading = source.yaw!, c = Math.cos(heading), s = Math.sin(heading);
    const a = this.records;
    for (let j = 0; j < BIRDS; j++) {
      const phase = TAU * fraction(seed + j * .618);
      const turn = time * (.29 + .058 * Math.cos(phase)) + phase;
      const radius = 11 + 3.14*Math.sin(phase);
      const u = Math.cos(turn)*radius, v = Math.sin(turn)*radius*.73 + 17;
      const i = (this.puffs + this.birds++) * LIFE_STRIDE;
      a[i] = x + u*c - v*s;
      a[i+1] = y + 9.1 + 1.3*Math.sin(turn*1.83 + phase) + j*.86;
      a[i+2] = z + v*c + u*s;
      a[i+3] = .83 + .143*Math.sin(phase);
      a[i+4] = heading + Math.atan2(.73*Math.cos(turn),-Math.sin(turn));
      a[i+5] = opacity * light;
      a[i+6] = .11 + .66 * Math.cos(time*16.3 + phase) * limit(2*Math.sin(turn*4.73+phase));
      a[i+7] = 2;
    }
  }
}
