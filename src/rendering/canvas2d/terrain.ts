import type { BinaryField, WorldManifest } from '../types';
import type { WorldAssetBuffers } from '../world-assets';
import { TERRAIN_CLASS } from '../../game/world-data';
import { FRONTIER_TILE as TILE_SIZE, FrontierField } from '../frontier-field';
import { Landscape } from './landscape';
import { createRaster, type MapView } from './map-view';

const TERRAIN_CLASSES = [[102, 173, 82], [171, 148, 79], [148, 145, 140], [31, 107, 51], [135, 122, 110]];
const OCEAN = [7, 33, 54];
const NAVIGATION_BG = [8, 13, 14];

function paintWaterPixel(pixels: Uint8ClampedArray, offset: number, depth: number, opacity: number): void {
  const shelf = (1 - depth) ** 2;
  const contour = depth < 0.60 && Math.abs(depth * 13.7 % 1 - 0.45) < 0.072 ? 5 : 0;
  pixels[offset] = OCEAN[0] + shelf * 13 + contour;
  pixels[offset + 1] = OCEAN[1] + shelf * 67 + contour;
  pixels[offset + 2] = OCEAN[2] + shelf * 64 + contour;
  pixels[offset + 3] = opacity;
}

function waterDepth(surface: Uint8Array, texel: number): number {
  const index = texel * 4;
  return surface[index + 3] ? 0 : surface[index + 2] / 255;
}

type TerrainBuffers = Pick<WorldAssetBuffers, 'heightBuffer' | 'surfaceBuffer' | 'terrainNormalBuffer'
  | 'borderBuffer' | 'terrainAlbedoBuffer' | 'navigationBuffer' | 'coastBuffer'>;

interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
  terrain?: HTMLCanvasElement;
  ocean?: HTMLCanvasElement;
  waterways?: HTMLCanvasElement;
  wash?: HTMLCanvasElement;
  political?: HTMLCanvasElement;
  diplomacy?: HTMLCanvasElement;
  diagnostic?: HTMLCanvasElement;
}

function fieldSampler(field: BinaryField, width: number, height: number): (x: number, y: number) => number {
  const columns = Uint16Array.from({ length: width }, (_, x) => Math.floor((x + 0.5) * field.width / width));
  const rows = Uint32Array.from({ length: height }, (_, y) => Math.floor((y + 0.5) * field.height / height) * field.width);
  return (x, y) => rows[y] + columns[x];
}

export class TerrainMap {
  private readonly width: number;
  private readonly height: number;
  private readonly tiles: Tile[] = [];
  private readonly tileColumns: number;
  private readonly provinceTiles = new Map<number, Set<Tile>>();
  private readonly provinceAt: (x: number, y: number) => number;
  private readonly heightAt: (x: number, y: number) => number;
  private readonly surfaceAt: (x: number, y: number) => number;
  private readonly normalAt: (x: number, y: number) => number;
  private readonly navigationAt: (x: number, y: number) => number;
  private readonly coastAt: (x: number, y: number) => number;
  private readonly waterSurfaceAt: (x: number, y: number) => number;
  private readonly waterCoastAt: (x: number, y: number) => number;
  private readonly heights: Float32Array;
  private readonly surface: Uint8Array;
  private readonly normals: Int8Array;
  private readonly close: Landscape;
  private readonly frontier: FrontierField;
  private readonly albedo: Uint8Array;
  private readonly navigation: Uint8Array;
  private readonly coast: Uint8Array;
  private diplomacyColors: Uint8Array = new Uint8Array();
  private diagnosticMode = 0;

