import { M } from '../../shaders/scenery-materials';
import { arch, cargo, chimney, facade, fence, foot, hall } from './architecture';
import { Kit } from './kit';

/** The sun-facing panes are a separate material from the standing seams. */
export function sawtooth(b: Kit, x: number, y: number, z: number, w: number, d: number, n: number, rise = 1.37): void {
  const pitch = d / n;
  for (let i = 0; i < n; i++) {
    const l = x - w / 2, r = x + w / 2;
    const back = z - d / 2 + i * pitch, front = back + pitch;
    const crest = back + pitch * 0.79;
    b.face([[l, y, front], [r, y, front], [r, y + rise, crest], [l, y + rise, crest]], M.deepGlass);
    b.face([[r, y, back], [l, y, back], [l, y + rise, crest], [r, y + rise, crest]], M.slate);
    for (const sign of [-1, 1]) {
      const px = x + sign * w * 0.5;
      b.face([[px, y, front], [px, y, back], [px, y + rise, crest]], M.brick, [sign, 0, 0]);
    }
    if (b.medium) b.box(x, y + rise - 0.02, crest, w + 0.19, 0.12, 0.19, M.zinc);
    if (b.fine) {
      const m = Math.ceil(w / 1.25);
      for (let j = 0; j <= m; j++) {
        const px = l + j * w / m;
        b.rod([px, y, front], [px, y + rise, crest], 0.065, M.zinc, 4);
        b.rod([px, y, back], [px, y + rise, crest], 0.046, M.iron, 4);
      }
    }
  }
}

export function bay(b: Kit, x: number, y: number, z: number, w: number, h: number, open = false): void {
  if (b.far) return;
  b.box(x, y, z + 0.05, w + 0.35, h + 0.19, 0.17, M.chalk);
  b.box(x, y, z + 0.16, w, h, 0.095, open ? M.coal : M.shutter);
  if (!b.fine) return;
  for (let i = 0; i < 10; i++) {
    const sign = i < 5 ? -1 : 1;
    const px = x + ((i + 0.5) / 10 - 0.5) * w + (open ? sign * w * 0.22 : 0);
    b.box(px, y + 0.024, z + 0.24, w * 0.095, h - 0.06, 0.11, i % 2 ? M.shutter : M.copper);
    b.box(px, y + h * 0.68, z + 0.3, w * 0.082, h * 0.21, 0.03, M.window);
  }
  for (const sign of [-1, 1]) {
    const px = x + sign * w * (open ? 0.47 : 0.25);
    for (const dy of [0.07, 0.58, 0.94]) b.box(px, y + h * dy, z + 0.34, w * 0.5, 0.113, 0.075, M.iron);
    b.rod([px - w * 0.24, y + h * 0.073, z + 0.34], [px + w * 0.24, y + h * 0.59, z + 0.34], 0.08, M.iron, 4);
  }
  b.box(x, y + h + 0.29, z + 0.22, w * 1.51, 0.14, 0.16, M.iron);
  b.box(x, y + h + 0.49, z + 0.14, 0.43, 0.13, 0.26, M.lamp);
}

export function mill(b: Kit): void {
  foot(b, 0, 0, 10.1, 8.22, 0, M.concrete);
  b.box(-1.11, -0.57, -0.48, 7.42, 5.85, 6.31, M.brick);
  sawtooth(b, -1.11, 5.27, -0.48, 7.68, 6.77, 3);
  b.box(3.64, -0.61, 0.43, 2.19, 4.12, 5.38, M.brick, M.zinc);
  chimney(b, 3.82, -0.59, -2.94, 10.81, 0.84);
  bay(b, -1.06, 0.05, 2.69, 3.19, 3.35);
  if (!b.medium) return;
  b.box(-1.11, 4.94, -0.48, 7.69, 0.24, 6.48, M.trim);
  for (const s of [-1, 1]) {
    b.box(-1.11 + 3.55 * s, -0.25, 2.72, 0.35, 5.29, 0.38, M.brick, M.chalk);
    b.place(-1.11 + s * 2.61, 0, 2.71, 0, 1, () => facade(b, 1.94, 4.39, 1, 1, false, false, false));
    if (b.fine) arch(b, -1.11 + s * 2.61, 3.23, 2.79, 1.41, 0.46, 0.29, M.trim);
  }
  b.place(-4.84, 0, -0.48, Math.PI / 2, 1, () => facade(b, 6.13, 4.82, 1, 4, false, false, false));
  b.place(-1.11, 0, -3.64, Math.PI, 1, () => facade(b, 7.42, 4.92, 1, 4, false, false, false));
  b.place(3.64, 0, 3.15, 0, 1, () => facade(b, 1.99, 3.34, 1, 1));
  if (b.fine) {
    b.rod([3.81, 4.14, -2.91], [3.81, 4.14, 1.88], 0.21, M.iron);
    b.rod([3.81, 4.14, 1.88], [3.81, 3.49, 1.88], 0.23, M.zinc);
    cargo(b, 1.83, 0.08, 3.48);
  }
}

