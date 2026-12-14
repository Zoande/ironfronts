import { M } from '../../shaders/scenery-materials';
import { cargo, lightPost } from './architecture';
import { Kit, type Point } from './kit';

/** Yaw is applied to the entire crane. In model space the working face is
 * toward the sea (+Z), so the hook clears both the rails and the quay wall. */
export function dockCrane(b: Kit): void {
  for (const sign of [-1, 1]) {
    const x = sign * 1.16;
    b.box(x, 0.04, 0, 0.32, 0.37, 2.48, M.iron);
    for (const dz of [-1, 1]) {
      const foot: Point = [x, 0.33, dz * 1.01];
      const head: Point = [x * 0.57, 2.89, dz * 0.57];
      b.rod(foot, head, 0.21, M.ochre, 4, 0.16);
      if (b.fine) {
        b.rod(foot, [-head[0], head[1], head[2]], 0.071, M.brass, 4);
        b.rod(foot, [head[0], head[1], -head[2]], 0.068, M.ochre, 4);
        b.rod([x - 0.19, 0.23, dz * 0.87], [x + 0.19, 0.23, dz * 0.87], 0.24, M.coal, 9);
      }
    }
  }
  b.box(0, 2.83, 0, 2.32, 0.32, 2.28, M.ochre, M.iron, true);
  b.post(0, 3.13, 0, 0.82, 0.34, M.iron, 8);
  b.box(0, 3.42, -0.21, 2.16, 0.22, 3.11, M.ochre, M.brass, true);
  b.box(0, 3.59, -1.32, 2.02, 0.85, 0.83, M.slate);
  b.box(-0.74, 3.63, 0.43, 1.16, 1.62, 1.46, M.brass);
  if (b.medium) {
    b.box(-0.74, 4.26, 0.43, 1.185, 0.88, 1.48, M.deepGlass);
    b.box(-0.74, 5.19, 0.43, 1.38, 0.13, 1.61, M.ochre);
    if (b.fine) for (const sx of [-1, 1]) for (const dz of [-1, 0, 1]) {
      b.box(-0.74 + sx * 0.576, 4.26, 0.43 + dz * 0.707, 0.094, 0.99, 0.078, M.brass);
    }
  }

  const apex: Point = [0.27, 6.37, -0.94];
  const tip: Point = [0.27, 8.53, 6.04];
  const base: Point = [0.27, 3.71, 0.48];
  const truss = (t: number, x: number, y: number): Point => {
    const h = Math.sin(t * Math.PI) * 0.41 + 0.29 - 0.08 * t;
    return [0.27 + (0.46 - 0.28 * t) * x, 3.71 + t * 4.82 + h * y, 0.48 + t * 5.56 - h * y * 0.86];
  };
  if (b.far) {
    b.rod(base, tip, 0.39, M.brass, 4, 0.18);
    b.rod(base, apex, 0.16, M.ochre, 4);
    b.rod(apex, tip, 0.092, M.iron, 3);
    return;
  }
  for (const sign of [-1, 1]) {
    b.rod([sign * 0.74, 3.62, -1.37], apex, 0.093, M.ochre, 4);
    b.rod([sign * 0.37, 3.62, 0.29], apex, 0.086, M.brass, 4);
    b.rod(apex, truss(1, sign, 0.65), 0.029, M.cable, 4);
    const segments = b.fine ? 9 : 3;
    for (let i = 0; i < segments; i++) {
      const t = i / segments, p = (i + 1) / segments;
      const side = i % 2 ? -1 : 1;
      for (const s of [-1, 1]) b.rod(truss(t, sign, s), truss(p, sign, s), 0.074, M.brass, 4, 0.068, false);
      b.rod(truss(t, sign, side), truss(p, sign, -side), 0.049, M.ochre, 4, 0.049, false);
      if (b.fine) b.rod(truss(t, sign, sign), truss(t, -sign, sign), 0.043, M.ochre, 4);
    }
    b.rod(truss(1, sign, 0), [tip[0] + sign * 0.113, 4.43, tip[2]], 0.024, M.cable, 4);
  }
  b.box(tip[0], 4.14, tip[2], 0.37, 0.34, 0.24, M.brass);
  b.rod([0.27, 4.14, 6.04], [0.27, 3.89, 6.04], 0.058, M.iron, 5);
  if (b.fine) {
    b.rod([0.27, 3.89, 6.04], [0.38, 3.77, 6.04], 0.07, M.coal, 6);
    b.rod([0.38, 3.77, 6.04], [0.54, 4.0, 6.04], 0.062, M.coal, 6, 0.014);
    for (let i = 0; i < 10; i++) b.box(-1.25, 0.37 + i * 0.27, -0.51, 0.064, 0.049, 0.56, M.iron);
    for (const z of [-0.79, -0.23]) b.box(-1.25, 0.28, z, 0.081, 2.96, 0.073, M.iron);
  }
}

