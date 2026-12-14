import { FACILITY_ORDER, FACILITY_SIZE, footprint, overlaps, siteOffset, SITE_STRIDE,
  type Facility, type Rect } from '../../../unit-art/scene/plots';
import type { PropChunkRange, WorldManifest } from '../types';
import type { CanvasWorldAssetBuffers } from '../world-assets';
import { maxFacilityTier, type FacilityDesign, type WorkStage } from './facilities';
import { RUNWAY } from './airfields';
import { foundationHeight } from './foundation';

const layers = ['trees', 'buildings', 'lamps', 'barriers', 'signs'] as const;
type Layer = typeof layers[number];
type Masks = Record<Layer, Uint8Array>;
type Structures = Readonly<Record<number, Partial<Record<Facility, number>>>>;
type Queues = Readonly<Record<number, readonly unknown[]>>;

interface WorkOrder {
  buildingId?: string;
  targetTier?: number;
  progressWork?: number;
  totalWork?: number;
  progressHours?: number;
  totalHours?: number;
}

export interface FacilityLot extends FacilityDesign {
  provinceId: number;
  rect: Rect;
  yaw: number;
  scale: number;
  style: number;
  elevation: number;
}

/** The tier in a construction mesh is the target of the active order.
 * A previous runway, wharf or stack can stay in service through an upgrade. */
export function operatingTier(lot?: FacilityDesign): number {
  return lot ? lot.tier - (lot.stage ? 1 : 0) : 0;
}

export function lotPoint(lot: FacilityLot, x: number, z: number, y = 0) {
  const r = lot.rect;
  return { x: r.x + lot.scale * (x * r.c - z * r.s), z: r.z + lot.scale * (x * r.s + z * r.c),
    y: lot.elevation + lot.scale * y };
}

function workStage(order: WorkOrder): WorkStage {
  const done = order.progressWork ?? order.progressHours ?? 0;
  const total = order.totalWork ?? order.totalHours ?? 0;
  if (!Number.isFinite(done) || !(total > 0)) return 1;
  return done / total < 0.27 ? 1 : done / total < 0.78 ? 2 : 3;
}

type Terrain = Pick<WorldManifest, 'world' | 'propChunks'>;
type DistrictBuffers = Pick<CanvasWorldAssetBuffers, 'buildingBuffer' | 'treeBuffer' | 'lampBuffer' | 'barrierBuffer' | 'signBuffer'>;

/** The site file is public geography. Only a projected building or the first
 * active work order can change a scene. A count or a queued future order must
 * never produce a silhouette, shadow, blocker, light or cleared civilian lot. */
export class CampaignDistricts {
  private readonly active = new Map<number, FacilityLot>();
  private readonly covered = new Map<number, Array<[Layer, number, number]>>();
  private readonly props: Record<Layer, Float32Array>;
  readonly hidden: Masks;
  readonly changed: Uint32Array;
  revision = 0;
  occupancyRevision = 0;

  constructor(
    private readonly manifest: Terrain,
    private readonly sites: Float32Array,
    private readonly sampleHeight: (x: number, z: number) => number,
    buffers: DistrictBuffers,
  ) {
    this.changed = new Uint32Array(manifest.propChunks.chunksX * manifest.propChunks.chunksY);
    this.props = {
      buildings: new Float32Array(buffers.buildingBuffer), trees: new Float32Array(buffers.treeBuffer),
      lamps: new Float32Array(buffers.lampBuffer), barriers: new Float32Array(buffers.barrierBuffer),
      signs: new Float32Array(buffers.signBuffer),
    };
    this.hidden = Object.fromEntries(layers.map(name => [name, new Uint8Array(this.props[name].length / 8)])) as Masks;
  }

  get size(): number { return this.active.size; }
  get lots() { return this.active.values(); }
  lot(provinceId: number, type: Facility) { return this.active.get(siteOffset(provinceId, type)); }

  /** No rebuild as the work counter ticks within one visible stage. */
  update(buildings: Structures, queues: Queues): boolean {
    const keep = new Set<number>();
    let changed = false;
    let occupancy = false;
    for (const id in buildings) {
      const provinceId = Number(id);
      if (!Number.isInteger(provinceId) || provinceId < 0) continue;
      const known = buildings[provinceId];
      const order = queues[provinceId]?.[0] as WorkOrder | undefined;
      for (const type of FACILITY_ORDER) {
        const completed = known[type] ?? 0;
        const work = order?.buildingId === type && (order.targetTier ?? 1) === completed + 1;
        if (!completed && !work) continue;
        const stage = work ? workStage(order) : 0;
        const tier = work ? completed + 1 : completed;
        if (!Number.isInteger(tier) || tier < 1 || tier > maxFacilityTier(type)) continue;
        const offset = siteOffset(provinceId, type);
        const scale = this.sites[offset + 3];
        if (!(scale > 0) || offset + SITE_STRIDE > this.sites.length) continue;
        keep.add(offset);
        const previous = this.active.get(offset);
        if (previous?.tier === tier && previous.stage === stage) continue;
        if (previous) {
          this.active.set(offset, { ...previous, stage, tier });
        } else {
          const x = this.sites[offset], z = this.sites[offset + 1], yaw = this.sites[offset + 2];
          const [w, , d] = FACILITY_SIZE[type];
          const rect = footprint(x, z, w * scale, d * scale, yaw);
          const elevation = foundationHeight(x, z, w * scale, d * scale, yaw, this.sampleHeight);
          this.active.set(offset, { rect, yaw, elevation, style: this.sites[offset + 4], scale, provinceId, type, stage, tier });
          this.mask(offset, rect, 1, type);
          occupancy = true;
        }
        changed = true;
      }
    }
    for (const [offset, lot] of this.active) {
      if (keep.has(offset)) continue;
      this.active.delete(offset);
      this.mask(offset, lot.rect, -1, lot.type);
      occupancy = changed = true;
    }
    if (occupancy) this.occupancyRevision++;
    if (changed) this.revision++;
    return changed;
  }

