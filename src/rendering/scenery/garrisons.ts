import { M } from '../../shaders/scenery-materials';
import { arch, cargo, facade, fence, hall, lightPost } from './architecture';
import { arcade, boundary, flagstaff, garden, GRADE, terrace } from './grounds';
import { Kit, type Point } from './kit';
import { tower } from './landmarks';

export function barracks(b: Kit, level: number): void {
  terrace(b, 0, 0, 17.84, 13.84, level >= 3 ? M.paving : M.dirt);
  b.place(0, GRADE, 0, 0, 1, () => {
    if (level >= 3) {
      b.box(0, 0, -0.12, 6.36, 0.048, 10.98, M.chalk);
      b.box(0, 0.043, -0.12, 5.72, 0.022, 10.26, M.paving);
      if (b.fine) for (let i = 0; i < 3; i++) for (const side of [-1, 1]) {
        b.box(1.33 * side, 0.064, -0.65 + i * 1.49, 1.06, 0.018, 0.051, M.line);
      }
      hall(b, 0, 0.02, -5.01, 6.97, level === 5 ? 4.81 : 2.6, 2.98, M.render, M.tile, level === 5 ? 2 : 1, 0.9);
    }
    flagstaff(b, -1.17, 0.053, -2.75);
    for (const side of [-1, 1]) {
      if (side === 1 && level === 1) {
        b.box(5.49, 0.01, -0.97, 4.87, 0.08, 10.76, M.turf);
        if (b.medium) {
          fence(b, 5.38, -5.89, 4.51);
          for (let i = 0; i < 3; i++) cargo(b, 4.21 + i * 0.84, 0.09, -4.94, 0.78);
          garden(b, 5.84, 3.43, 3.31, true);
        }
      } else {
        b.place(side * 5.71, 0, -0.87, side * Math.PI / 2, 1, () => {
          hall(b, 0, 0, 0, 10.24, 2.81, 4.18, M.plaster, M.roof, 1, 0.36);
          if (b.medium) for (const dx of [-1, 1]) {
            b.box(dx * 3.02, 3.42, -0.29, 0.44, 1.09, 0.45, M.brick);
            b.box(dx * 3.02, 4.49, -0.29, 0.51, 0.16, 0.57, M.eave);
          }
          if (level >= 4) {
            arcade(b, 9.15, 3.18, 5, 2.42, M.plaster);
            b.roof(0, 2.49, 2.91, 9.89, 0.54, 1.68, M.roof, 0.44);
          }
        });
        if (level < 5) garden(b, side * 5.55, 4.98, 3.55);
      }
    }
    if (level < 5) boundary(b, 16.93, 6.27, 4.12);
    else {
      for (const s of [-1, 1]) {
        hall(b, s * 5.98, 0, 5.56, 4.66, 2.41, 1.91, M.render, M.roof, 1, 0.57);
        b.box(s * 2.81, 0, 5.5, 1.72, 3.86, 2.18, M.brick, M.stone);
        if (b.medium) lightPost(b, s * 2.78, 0, 6.73, 2.27);
      }
      arch(b, 0, 2.67, 5.52, 4.01, 1.1, 1.94, M.render);
      b.box(0, 3.86, 5.5, 7.51, 1.86, 2.23, M.plaster, M.chalk, true);
      b.place(0, 3.88, 6.64, 0, 1, () => facade(b, 6.73, 1.76, 1, 4, false, false, false));
      b.roof(0, 5.67, 5.51, 8.11, 1.45, 2.85, M.roof, 0.89);
    }
  });
}

