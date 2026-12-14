/**
 * Event-driven, fixed-capacity pool for world-space combat visuals.
 *
 * Pure data + arithmetic — no GPU, no DOM — so the lifecycle is unit-testable.
 * The renderer owns one instanced quad layer and asks the pool for a packed
 * buffer each frame via `collect()`; the pool never allocates per frame once
 * constructed (the packed buffer is reused in place).
 *
 * Two populations share the layer:
 *  - transient bursts (muzzle flash, tracer, impact, dust, smoke, explosion,
 *    target flash) held in a ring buffer and aged out by lifetime;
 *  - one persistent marker per active battle (crossed weapons + pulse),
 *    refreshed while the battle lives and dropped when it ends.
 *
 * Combat audio pairs with the same events but is the caller's job (near-camera
 * only) — see main.ts.
 */

export const EFFECT_KIND = {
  muzzleFlash: 0,
  tracer: 1,
  projectile: 2,
  impact: 3,
  dust: 4,
  smoke: 5,
  explosion: 6,
  targetFlash: 7,
  battleMarker: 8,
  debris: 9,
  splash: 10,
  ripple: 11,
  falling: 12,
  vapor: 13,
  ash: 14,
  hitCue: 15,
} as const;
export type EffectKind = (typeof EFFECT_KIND)[keyof typeof EFFECT_KIND];

/** Packed instance: x, z, kind, age, seed, scale, intensity, direction, height, travel, arc, worldSize. */
export const EFFECT_STRIDE = 12;

const DEFAULT_LIFETIME_MS: Record<number, number> = {
  [EFFECT_KIND.muzzleFlash]: 140,
  [EFFECT_KIND.tracer]: 260,
  [EFFECT_KIND.projectile]: 900,
  [EFFECT_KIND.impact]: 380,
  [EFFECT_KIND.dust]: 1_400,
  [EFFECT_KIND.smoke]: 2_600,
  [EFFECT_KIND.explosion]: 720,
  [EFFECT_KIND.targetFlash]: 520,
  [EFFECT_KIND.battleMarker]: Number.POSITIVE_INFINITY,
  [EFFECT_KIND.debris]: 900,
  [EFFECT_KIND.splash]: 650,
  [EFFECT_KIND.ripple]: 1250,
  [EFFECT_KIND.falling]: 860,
  [EFFECT_KIND.vapor]: 780,
  [EFFECT_KIND.ash]: 5700,
  [EFFECT_KIND.hitCue]: 580,
};

interface Transient {
  kind: number;
  x: number;
  z: number;
  birth: number;
  lifetime: number;
  seed: number;
  scale: number;
  intensity: number;
  dir: number;
  height: number;
  travel: number;
  arc: number;
  worldSize: number;
}

interface BattleMarker {
  x: number;
  z: number;
  intensity: number;
  seed: number;
  /** Compass direction of the attack, radians (0 = +x). NaN = unknown. */
  dir: number;
}

export interface SpawnOptions {
  scale?: number;
  intensity?: number;
  seed?: number;
  lifetimeMs?: number;
  /** Attack / travel direction in radians; used by tracers and projectiles. */
  dir?: number;
  now?: number;
  height?: number;
  travel?: number;
  arc?: number;
  worldSize?: number;
}

export interface CollectResult {
  readonly floats: Float32Array;
  readonly count: number;
}

export class CombatEffectPool {
  readonly capacity: number;
  private readonly ring: Transient[] = [];
  private ringHead = 0;
  private readonly battles = new Map<string, BattleMarker>();
  private readonly packed: Float32Array;
  private rngState = 0x9e3779b9;

  constructor(capacity = 256) {
    this.capacity = Math.max(16, capacity);
    this.packed = new Float32Array(this.capacity * EFFECT_STRIDE);
  }

  private random(): number {
    // xorshift32 — deterministic, no allocation.
    let x = this.rngState;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0xffffffff;
  }

