import { FOLIAGE_SIZE, SPRAY_FLAG } from '../shaders/foliage';
import { foliageAtlas, sprayUv } from './scenery/foliage';

/** Orthographic stamps for the flat map and the model viewer. Keep the
 * actual triangles, palette and anchor rather than redrawing silhouettes.
 * No GL context required. A small depth buffer handles bridges and roofs
 * correctly, including openings and overlapping trusses. */
export interface MiniatureSource {
  vertices: Float32Array; // xyz, normal xyz, paint index
  indices: Uint16Array | Uint32Array;
  size: readonly [number, number, number];
  /** Optional vertex skylight, the red channel of the GLB COLOR_0 stream. */
  skylight?: Uint8Array;
  palette: readonly number[]; // sRGB, 0xRRGGBB
}

export interface MiniatureView {
  width: number;
  height: number;
  span: number;
  yaw?: number;
  /** Angle down from the horizon. */
  pitch: number;
  aim?: number;
  offsetX?: number;
  offsetY?: number;
  ground?: number;
  shadow?: number;
  texture?: number;
}

export function paintMiniature(source: MiniatureSource, view: MiniatureView): Uint8ClampedArray<ArrayBuffer> {
  const { vertices, indices, palette, size } = source;
  const { width, height, span, yaw = 0, pitch, aim = 0, ground = -0.02, shadow = 0.41, texture = 0.044 } = view;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const depth = new Float32Array(width * height).fill(-Infinity);
  const stamp = new Uint8Array(width * height);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const sy = Math.sin(pitch), cy = Math.cos(pitch);
  const scale = width / span;
  const cx = width * .5 + (view.offsetX ?? 0), cyScreen = height * .5 + (view.offsetY ?? 0);
  const xy = new Float32Array(vertices.length);
  for (let j = 0; j < vertices.length; j += 7) {
    const x = vertices[j] * size[0], y = vertices[j + 1] * size[1], z = vertices[j + 2] * size[2];
    const u = x * c - z * s, v = z * c + x * s;
    xy[j] = cx + u * scale;
    xy[j + 1] = cyScreen + (v * sy - (y - aim) * cy) * scale;
    xy[j + 2] = (v * cy + (y - aim) * sy) * scale;
    const nx = vertices[j + 3] / size[0], ny = vertices[j + 4] / size[1], nz = vertices[j + 5] / size[2];
    const sun = (-(nx * c - nz * s) * 0.53 + ny * 0.79 + (nz * c + nx * s) * 0.32) /
      Math.max(0.00001, Math.sqrt(nx * nx + ny * ny + nz * nz));
    xy[j + 3] = 0.621 + 0.53 * Math.max(0, sun) + 0.094 * Math.min(0, sun);
    if (source.skylight) xy[j + 3] *= .35 + .69*Math.sqrt(source.skylight[4*j/7]/255);
    xy[j + 4] = cx + (u + y * shadow) * scale;
    xy[j + 5] = cyScreen + ((v - y * shadow * 0.56) * sy + aim * cy) * scale;
    xy[j + 6] = y;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i] * 7, ib = indices[i + 1] * 7, ic = indices[i + 2] * 7;
    const code = vertices[ia+6];
    const spray = code>=SPRAY_FLAG ? [ia,ib,ic].map(k=>sprayUv(vertices[k+6])) : undefined;
    const atlas = spray && foliageAtlas();
    const color = palette[spray ? code&63 : code];
    const r = color >> 16 & 255, g = color >> 8 & 255, b = color & 255;
    for (let pass = shadow ? 4 : 0; pass >= 0; pass -= 4) {
      const a = ia + pass, u = ib + pass, v = ic + pass;
      const x = xy[a], y = xy[a + 1];
      const px = xy[u] - x, py = xy[u + 1] - y, qx = xy[v] - x, qy = xy[v + 1] - y;
      const det = px * qy - qx * py;
      // Match the WebGPU winding rule. Some designs deliberately have
      // coplanar faces with a darker interior (fabric hangars and flags).
      if (Math.abs(det) < 0.005 || (!pass && det > 0)) continue;
      const x0 = Math.max(0, Math.ceil(x + Math.min(0, px, qx) - 0.5));
      const x1 = Math.min(width - 1, Math.floor(x + Math.max(0, px, qx) - 0.5));
      const y0 = Math.max(0, Math.ceil(y + Math.min(0, py, qy) - 0.5));
      const y1 = Math.min(height - 1, Math.floor(y + Math.max(0, py, qy) - 0.5));
      const du = qy / det, dv = -py / det;
      for (let row = y0; row <= y1; row++) {
        const d = row + 0.5 - y;
        let f = (x0 + 0.5 - x) * du - d * qx / det;
        let k = (x0 + 0.5 - x) * dv + d * px / det;
        for (let col = x0; col <= x1; col++, f += du, k += dv) {
          const t = 1 - f - k;
          if (t < -0.0001 || f < -0.0001 || k < -0.0001) continue;
          const h = xy[ia + 6] * t + xy[ib + 6] * f + xy[ic + 6] * k;
          if (h < ground) continue;
          let light = 1;
          if (spray && atlas) {
            const u=Math.min(FOLIAGE_SIZE-1,Math.floor(FOLIAGE_SIZE*(spray[0].u*t+spray[1].u*f+spray[2].u*k)));
            const v=Math.min(FOLIAGE_SIZE-1,Math.floor(FOLIAGE_SIZE*(spray[0].v*t+spray[1].v*f+spray[2].v*k)));
            const at=(v*FOLIAGE_SIZE+u)*4;
            if(!atlas[at+3])continue;
            light=.78+atlas[at]*.0032;
          }
          const p = row * width + col;
          if (pass) {
            stamp[p] = 1;
            continue;
          }
          const z = xy[ia + 2] * t + xy[ib + 2] * f + xy[ic + 2] * k;
          if (z <= depth[p]) continue;
          depth[p] = z;
          const diffuse = xy[ia + 3] * t + xy[ib + 3] * f + xy[ic + 3] * k;
          const shade = light*diffuse + (Math.imul((p ^ (p >>> 4)) + 37, 0x632be5ab) / 2147483648) * texture;
          pixels[p * 4] = r * shade;
          pixels[p * 4 + 1] = g * shade;
          pixels[p * 4 + 2] = b * (shade * 0.85 + 0.116);
          pixels[p * 4 + 3] = 255;
        }
      }
    }
  }

  for (let p = width + 1; p < depth.length - width - 1; p++) {
    if (!pixels[p * 4 + 3]) {
      const hit = stamp[p] * 4 + stamp[p - 1] + stamp[p + 1] + stamp[p - width] + stamp[p + width];
      if (!hit) continue;
      pixels[p * 4] = 15; pixels[p * 4 + 1] = 24; pixels[p * 4 + 2] = 33; pixels[p * 4 + 3] = hit * 13;
    } else {
      const z = depth[p] + 1.24;
      const occ = (depth[p - 1] > z ? 1 : 0) + (depth[p + 1] > z ? 1 : 0)
        + (depth[p - width] > z ? 1 : 0) + (depth[p + width] > z ? 1 : 0);
      const light = 1 - 0.137 * occ;
      pixels[p * 4] *= light; pixels[p * 4 + 1] *= light; pixels[p * 4 + 2] *= light;
    }
  }
  return pixels;
}