export function recruitmentOffice(b: Kit, level: number): void {
  terrace(b, 0, 0, 13.82, 11.83);
  const lift = level > 1 ? 1.28 : 0.08;
  const w = level >= 4 ? 11.68 : 8.64;
  const height = level >= 3 ? 4.67 : 3.48;
  b.place(0, GRADE, 0, 0, 1, () => {
    b.box(0, -0.08, -2.2, w + 0.72, lift + 0.11, 5.75, M.block, M.chalk);
    hall(b, 0, lift, -2.56, w, height, 4.41, M.plaster, M.tile, level >= 3 ? 2 : 1, 1.97);
    if (level === 1) {
      if (b.medium) {
        b.box(0, 2.38, -0.05, 2.8, 0.67, 0.34, M.shutter, M.trim);
        b.box(0, 2.64, 0.13, 1.67, 0.07, 0.07, M.brass);
      }
      flagstaff(b, -2.87, 0, 1.53);
    } else {
      const count = b.fine ? 8 : b.medium ? 4 : 1;
      for (let i = 0; i < count; i++) {
        const d = 3.38 - i * 2.69 / count;
        b.box(0, 0.01 + lift * i / count, 0.53 + d / 2, 3.67, lift / count, d, M.stone, M.chalk);
      }
      for (const sign of [-1, 1]) {
        b.box(sign * 2, 0, 1.78, 0.43, 0.58, 3.89, M.block, M.chalk);
        b.box(sign * 2, 0, 0.73, 0.42, 1.39, 2.11, M.block, M.chalk);
        if (b.medium) {
          b.rod([sign * 2, 2.15, 0.68], [sign * 2, 0.93, 3.86], 0.112, M.brass, 5);
          b.post(sign * 2, 0.08, 3.73, 0.17, 0.98, M.iron, 6);
        }
      }
      if (level >= 3) b.place(0, lift, -1.04, 0, 0.69, () => tower(b));
      b.box(0, lift, 0.41, 3.99, 0.099, 1.78, M.chalk);
      b.box(0, lift + 0.09, 0.38, 1.67, 2.17, 0.18, M.wood);
      b.box(0, lift + 2.69, 0.49, 4.29, 0.33, 1.97, M.trim, M.chalk, true);
      b.roof(0, lift + 3, 0.53, 4.61, 0.71, 2.22, M.copper, 0.76, M.trim);
      for (const dx of [-1.86, -1.27, 1.27, 1.86]) {
        b.post(dx, lift, 1.19, 0.159, 2.76, M.trim, b.fine ? 9 : 4, 0.128);
        if (b.fine) for (const y of [0.04, 2.49]) b.box(dx, lift + y, 1.19, 0.46, 0.23, 0.46, M.chalk);
      }
    }
    for (const s of [-1, 1]) {
      if (level >= 4 && (s < 0 || level === 5)) b.place(s * 5.24, 0, 1.43, s * Math.PI / 2, 1, () => {
        hall(b, 0, 0, 0, 4.78, 3.58, 2.42, M.render, M.tile, 1, 0.91);
        if (level === 5) {
          arcade(b, 4.84, 2.04, 3, 2.77, M.trim);
          b.roof(0, 2.81, 1.84, 5.34, 0.63, 1.26, M.copper, 0.46);
        }
      });
      garden(b, s * 4.65, level >= 4 ? 4.94 : 2.89, 2.78, level < 4);
      if (b.medium) lightPost(b, s * 2.83, 0, 4.93, 2.61);
    }
    if (level === 5) b.box(0, 0, 4.87, 4.71, 0.04, 1.83, M.chalk);
  });
}

/** Layered bastions around a lowered central square. Split the south face
 * for the arched entry, with the same throat at every level. */
