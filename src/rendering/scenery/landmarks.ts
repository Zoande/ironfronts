import { M } from '../../shaders/scenery-materials';
import { arch, facade, foot, hall } from './architecture';
import { pavilionRoof } from './houses';
import { Kit, type Point, TAU } from './kit';

export function clock(b: Kit, x: number, y: number, z: number, r: number): void {
  if (!b.medium) return;
  b.rod([x, y, z - 0.13], [x, y, z + 0.1], r * 1.18, M.stone, b.fine ? 18 : 8);
  b.rod([x, y, z + 0.1], [x, y, z + 0.126], r, M.clock, b.fine ? 18 : 8);
  if (!b.fine) return;
  const hand = (a: number, t: number): Point => [x + r * Math.cos(a) * t, y + r * Math.sin(a) * t, z + 0.159];
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    b.rod(hand(a, 0.73), hand(a, 0.93), i % 3 ? 0.031 : 0.052, M.coal, 4);
  }
  b.rod(hand(0, 0), hand(0.52, 0.77), 0.046, M.iron, 5);
  b.rod(hand(0, 0), hand(2.42, 0.51), 0.062, M.coal, 5);
  b.rod([x, y, z + 0.136], [x, y, z + 0.22], 0.084, M.brass, 7);
}

export function tower(b: Kit, steeple = false): void {
  const size = steeple ? 2.98 : 3.73;
  b.box(0, -0.75, 0, size, 10.79, size, steeple ? M.plaster : M.render);
  b.box(0, 9.91, 0, size + 0.57, 0.31, size + 0.57, M.chalk, M.trim);
  if (b.medium) {
    b.box(0, 6.36, 0, size + 0.28, 0.23, size + 0.28, M.chalk, M.trim);
    for (let side = 0; side < 4; side++) b.place(0, 0, 0, side * Math.PI / 2, 1, () => {
      clock(b, 0, 8.29, size / 2, size * 0.268);
      if (b.fine) for (const s of [-1, 1]) {
        b.box(s * (size * 0.5 - 0.16), 0.14, size / 2, 0.29, 9.79, 0.18, M.trim);
      }
    });
  }
  if (steeple) {
    b.post(0, 10.21, 0, 2.14, 4.93, M.copper, 8, 0.14);
    b.post(0, 15.09, 0, 0.061, 0.92, M.brass, 5, 0.035);
    return;
  }
  const span = 2.88;
  b.box(0, 10.21, 0, span, 2.48, span, M.plaster);
  if (b.medium) for (let side = 0; side < 4; side++) b.place(0, 10.21, 0, side * Math.PI / 2, 1, () => {
    b.box(0, 0.17, span / 2, 1.87, 2.11, 0.08, M.coal);
    for (const dx of [-1, 0, 1]) b.box(dx, 0.14, span / 2, 0.21, 2.38, 0.34, M.trim);
    if (b.fine) {
      for (const dx of [-0.5, 0.5]) arch(b, dx, 1.78, span / 2, 0.86, 0.49, 0.37, M.trim);
      for (let i = 0; i < 6; i++) b.box(0, 0.37 + i * 0.23, span / 2 + 0.059, 1.85, 0.12, 0.11, M.wood);
    }
  });
  b.roof(0, 12.62, 0, 3.76, 2.44, 3.76, M.tile, 1.78);
  b.post(0, 15.03, 0, 0.058, 0.83, M.copper, 5);
  if (b.medium) b.oval([0, 15.49, 0], [0.19, 0.19, 0.19], M.brass, 6, 3);
}

export function civic(b: Kit, chapel: boolean): void {
  const w = chapel ? 7.45 : 7.32, d = chapel ? 9.05 : 6.34;
  foot(b, 0, 0, w, d);
  if (chapel) {
    b.place(0, 0, -0.61, Math.PI / 2, 1, () => hall(b, 0, 0, 0, 6.82, 5.86, 5.18, M.plaster, M.slate, 1, 0.16));
    b.place(1.71, 0, 2.61, 0, 0.87, () => tower(b, true));
    b.box(-0.88, 0.09, 2.87, 1.49, 2.77, 0.33, M.wood);
    if (b.medium) {
      arch(b, -0.88, 2.29, 3.05, 1.69, 0.77, 0.39, M.trim);
      for (const s of [-1, 1]) b.box(-0.88 + 0.83 * s, 0.13, 3.06, 0.28, 2.98, 0.41, M.chalk);
    }
  } else {
    hall(b, 0, 0, -0.31, 6.76, 5.71, 4.79, M.render, M.tile, 2, 1.28);
    b.place(0, 0, 0.36, 0, 1, () => tower(b));
    if (b.medium) b.place(0, 0, 2.26, 0, 1, () => facade(b, 2.53, 5.98, 2, 1));
  }
}

export function bathhouse(b: Kit): void {
  foot(b, 0, 0, 8.17, 7.52);
  b.box(0, -0.7, 0, 7.52, 4.23, 6.73, M.render, M.sand);
  b.post(0, 3.45, -0.54, 2.69, 1.29, M.plaster, 12);
  b.oval([0, 4.69, -0.54], [2.67, 2.24, 2.67], M.copper, b.fine ? 16 : b.medium ? 10 : 6, b.fine ? 8 : 4);
  b.post(0, 6.89, -0.54, 0.18, 0.89, M.brass, 6, 0.036);
  if (b.medium) {
    for (let i = 0; i < 12; i++) b.place(0, 0, -0.54, i * TAU / 12, 1, () => {
      b.box(0, 3.77, 2.64, 0.36, 0.72, 0.14, M.window);
    });
    for (const s of [-1, 1]) {
      b.post(s * 2.48, 3.5, 2.09, 1.1, 0.39, M.trim, 8);
      b.oval([s * 2.48, 3.86, 2.09], [1.12, 0.94, 1.12], M.copper, 8, 4);
      b.box(s * 1.12, 0, 3.37, 0.36, 3.13, 0.55, M.plaster);
      b.place(s * 3.76, 0, 0, -s * Math.PI / 2, 1, () => facade(b, 6.68, 3.46, 1, 4, false, false, false));
    }
    b.box(0, 0.09, 3.43, 2.11, 2.74, 0.19, M.shutter);
    arch(b, 0, 2.07, 3.55, 2.17, 0.95, 0.52, M.plaster);
  }
}