  constructor(
    private readonly manifest: WorldManifest,
    buffers: TerrainBuffers,
    private readonly provinces: Uint16Array,
    private readonly owners: Uint32Array,
    private readonly countryColors: Float32Array,
  ) {
    const { terrainAlbedo, height, surface, terrainNormal, navigation, coast, provinceIds } = manifest.fields;
    this.width = terrainAlbedo.width;
    this.height = terrainAlbedo.height;
    const sampler = (field: BinaryField) => fieldSampler(field, this.width, this.height);
    this.provinceAt = sampler(provinceIds);
    this.heightAt = sampler(height);
    this.surfaceAt = sampler(surface);
    this.normalAt = sampler(terrainNormal);
    this.navigationAt = sampler(navigation);
    this.coastAt = sampler(coast);
    this.waterSurfaceAt = fieldSampler(surface, navigation.width, navigation.height);
    this.waterCoastAt = fieldSampler(coast, navigation.width, navigation.height);
    this.heights = new Float32Array(buffers.heightBuffer);
    this.surface = new Uint8Array(buffers.surfaceBuffer);
    this.normals = new Int8Array(buffers.terrainNormalBuffer);
    this.albedo = new Uint8Array(buffers.terrainAlbedoBuffer);
    this.navigation = new Uint8Array(buffers.navigationBuffer);
    this.coast = new Uint8Array(buffers.coastBuffer);
    this.frontier = new FrontierField(manifest, new Float32Array(buffers.borderBuffer), owners);
    this.close = new Landscape(manifest, this.surface, this.albedo, this.normals, this.heights, this.coast, this.navigation);
    this.tileColumns = Math.ceil(this.width / TILE_SIZE);

    for (let y = 0; y < this.height; y += TILE_SIZE) {
      for (let x = 0; x < this.width; x += TILE_SIZE) {
        this.tiles.push({ x, y, width: Math.min(TILE_SIZE, this.width - x), height: Math.min(TILE_SIZE, this.height - y) });
      }
    }
  }

  updateOwnership(encodedIds: readonly number[]): void {
    // Changing ownership can affect the colour falloff on either bank,
    // including the next tile even if it contains none of the new owner.
    this.frontier.update(encodedIds, ({x, y}) => {
      this.tiles[y / TILE_SIZE * this.tileColumns + x / TILE_SIZE].wash = undefined;
    });
    for (const id of encodedIds) {
      for (const tile of this.provinceTiles.get(id) ?? []) {
        tile.political = tile.wash = undefined;
        tile.diplomacy = undefined;
      }
    }
  }