export function fort(b: Kit, level: number): void {
  const h = [0, 1.24, 1.78, 2.28, 3.19, 3.72][level];
  const angular = level >= 3;
  type XZ = [number, number];
  const edge: XZ[] = angular
    ? [[1.61, 5.92], [4.59, 5.92], [7.77, 7.25], [8.72, 4.89], [7.36, 3.16], [7.36, -3.16], [8.72, -4.89], [7.77, -7.25], [4.59, -5.92]]
    : [[1.61, 5.92], [4.58, 5.92], [7.08, 3.12], [7.08, -3.12], [4.58, -5.92]];
  edge.push(...edge.slice().reverse().map(([x, z]): XZ => [-x, z]));
  const at = (i: number, f: number, y: number): Point => {
    const [x, z] = edge[i];
    return [(i === 0 || i === edge.length - 1) ? x : x * f, y, z * f];
  };
  for (let i = 1; i < edge.length; i++) {
    const section = (r: number, y: number, R: number, Y: number, mat: number) => {
      b.face([at(i - 1, r, y), at(i, r, y), at(i, R, Y), at(i - 1, R, Y)], mat);
    };
    section(1.13, -2.09, 1.12, 0.26, M.block);
    if (level === 5) {
      section(1.12, 0.26, 1.07, 1.31, M.moss);
      section(1.07, 1.31, 0.924, 1.38, M.turf);
      section(0.924, 1.38, 0.901, h - 0.19, M.stone);
      section(0.901, h - 0.19, 0.89, h, M.chalk);
    } else section(1.12, 0.26, 0.89, h, angular ? M.stone : M.olive);
    section(0.89, h, 0.79, h + 0.26, M.moss);
    section(0.79, h + 0.26, 0.68, h + 0.27, M.turf);
    if (level > 3) {
      section(0.68, h + 0.27, 0.67, h - 0.31, M.chalk);
      section(0.67, h - 0.31, 0.56, h - 0.37, M.paving);
      section(0.56, h - 0.37, 0.56, 0.06, M.block);
    } else section(0.68, h + 0.27, 0.54, 0.03, M.block);
    if (b.medium && level >= 4 && i % 2 === 0) {
      const [x, y, z] = at(i, 0.56, 0);
      b.box(x, y, z, 0.43, h - 0.21, 0.47, M.stone, M.chalk);
    }
  }
  for (const i of [0, edge.length - 1]) {
    b.face([at(i, 1.12, -1.4), at(i, 0.89, h), at(i, 0.68, h + 0.27), at(i, 0.54, -1.4)], M.block, [i ? 1 : -1, 0, 0]);
  }
  b.box(0, -2.39, 0, 10.74, 2.59, 8.46, M.block, M.paving);
  b.box(0, -1.9, 5.64, 3.61, 2.11, 4.89, M.block, M.dirt);
  if (level >= 2) {
    const top = 3.41 + 0.26 * (level - 2);
    for (const side of [-1, 1]) {
      b.box(1.82 * side, -0.29, 5.36, 0.96, top + 0.29, 3.64, M.stone);
      if (b.medium) {
        for (let j = 0; j < 4; j++) b.box(1.82 * side, j * 0.62 + 0.19, 7.23, 1.06, 0.39, 0.18, M.chalk);
        b.box(1.82 * side, 2.54, 7.17, 0.32, 0.47, 0.39, M.lamp);
      }
    }
    arch(b, 0, 2.02, 5.37, 2.74, 1.17, 3.54, M.block);
    b.box(0, 3.29, 5.36, 4.66, top - 3.26, 3.66, M.stone);
    b.box(0, top, 5.36, 4.99, 0.23, 4.09, M.chalk, angular ? M.turf : M.paving);
    if (b.fine) {
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (i + 0.5) / 7;
        b.rod([1.43 * Math.cos(a), 2.04 + Math.sin(a) * 1.19, 7.17],
          [1.79 * Math.cos(a), 2.04 + Math.sin(a) * 1.44, 7.17], 0.21, M.chalk, 4);
      }
    }
  }
  flagstaff(b, -2.86, 0.18, -1.76, 3.88 + 0.38 * level);
  if (level >= 4) hall(b, 0.48, 0.24, -2.03, 4.55, 2.63, 2.59, M.render, M.slate, 1, 0.32);
  if (b.medium) {
    for (let i = 0; i < 3; i++) cargo(b, i < 2 ? 2.53 + i * 0.9 : 2.84, 0.21 + (i < 2 ? 0 : 0.85), 0.65);
    if (level > 2) for (const s of [-1, 1]) lightPost(b, s * 2.77, 0.11, 2.62, 2.14);
  }
}
