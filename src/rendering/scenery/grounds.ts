import { M } from '../../shaders/scenery-materials';
import { arch, lightPost } from './architecture';
import { Kit, type Point } from './kit';

/** All facilities share one finished grade. A short chamfer keeps the cap
 * distinct when the retaining wall is exposed by a sloping street. */
export const GRADE = 0.16;
export function terrace(b: Kit, x: number, z: number, w: number, d: number, color = M.paving): void {
  b.box(x, -3.7, z, w - 0.18, 3.76, d - 0.18, M.block, M.concrete);
  b.box(x, 0.017, z, w, GRADE - 0.017, d, M.chalk, color);
}

export function flagstaff(b: Kit, x: number, y: number, z: number, h = 4.5): void {
  b.post(x, y, z, 0.087, h, M.iron, 5, 0.048);
  if (b.fine) {
    b.post(x, y, z, 0.26, 0.35, M.block, 6);
    b.oval([x, y + h, z], [0.099, 0.099, 0.099], M.brass, 6, 3);
  }
  const n = b.fine ? 12 : 3;
  const p = (t: number, k: number): Point => [x + 1.58 * t, y + h - 0.17 - 0.81 * k - 0.17 * t, z + Math.sin(8 * t) * 0.142];
  for (let i = 0; i < n; i++) {
    const l = i / n, r = (i + 1) / n;
    for (let j = 0; j < 3; j++) {
      const q = [p(l, j / 3), p(l, (j + 1) / 3), p(r, (j + 1) / 3), p(r, j / 3)];
      const paint = 128 + (j === 1 ? M.ivory : M.pennant);
      b.face(q, paint);
      b.face(q.reverse(), paint);
    }
  }
}

/** Set a perennial garden along a wall. With a limited number of palettes,
 * the mix of white stone, clipped laurels and geraniums reads across regions. */
export function garden(b: Kit, x: number, z: number, w = 2.36, tall = false): void {
  if (!b.medium) return;
  b.box(x, 0, z, w, 0.26, 0.92, M.block, M.dirt);
  const n = b.fine ? Math.ceil(w / 0.52) : 2;
  for (let i = 0; i < n; i++) {
    const u = x + w * ((i + 0.5) / n - 0.5);
    b.oval([u, 0.41, z], [w / n * 0.77, 0.42 + 0.11 * Math.sin(i), 0.51],
      i % 2 ? M.olive : M.leaves, b.fine ? 7 : 4, b.fine ? 4 : 2, 0.39, i + 144);
    if (b.fine && i % 2 === 0) for (let j = 0; j < 3; j++) {
      b.oval([u + (j - 1) * 0.15, 0.72, z + Math.cos(j * 4) * 0.28], [0.115, 0.12, 0.14], j ? M.flower : M.ivory, 5, 2, 0.34);
    }
  }
  if (tall) {
    b.post(x, 0.3, z, 0.164, 1.52, M.bark, 6, 0.108);
    for (let i = 0; i < (b.fine ? 6 : 1); i++) {
      const r = i > 0 ? 0.48 : 0;
      b.oval([x + Math.sin(i * 3.9) * r, 2.49 + Math.cos(i * 3.23) * 0.48, z + Math.cos(i * 3.9) * r],
        [0.92, 1.1, 0.85], i % 2 ? M.leaves : M.lightLeaf, b.fine ? 8 : 5, b.fine ? 5 : 3, 0.43, 17 * i + 13);
    }
  }
}

export function boundary(b: Kit, w: number, z: number, opening: number, lights = true): void {
  if (!b.medium) return;
  const half = (w - opening) / 2;
  for (const side of [-1, 1]) {
    const x = (opening + half) * 0.5 * side;
    b.box(x, -0.05, z, half, 0.49, 0.33, M.block, M.chalk);
    b.box(x, 1.03, z, half, 0.089, 0.11, M.iron);
    if (b.fine) {
      const count = Math.ceil(half / 0.26);
      for (let i = 0; i < count; i++) b.box(x + half * (i / count - 0.5), 0.42, z, 0.051, 0.73, 0.055, M.iron);
    }
    for (const offset of [w / 2, opening / 2]) {
      b.box(offset * side, -0.07, z, 0.55, 1.57, 0.55, M.stone);
      b.box(offset * side, 1.49, z, 0.68, 0.16, 0.68, M.chalk);
    }
    if (lights && b.fine) lightPost(b, opening * side / 2, 1.57, z, 0.56);
  }
}

export function arcade(b: Kit, w: number, z: number, n: number, h: number, color: number): void {
  const pitch = w / n;
  if (b.far) {
    b.box(0, h - 0.56, z, w + 0.28, 0.57, 1.28, color);
    return;
  }
  for (let i = 0; i <= n; i++) {
    const x = i * pitch - w / 2;
    b.box(x, -0.025, z, 0.32, h, 0.41, color);
    if (b.fine) for (const y of [0.01, h - 0.87]) b.box(x, y, z, 0.47, 0.18, 0.53, M.chalk);
    if (i !== n) arch(b, x + pitch * 0.5, h - 0.72, z, pitch - 0.30, 0.59, 0.39, color);
  }
}

/** Arched industrial sash glazing, including the fanlight. */
export function sash(b: Kit, x: number, y: number, z: number, w: number, h: number, rim = M.brick): void {
  if (!b.medium) return;
  const r = w / 2;
  b.box(x, y, z, w, h, 0.098, M.window);
  b.rod([x, y + h, z - 0.036], [x, y + h, z + 0.053], r, M.window, b.fine ? 12 : 6);
  b.box(x, y - 0.11, z, w + 0.32, 0.15, 0.25, M.chalk);
  if (b.fine) {
    b.box(x, y, z + 0.06, 0.052, h + r, 0.066, M.iron);
    for (let i = 1; i <= 3; i++) b.box(x, y + i * h / 3, z + 0.068, w, 0.049, 0.067, M.iron);
    const p = (i: number): Point => [x + Math.cos(i * Math.PI / 8) * r, y + h + Math.sin(i * Math.PI / 8) * r, z + 0.086];
    for (let i = 0; i < 8; i++) b.rod(p(i), p(i + 1), 0.092, rim, 4);
    for (const side of [-1, 1]) b.box(x + r * side, y, z + 0.06, 0.135, h, 0.11, rim);
  }
}
