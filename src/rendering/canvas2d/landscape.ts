import type { WorldManifest } from '../types';
import { createRaster, type MapView } from './map-view';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const grain = (x: number, z: number) => {
  let bits = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0xdb4f0b91);
  bits = Math.imul(bits ^ (bits >>> 14), 0x2c1b3c6d);
  return ((bits ^ (bits >>> 12)) >>> 0) / 4294967296;
};

interface Sampling {
  a: number; b: number; c: number; d: number; u: number; v: number;
}

const sampler = (): Sampling => ({ a: 0, b: 0, c: 0, d: 0, u: 0, v: 0 });
function pick(p: Sampling, x: number, z: number, w: number, h: number, wrap: boolean): void {
  x = x * w - 0.5;
  z = z * h - 0.5;
  const i = Math.floor(x), j = Math.floor(z);
  const a = i < 0 ? wrap ? w - 1 : 0 : i;
  const b = i + 1 >= w ? wrap ? 0 : w - 1 : i + 1;
  const c = Math.max(0, j) * w, d = Math.min(h - 1, j + 1) * w;
  p.a = c + a; p.b = c + b; p.c = d + a; p.d = d + b;
  p.u = x - i; p.v = z - j;
}
function sample(p: Sampling, data: Uint8Array | Int8Array | Float32Array, step: number, channel = 0): number {
  return mix(mix(data[p.a * step + channel], data[p.b * step + channel], p.u),
    mix(data[p.c * step + channel], data[p.d * step + channel], p.u), p.v);
}

/** Browser-independent color pass for the close atlas. The texture is
 * anchored to the map and cached, so panning never changes the fields. */
export class Landscape {
  private cache = new Map<number, HTMLCanvasElement>();
  constructor(private readonly manifest: WorldManifest, private readonly surface: Uint8Array,
    private readonly albedo: Uint8Array, private readonly normals: Int8Array,
    private readonly heights: Float32Array, private readonly coast: Uint8Array,
    private readonly navigation: Uint8Array) {}

  draw(ctx: CanvasRenderingContext2D, view: MapView, offset: number, tx: number, tz: number, w: number, h: number, rivers: boolean) {
    // At street scale keep the pattern anchored, subdividing the block
    // instead of increasing the maximum size of each cached image.
    const level = view.scale > 8.3 ? 2 : view.scale > 4.2 ? 1 : 0;
    const n = 8 << level;
    const field = this.manifest.fields.terrainAlbedo;
    const dx = this.manifest.world.width / field.width, dz = this.manifest.world.height / field.height;
    const size = level === 2 ? 8 : 16;
    const startX = Math.max(tx, Math.floor((view.bounds.left - offset) / (dx * size)) * size);
    const startZ = Math.max(tz, Math.floor(view.bounds.top / (dz * size)) * size);
    const endX = Math.min(tx + w, (view.bounds.right - offset) / dx);
    const endZ = Math.min(tz + h, view.bounds.bottom / dz);
    for (let z = startZ; z < endZ; z += size) for (let x = startX; x < endX; x += size) {
      const key = (z * field.width + x) * 6 + level * 2 + Number(rivers);
      let tile = this.cache.get(key);
      if (!tile) {
        const pixels = this.render(x * n, z * n, Math.min(size, field.width - x) * n, Math.min(size, field.height - z) * n, n, rivers);
        const t = createRaster(pixels.width, pixels.height);
        t.putImageData(pixels, 0, 0);
        tile = t.canvas;
        if (this.cache.size === 88) this.cache.delete(this.cache.keys().next().value!);
      } else this.cache.delete(key);
      this.cache.set(key, tile);
      // A one-sample gutter outside the image avoids pale resampling seams.
      ctx.drawImage(tile, (x - 1 / n) * dx, (z - 1 / n) * dz, tile.width * dx / n, tile.height * dz / n);
    }
  }