export function mooringPost(b: Kit, x: number, z: number, y: number): void {
  b.box(x, y, z, 0.46, 0.078, 0.4, M.block);
  b.post(x, y + 0.06, z, 0.115, 0.38, M.iron, 7, 0.13);
  b.post(x, y + 0.42, z, 0.17, 0.085, M.iron, 7);
  if (b.fine) for (let i = 0; i < 3; i++) b.post(x, y + 0.15 + i * 0.054, z, 0.162, 0.046, M.rope, 8);
}

// These coordinates are shared with embarking actors and gangways.
export const QUAY = { front: 5.37, lane: .45, grade: .54 };
export const WHARF = { front: 3.7, lane: .95, grade: .54 };

export function waterfront(b: Kit, harbour: boolean): void {
  const { front, grade: h, lane } = harbour ? QUAY : WHARF;
  const w = harbour ? 15.1 : 7.7, d = front * 2, half = w / 2;
  b.box(0, -3.55, 0, w - 0.18, h + 3.41, d - 0.19, M.block);
  b.box(0, h - 0.19, 0, w, 0.19, d, M.stone, harbour ? M.paving : M.oak);
  if (b.medium) {
    const n = Math.round(w / 2.3);
    for (let i = 0; i < n; i++) {
      const x = w * ((i + 0.5) / n - 0.5);
      b.box(x, -1.4, front + 0.02, 0.23, 1.86, 0.21, M.wood);
      if (Math.abs(x - lane) >= 2.45) mooringPost(b, x, front - 0.43, h);
    }
    if (b.fine) {
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 4; i++) b.box(sign * half, -1.4, (i - 1.5) * 1.71, 0.16, 1.86, 0.22, M.wood);
        b.box(sign * (half - 0.14), h, 0, 0.28, 0.086, d, M.chalk);
      }
      for (let i = 0; i < n * 2; i++) b.box(((i + 0.5) / (n * 2) - 0.5) * w, h, front - 0.132,
        w / (n * 2) - 0.04, 0.074, 0.27, M.chalk);
    }
    for (let i = 0; i < (harbour ? 5 : 1); i++) {
      const p = i % 2;
      const x = harbour ? half - 0.89 - (i >> 1) * 1.07 : -2.58, z = harbour ? -0.5 - p * 1.05 : 2.42;
      cargo(b, x, h, z);
      if (i % 3 === 1) cargo(b, x, h + 0.82, z, 0.87, 0.74, 0.66, M.canvas);
    }
    lightPost(b, -half + 0.53, h, -front + 0.73);
  }
  if (harbour) {
    for (const z of [1.01, 3.33]) b.box(0, h, z, w - 0.67, 0.04, 0.1, M.iron);
    b.place(-4.22, h + 0.04, 2.15, -1.22, 0.96, dockCrane.bind(null, b));
  } else {
    b.box(-2.51, h, -0.63, 2.33, 2.12, 3.96, M.wood);
    b.roof(-2.51, h + 2.12, -0.63, 2.68, 0.85, 4.38, M.zinc);
    if (b.medium) {
      b.box(-2.51, h, 1.37, 1.82, 1.83, 0.12, M.coal);
      for (const s of [-1, 1]) b.box(-2.51 + s * 0.82, h, 1.49, 0.69, 1.87, 0.095, M.shutter);
    }
  }
}

export function lighthouse(b: Kit): void {
  b.post(0, -1.16, 0, 2.8, 1.93, M.block, 8, 2.26);
  const sides = b.fine ? 16 : b.medium ? 10 : 6;
  for (let i = 0; i < 5; i++) {
    b.post(0, 0.7 + 1.47 * i, 0, 1.88 - i * 0.176, 1.47, i === 1 || i === 3 ? M.red : M.ivory, sides, 1.704 - i * 0.176);
  }
  b.post(0, 8.04, 0, 1.23, 0.42, M.iron, sides, 1.52);
  b.post(0, 8.43, 0, 0.89, 1.51, M.lamp, sides);
  b.post(0, 9.91, 0, 1.17, 0.88, M.red, sides, 0.19);
  if (b.medium) {
    b.box(0, 0.74, 1.83, 0.89, 1.87, 0.17, M.shutter);
    for (let i = 0; i < 8; i++) b.place(0, 0, 0, i * Math.PI / 4, 1, () => {
      b.box(0, 8.43, 0.87, 0.084, 1.61, 0.094, M.iron);
      b.box(0, 8.42, 1.32, 0.074, 0.77, 0.074, M.iron);
      b.box(0, 9.19, 1.32, 1.13, 0.063, 0.08, M.iron);
      if (b.fine && i % 2) b.box(0, 4.07, 1.39, 0.38, 0.81, 0.18, M.glass);
    });
    b.post(0, 10.75, 0, 0.089, 0.74, M.iron, 6, 0.045);
  }
}
