import { M } from '../../shaders/scenery-materials';
import { cargo, fence, hall, lightPost } from './architecture';
import { boundary, garden, GRADE, sash, terrace } from './grounds';
import { Kit } from './kit';
import { gantry, handcart } from './steelwork';
import { dockCrane, mooringPost } from './waterfront';
import { bay } from './workshops';

/** Keep the western bollards and lower quay access clear on every upgrade.
 * The service footpath and slip are aligned with the site's local z axis. */
export const WHARF_LANE = -6.47;
export const WHARF_EDGE = 7.94;

export function shipyard(b: Kit, level: number): void {
  const dock = level >= 4;
  const inner = dock ? 3.11 : 2.37;
  terrace(b, 0, -4.74, 21.97, 6.42, M.concrete);
  for (const s of [-1, 1]) {
    const width = 10.98 - inner;
    const x = (inner + width * 0.5) * s;
    terrace(b, x, 3.17, width, 9.54, M.paving);
    if (b.medium) {
      for (let j = 0; j < 5; j++) {
        const z = j * 2.07 - 1.08;
        b.box(10.92 * s, -2.5, z, 0.21, 2.69, 0.24, M.wood);
        b.box(s * (inner + 0.09), -2.59, z, 0.29, 2.71, 0.39, M.block, M.stone);
        if (j % 2 === 0) mooringPost(b, s * (inner + 0.51), z, GRADE);
      }
      mooringPost(b, s * 10.11, 7.32, GRADE);
      lightPost(b, s * 10.36, GRADE, -1.52, 2.88);
    }
    if (b.fine) for (let i = 0; i < 9; i++) {
      b.box(s * (inner + 0.081), GRADE, -0.94 + i * 1.01, 0.28, 0.081, 0.96, M.chalk);
      b.box(s * (inner + (i + 0.5) * width / 9), -1.8, 7.92, 0.31, 1.89, 0.23, M.wood);
    }
    if (dock) {
      for (let i = 0; i < 3; i++) {
        b.box(s * (inner - 0.21 - i * 0.41), -3.21, 2.74, 0.51, 3.13 - i * 0.29, 8.79, M.stone, M.concrete);
      }
    }
  }
  // Inclined wooden cradle slides into the water between the two quays.
  const front = dock ? 4.76 : 7.56;
  const incline = (z: number) => GRADE + 0.052 - (z + 1.45) * (dock ? 0.235 : 0.16);
  b.face([[-2.24, incline(front), front], [2.24, incline(front), front],
    [2.24, incline(-1.69), -1.69], [-2.24, incline(-1.69), -1.69]], M.wood);
  if (b.medium) {
    for (const s of [-1, 1]) b.rod([s * 1.27, GRADE + 0.09, -6.46], [s * 1.27, GRADE + 0.09, -1.54], 0.091, M.iron, 5);
    for (let i = 0; i < (b.fine ? 18 : 8); i++) {
      const z = -1.42 + (front + 1.42) * i / (b.fine ? 18 : 8);
      b.box(0, incline(z) + 0.012, z, 4.56, 0.093, 0.29, i % 2 ? M.oak : M.fence);
    }
    for (const s of [-1, 1]) b.rod([s * 1.27, incline(-1.54) + 0.11, -1.54],
      [s * 1.27, incline(front) + 0.11, front], 0.095, M.iron, 5);
  }
  b.place(0, GRADE, 0, 0, 1, () => {
    hall(b, -9.51, 0, -5.34, 2.35, 3.04, 3.9, M.render, M.roof, 1, 0.21);
    if (level >= 2) {
      b.box(0, 0, -4.86, 6.69, 4.36, 5.24, M.brick);
      b.place(0, 4.34, -4.86, Math.PI / 2, 1, () => b.roof(0, 0, 0, 5.74, 2.21, 7.26, M.slate, 0, M.brick));
      bay(b, 0, 0.05, -2.2, 4.4, 3.39, true);
      for (const s of [-1, 1]) b.place(3.35 * s, 0, -4.86, -s * Math.PI / 2, 1,
        () => { for (const u of [-1.21, 1.21]) sash(b, u, 0.94, 0, 1.33, 2.14, M.trim); });
    }
    if (level >= 3) {
      for (const x of [6.06, 8.52]) b.box(x, 0.013, 2.12, 0.117, 0.074, 10.93, M.iron);
      b.place(7.31, 0.043, 2.69, 0.67, 1.17, () => dockCrane(b));
    }
    if (level >= 4) {
      b.place(0, 0, 0.5, 0, 1, () => gantry(b, 8.35, 6.99));
      hall(b, 6.27, 0, -5.19, 4.48, 3.51, 4.11, M.stone, M.slate, 1, 0.15);
    }
    if (level === 5) {
      b.place(0, 0, 5.24, 0, 1, () => gantry(b, 8.35, 7.86, M.ochre));
      for (const s of [-1, 1]) b.box(s * 4.21, 0.03, 2.74, 0.16, 0.056, 9.17, M.iron);
    }
    if (b.medium) {
      for (let i = 0; i < 5; i++) cargo(b, -9.67 + (i % 2) * 0.84, i === 4 ? 0.83 : 0, -0.28 + ((i >> 1) % 2) * 1.18);
      b.place(-9.51, 0, 3.84, 0, 0.91, () => handcart(b));
      if (level < 3) for (let i = 0; i < 3; i++) cargo(b, 6.23 + i * 1.11, 0, -1.58, 1.07, 2.39, 1.21);
      if (level < 2) fence(b, 0, -7.34, 8.44);
    }
  });
}