  private render(x0: number, z0: number, w: number, h: number, n: number, rivers: boolean): ImageData {
    const image = new ImageData(w + 2, h + 2);
    const out = image.data, { fields, world } = this.manifest;
    const W = fields.terrainAlbedo.width, H = fields.terrainAlbedo.height;
    const p = sampler(), q = sampler();
    const nav = fields.navigation;
    const channel = nav.width === fields.coast.width && nav.height === fields.coast.height ? q : sampler();
    let k = 0;
    for (let row = z0 - 1; row <= z0 + h; row++) {
      const v = clamp((row + 0.5) / (n * H)), z = world.height * v;
      for (let col = x0 - 1; col <= x0 + w; col++, k += 4) {
        const u = clamp((col + 0.5) / (n * W)), x = world.width * u;
        pick(p, u, v, W, H, world.wrapX);
        pick(q, u, v, fields.coast.width, fields.coast.height, world.wrapX);
        const fine = grain(col, row) - 0.5;
        const coast = sample(q, this.coast, 2) + fine * 3;
        const surf = sample(q, this.coast, 2, 1) / 255;
        const height = sample(p, this.heights, 1);
        const wind = Math.sin(x * 0.65 + z * 2.71 + Math.sin(x * 0.51 - z * 0.96));
        if (coast < 127.5) {
          const d = clamp(-height * 0.029);
          const glow = (surf * 0.72 + (1 - d) * 0.28);
          const wave = wind * 3.2 + 11 * fine;
          const foam = Math.max(0, coast - 116 + 3 * wind) * (9.1 + 4.5 * fine);
          out[k] = 8 + glow * 35 + foam + wave;
          out[k + 1] = 46 + glow * 90 + foam + wave;
          out[k + 2] = 66 + glow * 78 + foam + wave;
        } else {
          const i = (p.u < 0.5 ? (p.v < 0.5 ? p.a : p.c) : (p.v < 0.5 ? p.b : p.d)) * 4;
          const landUse = this.surface[i + 3] ? (sample(p, this.surface, 4, 2) - 128) / 127 : 0;
          const wood = clamp(-landUse * 1.53);
          const town = clamp(landUse * 1.69);
          // A single low-resolution water texel can lie under perfectly
          // dry, higher-resolution coastline. Extend the sand over its rim.
          const beach = Math.max(clamp((surf - 0.61) * 2.67) * clamp(1.7 - height * 0.34),
            1 - clamp(sample(p, this.surface, 4, 3) / 220));
          const nx = sample(p, this.normals, 2), nz = sample(p, this.normals, 2, 1);
          const sun = (-nx * 0.74 - nz * 0.55) * 0.86;
          const ao = 0.32 + 0.68 * sample(p, this.albedo, 4, 3) / 255;
          const plots = this.surface[i] < 2 && this.surface[i + 1] !== 1 && this.surface[i + 1] !== 7;
          const a = (x + 0.41 * z) / 17.73, b = (z - x * 0.41) / 27.81;
          const crop = grain(Math.floor(a), Math.floor(b));
          const field = plots ? clamp(1.22 - (Math.abs(nx) + Math.abs(nz)) / 28) * 0.49 * clamp(1 - town - wood) : 0;
          const hedge = Math.min(a - Math.floor(a), b - Math.floor(b)) < 0.047 ? 0.53 : 1;
          const stubble = 1 + 0.039 * Math.sin(51 * a);
          const grainLight = fine * (16 + 17 * wood) + wind * 2;
          const paving = (Math.floor(x * 2.21) + Math.floor(z * 1.67)) % 2 ? 3 : -3;
          for (let c = 0; c < 3; c++) {
            const grass = (c === 0 ? 105 + crop * 108 : c === 1 ? 132 + crop * 39 : 62 + crop * 32) * hedge * stubble;
            let value = mix(sample(p, this.albedo, 4, c), grass, field);
            value = mix(value, c === 0 ? 71 : c === 1 ? 99 : 55, wood * 0.8);
            value = mix(value, c === 0 ? 211 : c === 1 ? 187 : 141, beach);
            value = mix(value, (c === 0 ? 173 : c === 1 ? 151 : 124) + paving, town * 0.88);
            out[k + c] = (value + sun + grainLight) * ao;
          }
        }
        if (rivers) {
          if (channel !== q) pick(channel, u, v, nav.width, nav.height, world.wrapX);
          const flow = Math.max(sample(channel, this.navigation, 4, 2), sample(channel, this.navigation, 4, 3));
          if (flow > 31) {
            // Recover a crisp shoreline from the packed water field before
            // compositing the deck and vehicles. Use the same threshold as
            // the 3D bank and keep the open end of a delta transparent.
            const reach = flow / 255 + fine * .048 + wind * .016;
            const coverage = clamp((reach - .21) * 5.26);
            const shallow = clamp((.941 - reach) * 1.53);
            const foam = Math.max(0, 1 - Math.abs(reach - .37) * 6.4) * (22 + 15 * wind);
            const fleck = fine * 12 + wind * 2 + foam;
            out[k] = mix(out[k], 9 + shallow * 59 + fleck, coverage);
            out[k+1] = mix(out[k+1], 72 + shallow * 72 + fleck, coverage);
            out[k+2] = mix(out[k+2], 85 + shallow * 37 + fleck, coverage);
          }
        }
        out[k + 3] = 255;
      }
    }
    return image;
  }
}
