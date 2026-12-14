import { M } from '../../shaders/scenery-materials';
import { cargo, chimney, hall, lightPost } from './architecture';
import { boundary, garden, GRADE, sash, terrace } from './grounds';
import { Kit, type Point } from './kit';
import { waterTower } from './landmarks';
import { gantry, handcart } from './steelwork';
import { bay, sawtooth } from './workshops';

function flue(b: Kit, x: number, z: number, h: number): void {
  chimney(b, x, -0.33, z, h + 0.33, 0.88);
  if (b.medium) for (let i = 0; i < 2; i++) {
    const y = h * (0.705 + i * 0.142);
    b.post(x, y, z, 0.722 - i * 0.04, h * 0.064, M.chalk, b.fine ? 12 : 6, 0.694 - i * 0.04);
  }
}

function pipe(b: Kit, from: Point, via: Point, to: Point, size = 0.22): void {
  if (b.far) return;
  b.rod(from, via, size, M.zinc, 8);
  b.oval(via, [size, size, size], M.zinc);
  b.rod(via, to, size, M.zinc, 8);
  if (!b.fine) return;
  for (const end of [from, to]) {
    const at = (t: number) => via.map((c, i) => c + (end[i] - c) * t) as Point;
    for (const f of [0.15, 0.77]) b.rod(at(f), at(f + 0.034), size * 1.27, M.iron, 8);
  }
}

function assemblyHall(b: Kit, i: number, count: number, level: number): void {
  const depth = level < 3 ? 7.42 : 8.77;
  const h = i === 1 && level > 3 ? 6.24 : 4.52;
  const z = 2.48 - depth / 2;
  b.box(0, -0.18, z, 5.4, h + 0.18, depth, M.brick);
  b.place(0, h, z, Math.PI / 2, 1, () => {
    if (level < 3) b.roof(0, 0, 0, depth + 0.61, 1.32, 5.41, M.zinc, 0, M.brick);
    else sawtooth(b, 0, 0, 0, depth + 0.37, 5.4, 1, 1.94);
  });
  bay(b, 0, 0.02, 2.51, 3.44, 3.18, i === 0);
  if (!b.medium) return;
  b.box(0, h - 0.31, 2.54, 5.28, 0.17, 0.31, M.stone);
  b.box(0, h - 0.99, 2.52, 3.55, 0.53, 0.21, M.deepGlass);
  if (b.fine) for (let j = -3; j <= 3; j++) b.box(j * 0.45, h - 1.01, 2.66, 0.052, 0.58, 0.076, M.iron);
  for (const s of [-1, 1]) b.box(s * 2.51, 0, 2.52, 0.41, h + 0.16, 0.47, M.brick, M.trim);
  for (const side of [-1, 1]) {
    if (side < 0 ? i !== 0 : i !== count - 1) continue;
    b.place(side * 2.71, 0, z, -side * Math.PI / 2, 1, () => {
      for (const dx of [-2.49, 0, 2.49]) sash(b, dx, 0.92, 0, 1.33, 2.31, M.stone);
    });
  }
  b.box(0, 0.01, 4.6, 3.89, 0.046, 3.88, M.granite);
  if (b.fine) for (const s of [-1, 1]) b.box(s * 1.13, 0.056, 4.52, 0.115, 0.045, 3.86, M.iron);
}

export function tankPlant(b: Kit, level: number): void {
  terrace(b, 0, 0, 19.8, 14.86, M.concrete);
  b.place(0, GRADE, 0, 0, 1, () => {
    const count = level === 1 ? 1 : level >= 5 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      b.place(-5.34 + i * 5.4, 0, 0, 0, 1, () => assemblyHall(b, i, count, level));
    }
    if (level >= 4) b.place(-2.61, 0, 4.55, 0, 1, () => gantry(b, 10.66, 5.49));
    if (level === 5) {
      flue(b, 8.93, -5.67, 10.11);
      b.box(5.63, 3.58, -1.87, 6.61, 1.21, 2.32, M.zinc, M.slate);
      b.box(8.64, 0, -0.19, 1.85, 3.62, 6.08, M.render, M.slate);
      pipe(b, [7.87, 5.07, -2.5], [8.97, 5.07, -2.5], [8.97, 5.07, -5.54]);
    } else {
      hall(b, 5.99, 0, -3.66, 4.51, 3.47, 3.92, M.render, M.tile);
      if (b.medium) for (let i = 0; i < 3; i++) cargo(b, 4.06 + i * 1.18, 0, 0.21);
    }
    if (b.medium) {
      garden(b, 6.47, 5.96, 2.87);
      lightPost(b, 8.99, 0, 5.91);
      lightPost(b, -9.03, 0, 5.81);
      b.place(level < 4 ? 0.84 : 4.97, 0, 4.24, 0, 1, () => handcart(b));
    }
  });
}