  updateDiplomacy(colors: Uint8Array): void {
    this.diplomacyColors = colors;
    for (const tile of this.tiles) tile.diplomacy = tile.political = tile.wash = undefined;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    view: MapView,
    options: { terrain: boolean; ocean: boolean; waterways: boolean; tint: 'none' | 'political' | 'diplomacy'; tintAlpha: number; wash: number; debug: number },
  ): number {
    if (options.debug !== this.diagnosticMode) {
      this.diagnosticMode = options.debug;
      for (const tile of this.tiles) tile.diagnostic = undefined;
    }
    const { width, height } = this.manifest.world;
    const unitX = width / this.width, unitZ = height / this.height;
    const tileX = unitX * TILE_SIZE, tileZ = unitZ * TILE_SIZE;
    const firstRow = Math.max(0, Math.floor(view.bounds.top / tileZ));
    const lastRow = Math.min(Math.ceil(this.height / TILE_SIZE) - 1, Math.floor(view.bounds.bottom / tileZ));
    let visibleTiles = 0;
    for (const offset of view.copies) {
      const firstCol = Math.max(0, Math.floor((view.bounds.left - offset) / tileX));
      const lastCol = Math.min(this.tileColumns - 1, Math.floor((view.bounds.right - offset) / tileX));
      ctx.save();
      view.apply(ctx, offset);
      for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) {
          const tile = this.tiles[row * this.tileColumns + col];
          const dx = tile.x * unitX, dz = tile.y * unitZ;
          const dw = tile.width * unitX, dh = tile.height * unitZ;
          visibleTiles++;
          if (options.debug) {
            tile.diagnostic ??= this.paint(tile, 'diagnostic');
            ctx.drawImage(tile.diagnostic, dx, dz, dw, dh);
            continue;
          }
          const detailed = options.ocean && options.terrain && this.manifest.terrain.sceneryVersion && view.scale >= 1.65;
          if (detailed) this.close.draw(ctx, view, offset, tile.x, tile.y, tile.width, tile.height, options.waterways);
          if (!detailed && options.ocean) {
            tile.ocean ??= this.paint(tile, 'ocean');
            ctx.drawImage(tile.ocean, dx, dz, dw, dh);
          }
          if (!detailed && options.terrain) {
            tile.terrain ??= this.paint(tile, 'terrain');
            ctx.drawImage(tile.terrain, dx, dz, dw, dh);
          }
          if (options.tint !== 'none') {
            const overlay = tile[options.tint] ??= this.paint(tile, options.tint);
            ctx.globalAlpha = options.tintAlpha;
            ctx.drawImage(overlay, dx, dz, dw, dh);
            if (options.wash > 0) {
              tile.wash ??= this.paint(tile, 'wash');
              ctx.globalAlpha = options.wash;
              ctx.drawImage(tile.wash, dx, dz, dw, dh);
            }
            ctx.globalAlpha = 1;
          }
          if (options.waterways && !detailed) {
            tile.waterways ??= this.paintWaterways(tile);
            ctx.drawImage(tile.waterways, dx, dz, dw, dh);
          }
        }
      }
      ctx.restore();
    }
    return visibleTiles;
  }

  private paint(tile: Tile, layer: 'terrain' | 'ocean' | 'political' | 'diplomacy' | 'wash' | 'diagnostic'): HTMLCanvasElement {
    const ctx = createRaster(tile.width, tile.height);
    const image = ctx.createImageData(tile.width, tile.height);
    const pixels = image.data;
    const tint = layer === 'political' || layer === 'diplomacy' || layer === 'wash';
    const ids = tint ? new Set<number>() : undefined;
    let offset = 0;
    for (let y = tile.y; y < tile.y + tile.height; y++) {
      for (let x = tile.x; x < tile.x + tile.width; x++, offset += 4) {
        const coast = this.coast[this.coastAt(x, y) * 2];
        if (layer === 'diagnostic') {
          this.diagnosticPixel(pixels, offset, x, y, coast);
        } else if (tint) {
          if (coast < 128) continue;
          const province = this.provinces[this.provinceAt(x, y)];
          const owner = this.owners[province];
          if (!owner) continue;
          ids?.add(province);
          const color = owner * 4;
          const reserved = layer === 'diplomacy' || this.diplomacyColors[color + 3] > 0;
          const colors = reserved ? this.diplomacyColors : this.countryColors;
          const scale = reserved ? 1 : 255;
          const near = this.frontier.pixels[y * this.width + x] / 255;
          for (let channel = 0; channel < 3; channel++) {
            const v = colors[color + channel] * scale;
            pixels[offset + channel] = layer === 'wash' ? v * 1.16 - 49 : v * .86;
          }
          pixels[offset + 3] = layer === 'wash' ? 255 * near * near : 255;
        } else if (layer === 'ocean') {
          const depth = waterDepth(this.surface, this.surfaceAt(x, y));
          paintWaterPixel(pixels, offset, depth, 255);
        } else if (coast >= 128) {
          const index = (y * this.width + x) * 4;
          const normal = this.normalAt(x, y) * 2;
          const shade = -this.normals[normal] * 0.72 - this.normals[normal + 1] * 0.51;
          const altitude = this.heights[this.heightAt(x, y)];
          const snow = Math.max(0, altitude - 37) * 0.21;
          const coastEdge = Math.max(0, 174 - coast) * 0.41;
          const contour = altitude > 7 && altitude % 8 < 0.75 ? -5 : 0;
          const surface = this.surfaceAt(x, y) * 4;
          const town = this.surface[surface] === TERRAIN_CLASS.urban;
          const coverage = this.manifest.terrain.sceneryVersion && this.surface[surface + 3]
            ? (this.surface[surface + 2] - 128) / 127 : 0;
          const canopy = Math.max(0, -coverage);
          const roof = Math.max(0, coverage) * (town ? 1 : 0.84);
          const relief = shade + coastEdge + snow + contour;
          const weight = (0.25 + 0.75 * this.albedo[index + 3] / 255) * (1 - 0.47 * (canopy + roof));
          pixels[offset] = this.albedo[index] * weight + relief + 32 * canopy + 94 * roof;
          pixels[offset + 1] = this.albedo[index + 1] * weight + relief + 47 * canopy + 65 * roof;
          pixels[offset + 2] = this.albedo[index + 2] * weight + relief + 30 * canopy + 48 * roof;
          pixels[offset + 3] = Math.min(255, (coast - 119) * 20);
        }
      }
    }
    for (const id of ids ?? []) {
      let tiles = this.provinceTiles.get(id);
      if (!tiles) this.provinceTiles.set(id, tiles = new Set());
      tiles.add(tile);
    }
    ctx.putImageData(image, 0, 0);
    return ctx.canvas;
  }

  private paintWaterways(tile: Tile): HTMLCanvasElement {
    const field = this.manifest.fields.navigation;
    const rx = field.width / this.width, rz = field.height / this.height;
    const x0 = Math.floor(tile.x * rx), z0 = Math.floor(tile.y * rz);
    const width = Math.floor((tile.x + tile.width) * rx) - x0;
    const height = Math.floor((tile.y + tile.height) * rz) - z0;
    const ctx = createRaster(width, height);
    const image = ctx.createImageData(width, height);
    let offset = 0;
    for (let z = z0; z < z0 + height; z++) {
      for (let x = x0; x < x0 + width; x++, offset += 4) {
        const index = (z * field.width + x) * 4;
        const signal = Math.max(this.navigation[index + 2], this.navigation[index + 3]);
        if (signal < 30) continue;
        const land = this.coast[this.waterCoastAt(x, z) * 2] / 255;
        const blend = Math.min(1, Math.max(0, (land - 0.45) / 0.46));
        const openDepth = waterDepth(this.surface, this.waterSurfaceAt(x, z));
        paintWaterPixel(image.data, offset, openDepth * (1 - blend) + 0.12 * blend, signal);
      }
    }
    ctx.putImageData(image, 0, 0);
    return ctx.canvas;
  }

  private diagnosticPixel(pixels: Uint8ClampedArray, offset: number, x: number, y: number, coast: number): void {
    const mode = this.diagnosticMode;
    const normal = this.normalAt(x, y) * 2;
    const nx = this.normals[normal] / 127, nz = this.normals[normal + 1] / 127;
    const ny = Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz));
    const nav = this.navigationAt(x, y) * 4;
    const road = Math.max(this.navigation[nav], this.navigation[nav + 1] * 0.62) / 255;
    const river = Math.max(this.navigation[nav + 2], this.navigation[nav + 3] * 0.9) / 255;
    let rgb: readonly number[];
    switch (mode) {
      case 1: {
        const elevation = this.heights[this.heightAt(x, y)] * 255 / Math.max(1, this.manifest.terrain.maxHeight);
        rgb = [elevation, elevation, elevation];
        break;
      }
      case 2:
        rgb = coast >= 128 ? TERRAIN_CLASSES[Math.min(4, this.surface[this.surfaceAt(x, y) * 4])] : OCEAN;
        break;
      case 3: {
        const id = this.provinces[this.provinceAt(x, y)];
        const hash = Math.imul(id, 0x9e3779b1) >>> 0;
        rgb = id ? [64 + (hash & 127), 64 + ((hash >>> 8) & 127), 64 + ((hash >>> 16) & 127)] : OCEAN;
        break;
      }
      case 4:
        rgb = [(nx + 1) * 127.5, (ny + 1) * 127.5, (nz + 1) * 127.5];
        break;
      case 5: {
        const slope = Math.min(1, (1 - ny) * 7.5);
        rgb = [20 + 225 * slope, 79 - 23 * slope, 56 - 35 * slope];
        break;
      }
      case 6:
        rgb = [8 + 5 * river, 13 + 210 * river, 14 + 234 * river];
        break;
      case 7:
        rgb = coast >= 128 ? [44, 80 + coast * 0.32, 68] : [190, 108, 40];
        break;
      case 8:
        rgb = [7 + 235 * road, 8 + 124 * road, 9 + 17 * road];
        break;
      case 9:
        rgb = [33 + 210 * road * (1 - river), 40 + 111 * road + 135 * river, 37 + 213 * river];
        break;
      default:
        rgb = NAVIGATION_BG;
    }
    pixels[offset] = rgb[0];
    pixels[offset + 1] = rgb[1];
    pixels[offset + 2] = rgb[2];
    pixels[offset + 3] = 255;
  }
}