  /** Queue one transient effect. Overwrites the oldest slot when full. */
  spawn(kind: EffectKind, x: number, z: number, options: SpawnOptions = {}): void {
    if (kind === EFFECT_KIND.battleMarker) return; // markers go through setBattle
    const now = options.now ?? Date.now();
    const record: Transient = {
      kind,
      x,
      z,
      birth: now,
      lifetime: options.lifetimeMs ?? DEFAULT_LIFETIME_MS[kind] ?? 500,
      seed: options.seed ?? this.random(),
      scale: options.scale ?? 1,
      intensity: options.intensity ?? 1,
      dir: options.dir ?? Number.NaN,
      height: options.height ?? 6,
      travel: options.travel ?? (kind === EFFECT_KIND.tracer ? 60 : 150),
      arc: options.arc ?? 0,
      worldSize: options.worldSize ?? 0,
    };
    if (this.ring.length < this.capacity) {
      this.ring.push(record);
    } else {
      this.ring[this.ringHead] = record;
      this.ringHead = (this.ringHead + 1) % this.capacity;
    }
  }

  /** A shot from an animated muzzle to a real displayed opponent, in world units.
   * Birth time comes from the same clock and firing phase as the skeletal clip. */
  spawnWeaponShot(kind: number, x: number, z: number, targetX: number, targetZ: number, options: SpawnOptions,water=false): number {
    const now = options.now ?? Date.now();
    const distance = Math.hypot(targetX-x,targetZ-z);
    if (!Number.isFinite(distance) || distance < .1) return 0;
    const dir = Math.atan2(targetZ-z,targetX-x);
    const small = kind === 4 || kind < 2 || kind === 13 || kind === 7;
    const artillery = kind === 3 || kind === 9 || kind === 12;
    const flight = small ? Math.max(120,Math.min(220,distance*3)) : artillery ? 850 : 460;
    const impactAt = now + flight;
    this.spawn(EFFECT_KIND.muzzleFlash,x,z,{ ...options,now,dir,lifetimeMs: small ? 65 : 100,
      worldSize: small ? .32 : 1.15 });
    this.spawn(small ? EFFECT_KIND.tracer : EFFECT_KIND.projectile,x,z,{ ...options,now,dir,travel: distance,
      arc: artillery ? Math.min(18,distance*.18) : 0,worldSize: small ? .28 : .48,lifetimeMs: flight });
    if (kind === 1 || kind === 4) {
      // Short machine-gun burst; each round has its own muzzle and impact time.
      for (const delay of [80,160]) {
        this.spawn(EFFECT_KIND.muzzleFlash,x,z,{...options,now:now+delay,dir,worldSize:.3,lifetimeMs:45});
        this.spawn(EFFECT_KIND.tracer,x,z,{...options,now:now+delay,dir,travel:distance,worldSize:.2,lifetimeMs:flight});
        this.spawn(water?EFFECT_KIND.splash:EFFECT_KIND.impact,targetX,targetZ,{now:impactAt+delay,dir,height:.25,worldSize:.35,lifetimeMs:120});
      }
    }
    this.spawn(EFFECT_KIND.smoke,x,z,{ ...options,now: now+50,worldSize: small ? .38 : 1.1,
      intensity: .5,lifetimeMs: 700 });
    if(water){
      this.spawn(EFFECT_KIND.splash,targetX,targetZ,{now:impactAt,height:.65,worldSize:small?1.2:3,lifetimeMs:620});
      this.spawn(EFFECT_KIND.ripple,targetX,targetZ,{now:impactAt+100,height:.45,worldSize:small?2:4.5,lifetimeMs:1200});
      return flight;
    }
    this.spawn(EFFECT_KIND.impact,targetX,targetZ,{ now: impactAt,dir,height: .2,
      worldSize: small ? .3 : 1.1,lifetimeMs: 160 });
    if (!small) {
      // Lift the burst above the ground so vehicle hulls do not hide the entire impact.
      this.spawn(EFFECT_KIND.explosion,targetX,targetZ,{ now: impactAt,height: 1.8,
        worldSize: artillery ? 4.2 : 2.8,lifetimeMs: 650 });
      for (let i=0;i<4;i++) {
        this.spawn(EFFECT_KIND.debris,targetX,targetZ,{ now: impactAt,height: .25,
          dir: this.random()*Math.PI*2,travel: 2+this.random()*4,arc: 2+this.random()*3,
          worldSize: .09+this.random()*.12,lifetimeMs: 500+this.random()*400 });
      }
    }
    this.spawn(EFFECT_KIND.dust,targetX,targetZ,{ now: impactAt+40,height: .15,
      worldSize: small ? .75 : artillery ? 4 : 2.8,lifetimeMs: small ? 650 : 1700 });
    if (!small) this.spawn(EFFECT_KIND.smoke,targetX,targetZ,{ now: impactAt+180,height: 1.6,
      worldSize: artillery ? 2.6 : 1.7,lifetimeMs: 2400 });
    return flight;
  }

