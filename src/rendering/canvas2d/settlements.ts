import { FLORA, STRUCTURES, TOWN_MESHES } from '../../../unit-art/scene/catalog';
import { FACILITY_SIZE } from '../../../unit-art/scene/plots';
import { M, scenerySwatches } from '../../shaders/scenery-materials';
import { paintMiniature, type MiniatureSource } from '../miniature';
import type { CampaignDistricts } from '../scenery/districts';
import { facilityMesh } from '../scenery/facilities';
import { floraMesh } from '../scenery/flora';
import { BLOCK_PITCH } from '../scenery/town-life';
import { townMesh } from '../scenery/town';
import type { WorldManifest } from '../types';
import { createRaster, type MapView } from './map-view';

const palettes = Array.from({ length: 6 }, (_, region) => {
  const values = Object.values(scenerySwatches) as number[];
  if (region === 0 || region === 2 || region === 5) {
    values[M.roof] = region === 5 ? 0x375b57 : 0x465269;
    values[M.tile] = region === 0 ? 0x80533f : values[M.roof];
  }
  if (region === 4) values[M.tile] = 0x829395;
  if (region === 3) values[M.render] = 0xe7d0ac;
  return Array.from({ length: 8 * 64 }, (_, i) => values[i & 63]);
});

interface Block {
  sheet: HTMLCanvasElement;
  revision: number;
  trees: number;
  buildings: number;
}

const BLOCK_BUDGET = 36 * 1024 * 1024;
const GUTTER = 16;

interface Stamp {
  sheet: HTMLCanvasElement;
  span: number;
  depth: number;
}

export class Settlements {
  private cache = new Map<string, Stamp>();
  private cachePixels = 0;
  private readonly blocks = new Map<number, Block>();
  private used = 0;
  private readonly cells = new Map<number, number[][]>();
  private readonly buildings: Float32Array;
  constructor(private readonly manifest: WorldManifest, buffer: ArrayBuffer, readonly districts?: CampaignDistricts) {
    this.buildings = new Float32Array(buffer);
  }

