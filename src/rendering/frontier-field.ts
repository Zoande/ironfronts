import type { WorldManifest } from './types';

/** A continuous halo on *land* frontiers. Store proximity rather than colour,
 * so a treaty, a change of player, or a switch to diplomacy is instantaneous.
 * Tiles include all segments whose falloff touches them, even across the seam.
 * No per-frame CPU work, and no dark knots where several short lines meet. */
export const FRONTIER_REACH = 42;
export const FRONTIER_TILE = 256;

interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
  // Pairs of float offsets and horizontal shifts, in world units.
  segments: number[];
}

export class FrontierField {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
  private readonly dx: number;
  private readonly dz: number;
  private readonly tiles = new Map<number, Tile>();
  private readonly affected = new Map<number, Set<Tile>>();

  constructor(
    { fields, world }: Pick<WorldManifest, 'fields' | 'world'>,
    private readonly borders: Float32Array,
    private readonly owners: Uint32Array,
  ) {
    this.width = fields.terrainAlbedo.width;
    this.height = fields.terrainAlbedo.height;
    this.dx = world.width / this.width;
    this.dz = world.height / this.height;
    this.pixels = new Uint8Array(this.width * this.height);
    for (let i = 0; i + 7 < borders.length; i += 8) {
      if (!borders[i + 4] || !borders[i + 5]) continue;
      this.index(i, 0);
      if (!world.wrapX) continue;
      if (Math.min(borders[i], borders[i + 2]) < FRONTIER_REACH) this.index(i, world.width);
      if (Math.max(borders[i], borders[i + 2]) > world.width - FRONTIER_REACH) this.index(i, -world.width);
    }
    for (const tile of this.tiles.values()) this.draw(tile);
  }

  update(ids: readonly number[], upload: (tile: Readonly<Tile>) => void): void {
    const changed = new Set<Tile>();
    for (const id of ids) this.affected.get(id)?.forEach(tile => changed.add(tile));
    for (const tile of changed) {
      this.draw(tile);
      upload(tile);
    }
  }

  private index(i: number, shift: number): void {
    const a = this.borders;
    const left = Math.max(0, Math.floor((Math.min(a[i], a[i + 2]) + shift - FRONTIER_REACH) / this.dx / FRONTIER_TILE));
    const top = Math.max(0, Math.floor((Math.min(a[i + 1], a[i + 3]) - FRONTIER_REACH) / this.dz / FRONTIER_TILE));
    const right = Math.min(this.width - 1, (Math.max(a[i], a[i + 2]) + shift + FRONTIER_REACH) / this.dx);
    const bottom = Math.min(this.height - 1, (Math.max(a[i + 1], a[i + 3]) + FRONTIER_REACH) / this.dz);
    for (let y = top * FRONTIER_TILE; y <= bottom; y += FRONTIER_TILE) {
      for (let x = left * FRONTIER_TILE; x <= right; x += FRONTIER_TILE) {
        const key = y * this.width + x;
        let tile = this.tiles.get(key);
        if (!tile) {
          tile = { x, y, width: Math.min(this.width - x, FRONTIER_TILE),
            height: Math.min(this.height - y, FRONTIER_TILE), segments: [] };
          this.tiles.set(key, tile);
        }
        tile.segments.push(i, shift);
        for (let j = i + 4; j <= i + 5; j++) {
          const id = a[j];
          let list = this.affected.get(id);
          if (!list) this.affected.set(id, list = new Set());
          list.add(tile);
        }
      }
    }
  }

  private draw(tile: Tile): void {
    const { borders: lines, owners, pixels, width, dx, dz } = this;
    const { x, y, segments } = tile;
    for (let row = y; row < y + tile.height; row++) {
      const start = row * width + x;
      pixels.fill(0, start, start + tile.width);
    }
    for (let j = 0; j < segments.length; j += 2) {
      const i = segments[j];
      if (owners[lines[i + 4]] === owners[lines[i + 5]]) continue;
      const ax = lines[i] + segments[j + 1], az = lines[i + 1];
      const bx = lines[i + 2] + segments[j + 1], bz = lines[i + 3];
      const vx = bx - ax, vz = bz - az, inv = 1 / Math.max(1e-8, vx * vx + vz * vz);
      const left = Math.max(x, Math.floor((Math.min(ax, bx) - FRONTIER_REACH) / dx));
      const top = Math.max(y, Math.floor((Math.min(az, bz) - FRONTIER_REACH) / dz));
      const right = Math.min(x + tile.width, Math.ceil((Math.max(ax, bx) + FRONTIER_REACH) / dx));
      const bottom = Math.min(y + tile.height, Math.ceil((Math.max(az, bz) + FRONTIER_REACH) / dz));
      for (let row = top; row < bottom; row++) {
        const pz = (row + .5) * dz - az;
        for (let col = left; col < right; col++) {
          const px = (col + .5) * dx - ax;
          const t = Math.max(0, Math.min(1, (px * vx + pz * vz) * inv));
          const distance = Math.sqrt((px - vx * t) ** 2 + (pz - vz * t) ** 2);
          const index = row * width + col;
          const proximity = Math.round(255 * (1 - distance / FRONTIER_REACH));
          if (pixels[index] < proximity) pixels[index] = proximity;
        }
      }
    }
  }
}