  /**
   * Spawn a small burst appropriate to one sampled continuous-combat pulse from
   * a unit category. Strategic scale — a few effects per pulse, never one per
   * simulated round.
   */
  spawnVolley(
    category: 'infantry' | 'armor' | 'artillery' | 'generic',
    x: number, z: number, dir: number, options: SpawnOptions = {},
  ): void {
    const now = options.now ?? Date.now();
    const jitter = (spread: number): number => (this.random() - 0.5) * spread;
    const at = (): [number, number] => [x + jitter(28), z + jitter(28)];
    if (category === 'infantry') {
      for (let i = 0; i < 3; i += 1) {
        const [px, pz] = at();
        this.spawn(EFFECT_KIND.muzzleFlash, px, pz, { now, dir, scale: 0.6 });
        this.spawn(EFFECT_KIND.tracer, px, pz, { now, dir, scale: 0.7 });
      }
      this.spawn(EFFECT_KIND.dust, x + jitter(20), z + jitter(20), { now, scale: 0.7 });
    } else if (category === 'armor') {
      this.spawn(EFFECT_KIND.muzzleFlash, x, z, { now, dir, scale: 1.1 });
      this.spawn(EFFECT_KIND.projectile, x, z, { now, dir, scale: 1 });
      this.spawn(EFFECT_KIND.impact, x + Math.cos(dir) * 42, z + Math.sin(dir) * 42, { now, scale: 1 });
      this.spawn(EFFECT_KIND.smoke, x, z, { now, scale: 0.8, lifetimeMs: 1_800 });
    } else if (category === 'artillery') {
      this.spawn(EFFECT_KIND.muzzleFlash, x, z, { now, dir, scale: 1.3 });
      this.spawn(EFFECT_KIND.projectile, x, z, { now, dir, scale: 1.4, lifetimeMs: 1_100 });
      // The target explosion is delayed — the caller schedules impact() at the
      // strike point; here we only mark the outgoing cue + local dust.
      this.spawn(EFFECT_KIND.dust, x + jitter(24), z + jitter(24), { now, scale: 1 });
    } else {
      this.spawn(EFFECT_KIND.muzzleFlash, x, z, { now, dir, scale: 0.9 });
      this.spawn(EFFECT_KIND.impact, x, z, { now, scale: 0.9 });
    }
  }