  private stamp(key: string, draw: () => Omit<MiniatureSource, 'palette'>, region: number, resolution: number, pad = 1.65) {
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key,cached);
      return cached;
    }
    const source = draw();
    const [w, , d] = source.size;
    const span = w * pad, depth = d * pad;
    const width = Math.round(resolution * span / Math.max(span, depth));
    const height = Math.round(resolution * depth / Math.max(span, depth));
    const pixels = paintMiniature({ ...source, palette: palettes[region] ?? palettes[0] },
      { width, height, span, pitch: BLOCK_PITCH, shadow: 0.39 });
    const ctx = createRaster(width, height);
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
    // Restore the true plan depth of horizontal surfaces. At close zoom a
    // shortened projection would leave open water between pier and ramp.
    const stamp = { sheet: ctx.canvas, span, depth: span*height/(width*Math.sin(BLOCK_PITCH)) };
    this.cachePixels += width*height;
    while ((this.cachePixels>6*1024*1024 || this.cache.size>=184) && this.cache.size>0) {
      const oldest = this.cache.keys().next().value!;
      const {sheet}=this.cache.get(oldest)!;
      this.cachePixels-=sheet.width*sheet.height;
      this.cache.delete(oldest);
    }
    this.cache.set(key, stamp);
    return stamp;
  }

  plant(ctx: CanvasRenderingContext2D, row: Float32Array, i: number): void {
    const tree = FLORA[row[i + 3]] ?? 'oak';
    const sprite = this.stamp(tree, () => ({ ...floraMesh(tree, 0), size: [1, 1, 1] }), 1, 72, 12.5);
    this.draw(ctx, sprite, row[i], row[i + 1], row[i + 2], row[i + 4]);
  }

  private draw(ctx: CanvasRenderingContext2D, stamp: Stamp, x: number, z: number, scale: number, angle: number) {
    const w = stamp.span * scale, d = stamp.depth * scale;
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(angle);
    ctx.drawImage(stamp.sheet, -w * 0.5, -d * 0.5, w, d);
    ctx.restore();
  }

  /** Amortize software rasterization across camera motion. Group trees
   * and houses by their home block, leaving room for overhanging crowns.
   * Rebuild only the affected chunk after an intelligence change. */
  drawBlocks(ctx: CanvasRenderingContext2D, view: MapView, offset: number, chunks: number[], trees: Float32Array,
    plants: boolean, towns: boolean, counts: { trees: number; buildings: number }): void {
    if (!towns && !plants) return;
    const { propChunks: grid, world } = this.manifest;
    const divisions = Math.max(2, Math.round(world.width / grid.chunksX / 72));
    const cellsPerChunk = divisions ** 2;
    const w = world.width / (grid.chunksX * divisions), h = world.height / (grid.chunksY * divisions);
    // Keep an entire working set resident even on a large, rotated display.
    const across = Math.sqrt(view.width * view.height) / view.scale;
    const lod = across > 946 ? 0 : across > 575 ? 1 : view.scale < 2.8 || across > 408 ? 2 : 3;
    const density = [0.61, 1.04, 1.58, 2.7][lod];
    const width = Math.ceil((w + 2 * GUTTER) * density), height = Math.ceil((h + 2 * GUTTER) * density);
    const variant = Number(plants) + Number(towns) * 2 + lod * 4;
    for (const chunk of chunks) {
      const left = chunk % grid.chunksX * w * divisions, top = Math.floor(chunk / grid.chunksX) * h * divisions;
      const revision = this.districts?.changed[chunk] ?? 0;
      for (let cell = 0; cell < cellsPerChunk; cell++) {
        const x = left + (cell % divisions) * w, z = top + Math.floor(cell / divisions) * h;
        if (!view.visible(x + offset + w / 2, z + h / 2, (w + h) * 0.37 + GUTTER)) continue;
        let cells = this.cells.get(chunk);
        if (!cells) {
          cells = Array.from({ length: cellsPerChunk }, () => []);
          for (const name of ['trees', 'buildings'] as const) {
            const range = grid[name][chunk], records = name === 'trees' ? trees : this.buildings;
            for (let id = range.firstInstance; id < range.firstInstance + range.instanceCount; id++) {
              const u = Math.min(divisions - 1, Math.max(0, Math.floor((records[id * 8] - left) / w)));
              const v = Math.min(divisions - 1, Math.max(0, Math.floor((records[id * 8 + 1] - top) / h)));
              cells[v * divisions + u].push(name === 'trees' ? id : -id - 1);
            }
          }
          this.cells.set(chunk, cells);
        }
        if (!cells[cell].length) continue;
        const key = (chunk * cellsPerChunk + cell) * 16 + variant;
        let block = this.blocks.get(key);
        if (!block || block.revision !== revision) {
          const stamp = createRaster(width, height);
          stamp.setTransform(density, 0, 0, density, (GUTTER - x) * density, (GUTTER - z) * density);
          let plantCount = 0, houseCount = 0;
          for (const value of cells[cell]) {
            if (value >= 0) {
              if (!plants || this.districts?.hidden.trees[value]) continue;
              this.plant(stamp, trees, value * 8);
              plantCount++;
            } else {
              if (!towns || this.districts?.hidden.buildings[-value - 1]) continue;
              this.house(stamp, this.buildings, (-value - 1) * 8);
              houseCount++;
            }
          }
          if (!block) this.used += width * height * 4;
          block = { sheet: stamp.canvas, revision, trees: plantCount, buildings: houseCount };
          while (this.used > BLOCK_BUDGET && this.blocks.size) {
            const oldest = this.blocks.keys().next().value!;
            const { sheet } = this.blocks.get(oldest)!;
            this.used -= sheet.width * sheet.height * 4;
            this.blocks.delete(oldest);
          }
        }
        this.blocks.delete(key);
        this.blocks.set(key, block);
        ctx.drawImage(block.sheet, x - GUTTER, z - GUTTER, width / density, height / density);
        counts.trees += block.trees;
        counts.buildings += block.buildings;
      }
    }
  }

  private house(ctx: CanvasRenderingContext2D, a: Float32Array, i: number, fine = false): void {
    const type = TOWN_MESHES[a[i + 7]];
    if (!type) return;
    const region = Math.floor(a[i + 6]);
    const sprite = this.stamp(type + region + (fine ? '-near' : ''),
      () => ({ ...townMesh(type, fine ? 0 : 1), size: STRUCTURES[type] }), region,
      fine ? 248 : 111, type === 'mill' || type === 'clockTower' || type === 'lighthouse' ? 2 : 1.65);
    this.draw(ctx, sprite, a[i], a[i + 1], a[i + 2] / STRUCTURES[type][0], a[i + 5]);
  }

  drawDistrict(ctx: CanvasRenderingContext2D, view: MapView, offset: number, chunks: number[]): number {
    if (!this.manifest.terrain.sceneryVersion || view.scale < 0.35) return 0;
    let count = 0;
    const a = this.buildings;
    const hidden = this.districts?.hidden.buildings;
    for (const chunk of chunks) {
      const { firstInstance, instanceCount } = this.manifest.propChunks.buildings[chunk];
      for (let id = firstInstance; id < firstInstance + instanceCount; id++) {
        const i = id * 8;
        if (hidden?.[id] || !view.visible(a[i] + offset, a[i + 1], 19)) continue;
        const type = TOWN_MESHES[a[i + 7]];
        const region = Math.floor(a[i + 6]);
        if (a[i + 2] * view.scale < 1.25 || !type) continue;
        if (view.scale < 1.32) {
          ctx.fillStyle = '#513e32';
          ctx.fillRect(a[i] - a[i + 2] * 0.48, a[i + 1] - a[i + 4] * 0.48, a[i + 2], a[i + 4]);
          ctx.fillStyle = (region === 0 || region === 2) ? '#65707a' : '#c07545';
          ctx.fillRect(a[i] - a[i + 2] * 0.48, a[i + 1] - a[i + 4] * 0.48, a[i + 2] * 0.82, a[i + 4] * 0.77);
        } else {
          this.house(ctx, a, i, view.scale >= 5);
        }
        count++;
      }
    }
    if (!this.districts) return count;
    for (const lot of this.districts.lots) {
      if (!view.visible(lot.rect.x + offset, lot.rect.z, 42)) continue;
      const { type, tier, stage } = lot;
      const region = Math.floor(lot.style);
      const key = [type, tier, stage, region, view.scale >= 5 ? 0 : 1].join('-');
      const sprite = this.stamp(key, () => ({ ...facilityMesh(lot, view.scale >= 5 ? 0 : 1), size: FACILITY_SIZE[type] }),
        region, view.scale>=5 ? (type === 'airbase' || type === 'aircraftFactory' ? 1024 : 704) : 304, type === 'industry' || type === 'tankPlant' ? 1.68 : 1.42);
      this.draw(ctx, sprite, lot.rect.x, lot.rect.z, lot.scale, lot.yaw);
      count++;
    }
    return count;
  }
}
