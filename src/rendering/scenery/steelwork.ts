import { M } from '../../shaders/scenery-materials';
import { Kit, type Point } from './kit';

/** Portal crane. Cable, travelling carriage and load are a single rig.
 * The swing is local to the crossbeam and shared with the shadow pass. */
export function gantry(b: Kit, span: number, height: number, paint = M.ochre, movable = true): void {
  const beam = height - 0.79;
  const leg = span / 2;
  for (const s of [-1, 1]) {
    const x = leg * s;
    b.box(x, 0, 0, 0.86, 0.34, 2.86, M.iron);
    for (const q of [-1, 1]) {
      const at = (t: number, sign: number): Point =>
        [x + sign * (0.32 - t * 0.11), beam * t + 0.29, (1.22 - 0.83 * t) * q];
      if (b.far) b.rod(at(0, 0), at(1, 0), 0.28, paint, 4, 0.23);
      else for (const sign of [-1, 1]) {
        b.rod(at(0, sign), at(1, sign), 0.135, paint, 4, 0.112);
        if (b.fine) {
          const n = Math.ceil(beam / 1.24);
          for (let i = 0; i < n; i++) {
            const u = i / n, v = (i + 1) / n;
            b.rod(at(u, sign), at(v, -sign), 0.061, i % 2 ? paint : M.ivory, 4, 0.049, false);
          }
        }
      }
      if (b.medium) for (const side of [-1, 1]) b.rod(at(0.18, side), at(0.76, side).map((c, i) => i === 2 ? -c : c) as Point,
        0.061, paint, 4);
    }
    b.box(x, beam - 0.18, 0, 1.06, 0.31, 1.46, M.iron, paint);
  }
  if (b.far) {
    b.box(0, beam, 0, span + 1.27, 0.94, 0.98, paint, M.brass);
    return;
  }
  for (const q of [-1, 1]) {
    for (const y of [beam, beam + 0.92]) b.box(0, y, 0.51 * q, span + 1.27, 0.19, 0.19, paint, M.brass);
    const n = Math.ceil(span / (b.fine ? 0.72 : 1.27));
    for (let i = 0; i < n; i++) {
      const start = -leg + (i / n) * span, dy = i % 2 ? 0.94 : 0.08;
      b.rod([start, beam + dy, 0.51 * q], [start + span / n, beam + 1.02 - dy, 0.51 * q], 0.097, paint, 4);
    }
  }
  b.box(0, beam + 1.09, 0, span + 1.38, 0.118, 1.42, M.iron, M.chalk, true);
  if (b.fine) for (const side of [-1, 1]) {
    b.box(0, beam + 1.83, 0.62 * side, span + 1.28, 0.076, 0.065, paint);
    const n = Math.ceil(span / 1.53);
    for (let i = 0; i <= n; i++) b.box(-leg + i / n * span, beam + 1.17, 0.62 * side, 0.068, 0.72, 0.069, paint);
  }
  const rig = movable ? 256 : 0;
  b.box(0, beam - 0.35, 0, 1.61, 0.42, 1.32, M.tar + rig, M.zinc + rig, true);
  for (const side of [-1, 1]) {
    b.rod([side * 0.54, beam - 0.32, 0], [side * 0.063, beam * 0.41, 0], 0.041, M.cable + rig, 4);
  }
  b.box(0, beam * 0.41 - 0.19, 0, 0.43, 0.34, 0.22, M.brass + rig);
  if (b.fine) {
    b.box(leg * 0.69, beam - 1.36, 0.61, 1.26, 1.38, 1.09, paint, M.iron, true);
    b.box(leg * 0.69, beam - 1.08, 0.61, 1.32, 0.89, 1.14, M.window);
    for (let j = 0; j < 6; j++) {
      const p = (i: number): Point => [Math.cos(2.64 + 0.65 * i) * 0.147,
        beam * 0.41 - 0.29 + Math.sin(2.64 + 0.65 * i) * 0.17, 0];
      b.rod(p(j), p(j + 1), 0.057, M.iron + rig, 5);
    }
  }
}

/** A small local delivery, kept off the public road. Rendered as part of
 * the yard, without a selectable unit outline, level or country marking. */
export function handcart(b: Kit): void {
  if (!b.fine) return;
  const rig = 384;
  b.box(0, 0.42, 0, 1.22, 0.134, 0.78, M.oak + rig, M.wood + rig);
  for (const side of [-1, 1]) {
    b.rod([-0.14, 0.33, 0.39 * side], [-0.14, 0.33, 0.52 * side], 0.322, M.tar + rig, 10);
    b.rod([-0.14, 0.33, 0.51 * side], [-0.14, 0.33, 0.56 * side], 0.188, M.stone + rig, 8);
    b.rod([0.41, 0.45, 0.31 * side], [0.91, 1.07, 0.31 * side], 0.055, M.oak + rig);
  }
  b.box(-0.1, 0.52, 0, 0.92, 0.57, 0.64, M.fence + rig);
  b.box(-0.1, 0.72, 0, 0.95, 0.064, 0.66, M.iron + rig);
  b.box(1.23, 0.62, 0, 0.33, 0.69, 0.43, M.slate + rig, M.iron + rig);
  b.oval([1.16, 1.428, 0], [0.156, 0.219, 0.15], M.clay + rig);
  b.post(1.14, 1.56, 0, 0.2, 0.108, M.ochre + rig, 8, 0.142);
  for (const s of [-1, 1]) {
    b.rod([1.24, 1.22, 0.213 * s], [0.9, 1.031, 0.298 * s], 0.076, M.plaster + rig);
    b.rod([1.25, 0.7, 0.114 * s], [1.25, 0.081, 0.116 * s], 0.095, M.tar + rig + s * 64);
    b.box(1.22, 0.011, 0.116 * s, 0.237, 0.144, 0.163, M.coal + rig + s * 64);
  }
}