  /**
   * One complete tank firing cue, scheduled entirely inside the fixed-capacity
   * pool. Future-birth records stay invisible until their start time, avoiding
   * DOM timers while still giving the shot readable choreography:
   * recoil/muzzle cue -> shell -> layered impact -> dust/debris -> smoke.
   */
  spawnTankShot(
    sourceX: number, sourceZ: number, targetX: number, targetZ: number,
    options: SpawnOptions = {},
  ): void {
    const now = options.now ?? Date.now();
    const dx = targetX - sourceX;
    const dz = targetZ - sourceZ;
    const distance = Math.hypot(dx, dz);
    if (!Number.isFinite(distance) || distance < 0.001) return;
    const dir = Math.atan2(dz, dx);
    const travelMs = Math.max(180, Math.min(520, distance * 3.0));
    const impactAt = now + 35 + travelMs * 0.88;
    const jitter = (spread: number): number => (this.random() - 0.5) * spread;

    this.spawn(EFFECT_KIND.muzzleFlash, sourceX, sourceZ, {
      now, dir, scale: 1.25, intensity: 1.25, lifetimeMs: 150,
    });
    this.spawn(EFFECT_KIND.smoke, sourceX - Math.cos(dir) * 5, sourceZ - Math.sin(dir) * 5, {
      now: now + 45, scale: 0.55, intensity: 0.75, lifetimeMs: 1_450,
    });
    this.spawn(EFFECT_KIND.projectile, sourceX, sourceZ, {
      now: now + 35, dir, scale: 1.0, intensity: 1.2, lifetimeMs: travelMs,
    });

    this.spawn(EFFECT_KIND.impact, targetX, targetZ, {
      now: impactAt, scale: 1.15, intensity: 1.2, lifetimeMs: 420,
    });
    this.spawn(EFFECT_KIND.explosion, targetX, targetZ, {
      now: impactAt, scale: 1.2, intensity: 1.35, lifetimeMs: 820,
    });
    this.spawn(EFFECT_KIND.explosion, targetX + jitter(10), targetZ + jitter(10), {
      now: impactAt + 55, scale: 0.72, intensity: 0.9, lifetimeMs: 620,
    });

    for (let i = 0; i < 5; i += 1) {
      const angle = (i / 5) * Math.PI * 2 + this.random() * 0.7;
      const radius = 10 + this.random() * 24;
      this.spawn(EFFECT_KIND.dust,
        targetX + Math.cos(angle) * radius,
        targetZ + Math.sin(angle) * radius, {
          now: impactAt + 30 + i * 18,
          scale: 0.65 + this.random() * 0.45,
          intensity: 0.8,
          lifetimeMs: 1_450,
        });
    }
    for (let i = 0; i < 4; i += 1) {
      const angle = this.random() * Math.PI * 2;
      this.spawn(EFFECT_KIND.debris, targetX + jitter(7), targetZ + jitter(7), {
        now: impactAt + i * 12,
        dir: angle,
        scale: 0.65 + this.random() * 0.5,
        intensity: 0.8,
        lifetimeMs: 720 + Math.round(this.random() * 260),
      });
    }
    for (let i = 0; i < 4; i += 1) {
      this.spawn(EFFECT_KIND.smoke, targetX + jitter(18), targetZ + jitter(18), {
        now: impactAt + 130 + i * 95,
        scale: 0.8 + i * 0.16 + this.random() * 0.18,
        intensity: 0.85,
        lifetimeMs: 2_800 + i * 260,
      });
    }
  }

  /** Heavier, slower layered artillery cue; still a small bounded instance set. */
  spawnArtilleryShot(
    sourceX: number, sourceZ: number, targetX: number, targetZ: number,
    options: SpawnOptions = {},
  ): void {
    const now = options.now ?? Date.now();
    const dx = targetX - sourceX;
    const dz = targetZ - sourceZ;
    const distance = Math.hypot(dx, dz);
    if (!Number.isFinite(distance) || distance < 0.001) return;
    const dir = Math.atan2(dz, dx);
    const travelMs = Math.max(420, Math.min(1_050, distance * 4.2));
    const impactAt = now + 70 + travelMs * 0.9;
    const jitter = (spread: number): number => (this.random() - 0.5) * spread;

    this.spawn(EFFECT_KIND.muzzleFlash, sourceX, sourceZ, {
      now, dir, scale: 1.45, intensity: 1.35, lifetimeMs: 180,
    });
    this.spawn(EFFECT_KIND.dust, sourceX + jitter(12), sourceZ + jitter(12), {
      now: now + 35, scale: 1.0, intensity: 0.8, lifetimeMs: 1_500,
    });
    this.spawn(EFFECT_KIND.projectile, sourceX, sourceZ, {
      now: now + 70, dir, scale: 1.25, intensity: 1.1, lifetimeMs: travelMs,
    });

    this.spawn(EFFECT_KIND.impact, targetX, targetZ, {
      now: impactAt, scale: 1.55, intensity: 1.3, lifetimeMs: 500,
    });
    for (let i = 0; i < 3; i += 1) {
      this.spawn(EFFECT_KIND.explosion, targetX + jitter(18), targetZ + jitter(18), {
        now: impactAt + i * 45,
        scale: 1.45 - i * 0.16,
        intensity: 1.35 - i * 0.12,
        lifetimeMs: 900 - i * 80,
      });
    }
    for (let i = 0; i < 7; i += 1) {
      const angle = (i / 7) * Math.PI * 2 + this.random() * 0.5;
      const radius = 18 + this.random() * 42;
      this.spawn(EFFECT_KIND.dust,
        targetX + Math.cos(angle) * radius,
        targetZ + Math.sin(angle) * radius, {
          now: impactAt + 40 + i * 22,
          scale: 0.9 + this.random() * 0.6,
          intensity: 0.9,
          lifetimeMs: 1_650,
        });
    }
    for (let i = 0; i < 5; i += 1) {
      this.spawn(EFFECT_KIND.debris, targetX + jitter(10), targetZ + jitter(10), {
        now: impactAt + i * 14,
        dir: this.random() * Math.PI * 2,
        scale: 0.7 + this.random() * 0.6,
        intensity: 0.9,
        lifetimeMs: 850 + Math.round(this.random() * 280),
      });
    }
    for (let i = 0; i < 5; i += 1) {
      this.spawn(EFFECT_KIND.smoke, targetX + jitter(26), targetZ + jitter(26), {
        now: impactAt + 150 + i * 120,
        scale: 1.05 + i * 0.2 + this.random() * 0.2,
        intensity: 0.9,
        lifetimeMs: 3_200 + i * 320,
      });
    }
  }