export function pagoda(b: Kit): void {
  b.box(0, -1.26, 0, 7.66, 1.79, 7.66, M.block, M.chalk);
  for (let i = 0; i < 3; i++) {
    const w = 5.18 - i * 0.94, y = 0.49 + i * 3.48;
    b.box(0, y, 0, w, 2.93, w, M.eave);
    if (b.medium) for (let side = 0; side < 4; side++) b.place(0, y, 0, side * Math.PI / 2, 1, () => {
      b.box(0, 0.58, w / 2, w * 0.96, 1.65, 0.16, M.plaster);
      const n = b.fine ? 12 : 4;
      for (let j = 0; j <= n; j++) b.box((j / n - 0.5) * w, 0, w / 2 + 0.08, 0.11, 2.74, 0.14, M.eave);
      if (i === 0) b.box(0, 0.01, w / 2 + 0.16, 1.26, 2.23, 0.19, M.wood);
    });
    const radius = w + 2.43;
    pavilionRoof(b, y + 2.79, radius, radius, i === 2 ? 2.14 : 1.65);
  }
  b.post(0, 12.38, 0, 0.18, 1.67, M.brass, 5, 0.018);
  if (b.fine) for (let i = 0; i < 5; i++) b.post(0, 12.47 + i * 0.22, 0, 0.42 - i * 0.052, 0.11, M.brass);
}

export function waterTower(b: Kit): void {
  for (let i = 0; i < 4; i++) b.place(0, 0, 0, i * Math.PI / 2, 1, () => {
    b.rod([-1.28, -0.43, 1.28], [-0.94, 5.18, 0.94], 0.14, M.iron, 4, 0.106);
    if (b.medium) for (const sign of [-1, 1]) b.rod([sign * 1.23, 0.45, 1.23], [-sign, 4.97, 1], 0.07, M.iron, 4);
  });
  b.post(0, -0.33, 0, 0.29, 5.75, M.iron, 6);
  b.post(0, 4.92, 0, 1.98, 0.24, M.iron, 10);
  b.post(0, 5.13, 0, 1.74, 2.37, M.oak, b.fine ? 16 : 8, 1.64);
  b.post(0, 7.49, 0, 1.89, 0.96, M.zinc, b.fine ? 16 : 8, 0.22);
  if (b.fine) {
    // Brass ladder with a dogleg over the tank lip.
    for (const x of [-0.24, 0.24]) {
      b.box(x, 0.13, 1.87, 0.055, 7.59, 0.081, M.iron);
      b.rod([x, 7.7, 1.87], [x, 7.85, 1.16], 0.051, M.brass, 6);
    }
    for (let i = 0; i < 24; i++) b.box(0, 0.38 + i * 0.31, 1.88, 0.49, 0.046, 0.064, M.brass);
    b.post(0, 8.44, 0, 0.14, 0.23, M.lamp, 6);
  }
  if (b.medium) for (let i = 0; i < 3; i++) b.post(0, 5.37 + i * 0.86, 0, 1.78 - i * 0.036, 0.087, M.iron, b.fine ? 16 : 8);
}

export function windmill(b: Kit): void {
  b.post(0, -0.94, 0, 2.24, 7.01, M.plaster, b.fine ? 16 : 8, 1.51);
  b.post(0, 6.06, 0, 1.89, 2.15, M.slate, b.fine ? 12 : 6, 0.18);
  if (b.medium) {
    b.box(0, 0, 2.04, 0.94, 1.92, 0.24, M.shutter);
    b.post(0, 2.51, 0, 2.59, 0.29, M.wood, 12);
    if (b.fine) for (let i = 0; i < 12; i++) b.place(0, 0, 0, i * TAU / 12, 1, () => {
      b.box(0, 2.73, 2.41, 0.064, 0.92, 0.077, M.oak);
      b.box(0, 3.54, 2.41, 1.36, 0.086, 0.094, M.oak);
      b.rod([0, 1.74, 1.89], [0, 2.51, 2.48], 0.096, M.wood, 4);
    });
  }
  // The axis is exactly one authored eave height in normalized space.
  b.rod([0, 6.1, 1.24], [0, 6.1, 2.52], 0.25, M.oak, 8);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const at = (u: number, v: number): Point => [u * Math.cos(a) - v * Math.sin(a), 6.1 + u * Math.sin(a) + v * Math.cos(a), 2.42];
    b.rod(at(0, 0), at(3.21, 0), b.medium ? 0.077 : 0.15, M.wood + 64, 4);
    b.face([at(0.71, 0), at(3.15, 0), at(3.15, 0.73), at(0.71, 0.42)], M.ivory + 64);
    if (b.fine) for (let j = 0; j < 8; j++) b.rod(at(0.72 + j * 0.35, -0.11), at(0.72 + j * 0.35, 0.51 + j * 0.048), 0.036, M.oak + 64, 4);
  }
}