export function missileSite(b: Kit, level: number): void {
  terrace(b, 0, 0, 16.74, 14.77, M.concrete);
  b.place(0, GRADE, 0, 0, 1, () => {
    b.post(0, 0, 0.96, 5.19, 0.09, M.granite, b.fine ? 36 : 12);
    b.post(0, 0.08, 0.96, 4.71, 0.026, M.line, b.fine ? 36 : 12);
    b.post(0, 0.1, 0.96, 4.53, 0.047, M.concrete, b.fine ? 36 : 12);
    if (b.medium) {
      b.post(0, 0.143, 0.96, 2.57, 0.029, M.ivory, 24);
      b.post(0, 0.166, 0.96, 2.38, 0.021, M.stone, 24);
      b.box(0, 0.189, 0.96, 3.92, 0.022, 0.129, M.line);
      b.box(0, 0.204, 0.96, 0.13, 0.026, 3.93, M.line);
    }
    if (level >= 2) {
      hall(b, -5.8, 0, -4.6, 3.34, 2.74, 3.72, M.plaster, M.slate, 1, 0.76);
      b.post(-6.47, 3.26, -4.63, 0.046, 2.41, M.iron);
    }
    if (level >= 3) {
      if (level === 5) {
        b.place(0, 0, -1.19, 0, 1, () => gantry(b, 11.01, 10.81, M.red));
        if (b.medium) for (const s of [-1, 1]) {
          b.box(s * 5.56, 0, -0.99, 0.19, 0.085, 11.12, M.iron);
          b.post(s * 5.52, 11.16, -1.19, 0.1, 0.78, M.iron);
          b.post(s * 5.52, 11.93, -1.19, 0.14, 0.28, M.lamp);
        }
      } else b.place(0.69, 0, -4.31, 0, 1, () => gantry(b, 5.13, 7.14, M.red, false));
    }
    if (level >= 4) {
      b.box(5.99, 0, -4.89, 3.14, 2.96, 3.61, M.render, M.slate);
      bay(b, 5.99, 0.06, -3.06, 1.84, 2.16);
      b.box(0.65, 0, -6.26, 6.11, 1.99, 1.63, M.block, M.concrete);
      if (b.medium) for (const x of [-1.34, 0.62, 2.63]) b.box(x, 1.26, -5.41, 1.57, 0.49, 0.17, M.deepGlass);
    }
    boundary(b, 15.53, 6.87, 4.81);
    for (const s of [-1, 1]) {
      lightPost(b, s * 7.73, 0, 0.41, 3.68);
      if (b.medium) {
        garden(b, s * 5.71, 5.77, 2.98);
      }
      if (level === 5) b.place(s * 8.07, 0, 0, Math.PI / 2, 1, () => fence(b, 0, 0, 13.88, 0, M.iron));
    }
  });
}