export function warehouse(b: Kit, depot: boolean): void {
  const w = depot ? 8.32 : 9.46, d = depot ? 4.79 : 5.23;
  foot(b, 0, 0, w + 0.79, d + 1.94, 0, M.concrete);
  b.box(0, -0.71, -0.61, w, 5.26, d, depot ? M.render : M.brick);
  if (depot) {
    b.roof(0, 4.52, -0.61, w + 0.78, 1.81, d + 0.83, M.slate, 0.88);
    b.box(0, 4.21, 2.41, w + 0.53, 0.21, 1.88, M.oak, M.zinc, true);
    if (b.medium) for (let i = -1; i <= 1; i++) b.box(i * 3.87, 0, 3.08, 0.15, 4.28, 0.18, M.iron);
  } else {
    for (let i = -1; i <= 1; i++) b.place(i * w / 3, 4.55, -0.61, Math.PI / 2, 1,
      () => b.roof(0, 0, 0, d + 0.66, 1.27, w / 3, M.tile, 0, M.brick));
  }
  if (b.medium) {
    const n = depot ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * w;
      bay(b, x, 0.13, d / 2 - 0.61, 2.26, 3.31, i === 0);
      if (b.fine) b.box(x, 4, d / 2 - 0.49, 2.19, 0.29, 0.17, M.window);
    }
    for (const s of [-1, 1]) b.place(s * w / 2, 0, -0.61, -s * Math.PI / 2, 1,
      () => facade(b, d, 4.51, 1, 3, false, false, false));
    b.place(0, 0, -0.64 - d / 2, Math.PI, 1, () => facade(b, w, 4.51, 1, 5, false, false, false));
    if (b.fine) cargo(b, w * 0.38, 0.09, 2.86, 0.93, 0.82);
  }
}

export function granary(b: Kit): void {
  foot(b, 0, 0, 8.19, 6.58);
  const n = b.fine ? 13 : b.medium ? 8 : 5;
  for (const s of [-1, 1]) for (const t of [-1, 1]) {
    b.post(s * 1.28 - 1.15, -0.47, 1.28 * t, 1.32, 7.58, M.concrete, n);
    b.post(s * 1.28 - 1.15, 7.11, 1.28 * t, 1.38, 0.79, M.slate, n, 0.22);
    if (b.medium) for (const y of [0.42, 6.82]) b.post(s * 1.28 - 1.15, y, 1.28 * t, 1.35, 0.16, M.iron, n);
  }
  hall(b, 2.61, 0, 0, 2.24, 9.23, 5.37, M.brick, M.zinc, 3, 0, false);
  b.box(-0.74, 7.51, 0, 5.41, 0.84, 1.56, M.wood, M.zinc, true);
  if (b.medium) {
    b.place(2.61, 0, 2.72, 0, 1, () => facade(b, 2.19, 9.1, 3, 1));
    b.place(3.75, 0, 0, -Math.PI / 2, 1, () => facade(b, 4.97, 9.1, 3, 2, false, false, false));
  }
}

export function farm(b: Kit): void {
  foot(b, 0, 0, 9.23, 7.36, 0, M.dirt);
  hall(b, -0.51, 0, -1.18, 7.34, 3.54, 4.08, M.oak, M.tile, 1, 0.21, false);
  bay(b, -0.51, 0.06, 0.89, 2.63, 2.98, true);
  if (!b.medium) return;
  for (const s of [-1, 1]) {
    const x = -0.51 + 2.71 * s;
    b.box(x, 1.58, 0.92, 1.08, 0.83, 0.14, M.coal);
    b.box(x, 1.51, 1.03, 1.18, 0.13, 0.27, M.fence);
    fence(b, s * 3.12, 3.38, 2.47);
  }
  for (let i = 0; i < 3; i++) b.post(2.32 + i * 0.79, 0.06, 1.89, 0.63, 1.18 + i * 0.29, M.straw, 7, 0.19);
  if (b.fine) {
    cargo(b, -3.33, 0.07, 1.92);
    for (let i = 0; i < 9; i++) b.box((i - 4) * 0.87 - 0.51, 0, -3.24, 0.11, 3.51, 0.13, M.wood);
  }
}