  /** Insert or refresh the persistent marker for a live battle. */
  setBattle(id: string, x: number, z: number, intensity = 1, dir = Number.NaN): void {
    const existing = this.battles.get(id);
    if (existing) {
      existing.x = x; existing.z = z; existing.intensity = intensity; existing.dir = dir;
    } else {
      this.battles.set(id, { x, z, intensity, seed: this.random(), dir });
    }
  }

  /** Drop a battle marker (battle ended). */
  clearBattle(id: string): void {
    this.battles.delete(id);
  }

  /** Reconcile the whole set of live battles in one call. */
  syncBattles(live: ReadonlyArray<{ id: string; x: number; z: number; intensity?: number; dir?: number }>): void {
    const seen = new Set<string>();
    for (const b of live) {
      seen.add(b.id);
      this.setBattle(b.id, b.x, b.z, b.intensity ?? 1, b.dir ?? Number.NaN);
    }
    for (const id of [...this.battles.keys()]) if (!seen.has(id)) this.battles.delete(id);
  }

  get battleCount(): number { return this.battles.size; }

  /** Count of transients not yet expired at `now`. */
  liveTransients(now: number): number {
    let n = 0;
    for (const r of this.ring) {
      const age = now - r.birth;
      if (age >= 0 && age < r.lifetime) n += 1;
    }
    return n;
  }