  private mask(offset: number, box: Rect, delta: number, type: Facility): void {
    let hits = this.covered.get(offset);
    if (!hits) {
      this.covered.set(offset, hits = []);
      const { world, propChunks: chunks } = this.manifest;
      const cw = world.width / chunks.chunksX, ch = world.height / chunks.chunksY;
      const strip = type === 'airbase' || type === 'aircraftFactory';
      const scale = box.u/26;
      const reach = 12*Math.sqrt(scale);
      const margin = strip ? 26 : 17;
      const i0 = Math.floor((box.x - box.rx - margin) / cw), i1 = Math.floor((box.x + box.rx + margin) / cw);
      const j0 = Math.max(0, Math.floor((box.z - box.rz - margin) / ch));
      const j1 = Math.min(chunks.chunksY - 1, Math.floor((box.z + box.rz + margin) / ch));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const wrap = Math.floor(i / chunks.chunksX);
        if (wrap && !world.wrapX) continue;
        const chunk = j * chunks.chunksX + i - wrap * chunks.chunksX;
        for (const name of layers) {
          const range = chunks[name][chunk];
          if (!range?.instanceCount) continue;
          const a = this.props[name];
          const end = range.firstInstance + range.instanceCount;
          for (let id = range.firstInstance; id < end; id++) {
            const k = id * 8, dx = a[k] + wrap * world.width - box.x, dz = a[k + 1] - box.z;
            if (Math.abs(dx) > box.rx + margin || Math.abs(dz) > box.rz + margin) continue;
            if (name === 'buildings') {
              const other = footprint(a[k], a[k + 1], a[k + 2], a[k + 4], a[k + 5]);
              if (!overlaps(box, other, 0.13, dx, dz)) continue;
            } else {
              const radius = name === 'trees' ? a[k + 2] * 1.42 : name === 'barriers' ? 1.22 : 0.33;
              const along = Math.abs(dx * box.c + dz * box.s);
              const across = dz * box.c - dx * box.s;
              // Trim only crowns and small verge details in line with the
              // runway. Keep the houses, streets and rest of the woodland.
              const approach = strip && along < box.u + reach + radius &&
                Math.abs(across - scale * RUNWAY.z) < scale * 4.1 + radius * 1.77;
              if (!approach && (along > box.u + radius || Math.abs(across) > box.v + radius)) continue;
            }
            hits.push([name, id, chunk]);
          }
        }
      }
    }
    // An overhanging crown can occupy more than one adjacent lot.
    for (const [name, id, chunk] of hits) {
      this.hidden[name][id] += delta;
      this.changed[chunk]++;
    }
  }

  /** Sparse ranges preserve the exact same visible-instance index contract
   * as the baked village layers. No geometry is built for a hidden design. */
  pack() {
    const { world, propChunks } = this.manifest;
    const { chunksX, chunksY } = propChunks;
    const designs: FacilityDesign[] = [];
    const index = new Map<string, number>();
    const batches: { group: number; chunk: number; lot: FacilityLot }[] = [];
    for (const lot of this.lots) {
      const key = [lot.type, lot.tier, lot.stage].join('-');
      let group = index.get(key);
      if (group === undefined) {
        group = designs.length;
        index.set(key, group);
        designs.push({ type: lot.type, tier: lot.tier, stage: lot.stage });
      }
      const cx = Math.min(chunksX - 1, Math.floor(lot.rect.x * chunksX / world.width));
      const cy = Math.min(chunksY - 1, Math.floor(lot.rect.z * chunksY / world.height));
      batches.push({ group, lot, chunk: cy * chunksX + cx });
    }
    batches.sort((a, b) => a.chunk - b.chunk || a.group - b.group);
    const ranges: PropChunkRange[] = new Array(chunksX * chunksY);
    const data = new Float32Array(batches.length * 8);
    for (let i = 0; i < batches.length; i++) {
      const { group, lot, chunk } = batches[i];
      const range = ranges[chunk] ??= { firstInstance: i, instanceCount: 0, groups: [] };
      const batch = range.groups[group] ??= { firstInstance: i, instanceCount: 0 };
      range.instanceCount++;
      batch.instanceCount++;
      data.set([lot.rect.x, lot.rect.z, lot.rect.u * 2, FACILITY_SIZE[lot.type][1] * lot.scale, lot.rect.v * 2,
        lot.yaw, lot.style, lot.elevation], i * 8);
    }
    return { designs, ranges, data };
  }
}
