import { M } from '../../shaders/scenery-materials';
import { barrelRoof, cargo, chimney, fence, hall, lightPost } from './architecture';
import { garden, GRADE, terrace } from './grounds';
import { Kit, type Point } from './kit';
import { bay } from './workshops';

/** Earth-covered barrel vaults are sunk into continuous planted banks. */
function store(b: Kit, covered: boolean): void {
  const w = 4.27, d = 4.11;
  b.box(0, -0.15, 0, w, 1.78, d, M.stone, M.concrete);
  barrelRoof(b, 0, 1.6, 0, w + 0.17, d + 0.29, 1.43, covered ? M.turf : M.zinc);
  bay(b, 0, 0.023, d / 2, 1.98, 1.69);
  if (covered) {
    for (const s of [-1, 1]) {
      const x = w / 2 * s;
      b.face([[x * 1.25, 0, 2.42], [x * 1.25, 0, -2.35], [x * 0.85, 2.43, -2.15],
        [x * 0.85, 2.43, 2.15]], M.moss, [s, 0.24, 0]);
      b.face([[x * 1.25, 0, 2.42], [x * 0.85, 2.43, 2.15], [x * 0.76, 0, 2.12]], M.turf, [0, 0, 1]);
      if (b.medium) for (let i = 0; i < (b.fine ? 6 : 2); i++) {
        b.oval([x * 0.78, 2.31, i * 0.67 - 1.68], [0.54, 0.36, 0.49], i % 2 ? M.olive : M.undergrowth, 6, 3, 0.53, 32 + i);
      }
    }
  }
  if (b.fine) {
    const arc = (i: number): Point => [2.21 * Math.cos(i * Math.PI / 12), 1.61 + 1.42 * Math.sin(i * Math.PI / 12), 2.22];
    for (let i = 0; i < 12; i++) b.rod(arc(i), arc(i + 1), 0.165, M.stone, 4);
    b.box(0, 2.4, 2.21, 0.64, 0.24, 0.12, M.coal);
  }
}

export function ordnance(b: Kit, level: number): void {
  terrace(b, 0, 0, 15.83, 11.8, M.olive);
  b.place(0, GRADE, 0, 0, 1, () => {
    b.box(0, 0, 0.08, 2.85, 0.028, 11.46, M.dirt);
    b.box(0, 0.026, -0.16, 12.79, 0.029, 1.63, M.dirt);
    hall(b, -4.18, 0, -3.12, 5.07, 2.95, 3.93, M.brick, M.slate, 1, 0.28, false);
    bay(b, -4.18, 0.06, -1.12, 2.45, 2.18);
    chimney(b, -5.91, 3.01, -3.65, 2.22, 0.38);
    if (level >= 2) {
      if (level === 2) hall(b, 4.08, 0, -3.13, 4.47, 2.43, 3.86, M.wood, M.tile);
      else b.place(4.08, 0, -3.08, 0, 1, () => store(b, level > 3));
    }
    if (level >= 3) {
      b.place(-4.39, 0, 3.01, 0, 0.96, () => store(b, level > 3));
      b.box(-2.47, 0.011, 5.38, 4.79, 0.031, 0.99, M.dirt);
    }
    if (level >= 5) {
      b.place(4.44, 0, 3.01, 0, 0.96, () => store(b, true));
      for (const s of [-1, 1]) {
        b.box(1.68 * s, 0, 2.98, 0.49, 1.31, 4.71, M.stone, M.turf);
        b.box(4.89 * s, 0, 0.49, 4.27, 1.29, 0.38, M.block, M.chalk);
        b.box(1.67 * s, 0, 5.14, 0.81, 1.99, 0.75, M.chalk);
      }
    }
    if (b.medium) {
      fence(b, 0, -5.61, 14.64);
      for (const s of [-1, 1]) b.place(s * 7.58, 0, 0, Math.PI / 2, 1, () => fence(b, 0, 0, 10.91));
      if (level < 5) garden(b, 4.56, 3.59, 3.65, true);
      if (level < 3) garden(b, -4.32, 3.69, 4.36);
      lightPost(b, 1.53, 0, -0.02, 2.9);
      for (let i = 0; i < 2; i++) cargo(b, -4.14 + i * 1.08, 0.01, 0.01);
    }
  });
}