  /**
   * Pack the visible effect set for one frame.
   *
   * `camera` + `maxDistance` distance-cull transients (markers are kept as long
   * as there is budget — they are the far-zoom representation of a battle).
   * `budget` caps the instance count; battle markers are written first.
   */
  collect(
    now: number,
    camera: { x: number; z: number },
    maxDistance: number,
    budget = this.capacity,
    isVisible?: (x: number, z: number) => boolean,
    wrapWidth = 0,
    scene?: { readonly particles: boolean; readonly reduced: boolean },
  ): CollectResult {
    const essential = scene?.particles === false;
    const quiet = essential || scene?.reduced;
    const cap = Math.min(budget, this.capacity);
    const out = this.packed;
    let count = 0;
    const write = (
      kind: number, x: number, z: number, age01: number,
      seed: number, scale: number, intensity: number, dir: number,
      height = 6, travel = 0, arc = 0, worldSize = 0,
    ): void => {
      const o = count * EFFECT_STRIDE;
      out[o] = x; out[o + 1] = z; out[o + 2] = kind; out[o + 3] = age01;
      out[o + 4] = seed; out[o + 5] = scale; out[o + 6] = intensity;
      out[o + 7] = Number.isFinite(dir) ? dir : -999;
      out[o + 8] = height; out[o + 9] = travel; out[o + 10] = arc; out[o + 11] = worldSize;
      count += 1;
    };

    for (const b of this.battles.values()) {
      if (count >= cap) break;
      if (isVisible && !isVisible(b.x, b.z)) continue;
      // A gentle pulse so the marker breathes; the shader reads age01 as phase.
      const phase = quiet ? .25 : ((now * 0.001) % 2) / 2;
      write(EFFECT_KIND.battleMarker, b.x, b.z, phase, b.seed, 1, b.intensity, b.dir);
    }

    const maxSq = maxDistance * maxDistance;
    for (const r of this.ring) {
      if (count >= cap) break;
      // A single, non-flashing contact cue survives when particles are
      // disabled. Keep time of arrival, visibility, moving bodies and
      // persistent battle markers on the original event timeline.
      const k = r.kind;
      if (quiet && (k === EFFECT_KIND.muzzleFlash || k === EFFECT_KIND.tracer)) continue;
      const cue = quiet && (k === EFFECT_KIND.impact || k === EFFECT_KIND.explosion ||
        k === EFFECT_KIND.targetFlash || k === EFFECT_KIND.splash);
      if (essential && !cue && k !== EFFECT_KIND.projectile && k !== EFFECT_KIND.falling && k !== EFFECT_KIND.hitCue) continue;
      const age = now - r.birth;
      const lifetime = cue ? DEFAULT_LIFETIME_MS[EFFECT_KIND.hitCue] : r.lifetime;
      if (age < 0 || age >= lifetime) continue;
      const distance=(r.kind===EFFECT_KIND.tracer || r.kind===EFFECT_KIND.projectile || r.kind===EFFECT_KIND.falling) && Number.isFinite(r.dir)
        ? r.travel*age/r.lifetime : 0;
      const x=distance?r.x+Math.cos(r.dir)*distance:r.x,z=distance?r.z+Math.sin(r.dir)*distance:r.z;
      let dx=x-camera.x;
      if(wrapWidth>0)dx-=Math.round(dx/wrapWidth)*wrapWidth;
      const dz=z-camera.z;
      if (dx * dx + dz * dz > maxSq) continue;
      if (isVisible && !isVisible(x,z)) continue;
      if (cue) {
        // Several visual layers can describe one impact at the same spot.
        let exists = false;
        for (let i=count*EFFECT_STRIDE-EFFECT_STRIDE; i>=0; i-=EFFECT_STRIDE) {
          if (out[i+2] === EFFECT_KIND.hitCue && Math.abs(out[i]-x)<.35 && Math.abs(out[i+1]-z)<.35) {
            out[i+3] = Math.min(out[i+3],age/lifetime);
            exists = true;
            break;
          }
        }
        if (!exists) write(EFFECT_KIND.hitCue, x, z, age/lifetime, 0, 1, 1, NaN, Math.max(r.height,1.9));
      } else {
        write(k, r.x, r.z, age/lifetime, r.seed, r.scale, r.intensity, r.dir,
          r.height, r.travel, r.arc, r.worldSize);
      }
    }
    return { floats: out, count };
  }

  /** Drop every transient and marker (scene reset / renderer dispose). */
  clear(): void {
    this.ring.length = 0;
    this.ringHead = 0;
    this.battles.clear();
  }
}

/**
 * Fraction of the full effect set worth spawning at a camera distance — the
 * caller uses it to thin or skip spawns so a battle 8000u away costs almost
 * nothing while a battle under the camera gets the full show.
 */
export function effectDensityForDistance(cameraDistance: number): number {
  if (cameraDistance <= 1_400) return 1;
  if (cameraDistance >= 5_000) return 0;
  return 1 - (cameraDistance - 1_400) / (5_000 - 1_400);
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/**
 * 8-point compass label for a world-space delta — mirrors the game server's
 * `bearingLabel` (north is -z, east is +x) so the HUD and the server agree.
 */
export function compassLabel(dx: number, dz: number): string {
  if ((dx === 0 && dz === 0) || !Number.isFinite(dx) || !Number.isFinite(dz)) return '';
  const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