export function industry(b: Kit, level: number): void {
  terrace(b, 0, 0, 17.78, 13.8, M.paving);
  b.place(0, GRADE, 0, 0, 1, () => {
    const h = level < 3 ? 4.81 : 5.81;
    const front = 1.54;
    b.box(-0.64, -0.37, -1.41, 9.68, h + 0.37, 5.9, M.brick);
    b.roof(-0.64, h, -1.41, 10.16, 1.41, 6.4, M.slate, 0.02, M.brick);
    if (b.medium || level >= 3) {
      b.box(-0.64, h + 0.78, -1.41, 8.76, 1.14, 2.43, M.deepGlass);
      b.roof(-0.64, h + 1.89, -1.41, 9.23, 0.61, 2.64, M.zinc, 0, M.brick);
    }
    if (b.medium) {
      b.box(-0.64, h - 0.49, front, 9.89, 0.22, 0.41, M.chalk);
      for (let i = 0; i < 5; i++) {
        const x = -4.44 + i * 1.89;
        sash(b, x, 1.13, front + 0.07, 1.14, h - 2.73, M.zinc);
        b.box(x - 0.96, 0, front + 0.03, 0.29, h - 0.53, 0.44, M.brick);
        if (b.fine) for (const j of [-1, 0, 1]) b.box(x * 0.93 + j * 0.55, h + 0.82, -0.19, 0.054, 1.06, 0.093, M.iron);
      }
      for (const s of [-1, 1]) b.place(-0.64 + s * 4.86, 0, -1.41, -s * Math.PI / 2, 1, () => {
        for (const dx of [-1.76, 0, 1.76]) sash(b, dx, 1, 0, 1.24, h - 2.71);
      });
    }
    if (level > 1) {
      flue(b, -6.89, -4.89, 10.37);
      pipe(b, [-6.89, 4.39, -4.77], [-6.89, 4.39, -2.53], [-5.32, 4.39, -2.53], 0.43);
    }
    if (level > 2) {
      hall(b, -5.63, 0, 2.42, 4.84, 3.09, 3.86, M.brick, M.zinc, 1, 0, false);
      bay(b, -5.63, 0, 4.38, 2.21, 2.39);
      for (let i = 0; i < 2; i++) pipe(b, [-4.26, 1.69 + i * 0.51, 3.22], [-1.27, 1.69 + i * 0.51, 3.22], [-1.27, 1.69 + i * 0.51, 1.49], 0.186);
    }
    if (level > 3) flue(b, -4.52, -5.66, 12.15);
    if (level > 4) {
      b.place(6.27, 0, -3.29, 0, 1.09, () => waterTower(b));
      b.box(5.91, -0.1, 1.98, 3.59, 3.78, 5.17, M.brick);
      sawtooth(b, 5.91, 3.68, 1.98, 3.81, 5.44, 2, 1.22);
      bay(b, 5.91, 0, 4.58, 2.02, 2.74);
    }
    boundary(b, 16.31, 6.27, 4.84);
    if (b.medium) {
      if (level < 5) garden(b, 5.26, 4.88, 4.53, true);
      if (level < 3) garden(b, -5.46, 4.12, 3.89, true);
      b.place(0, 0, 4.72, 0, 1, () => handcart(b));
      for (let i = 0; i < 4; i++) cargo(b, 1.12 + (i % 3) * 0.94, i > 2 ? 0.84 : 0, 2.68, 0.88);
    }
  });
}
