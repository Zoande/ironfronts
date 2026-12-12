import { M } from '../../shaders/scenery-materials';
import { cargo, facade, hall, lightPost } from './architecture';
import { garden, GRADE, sash, terrace } from './grounds';
import { Kit, type Point } from './kit';
import { handcart } from './steelwork';

/** Taxi and undercarriage use the same runway and marks as the meshes.
 * The service apron is the clear strip between the sheds and threshold. */
export const RUNWAY = { y: GRADE + 0.065, z: 6.3, threshold: 21, parkingZ: -0.07, spacing: 12.6 } as const;

function windsock(b: Kit, depth: number): void {
  // Normalized anchor (-.415, -.286) is shared by the vertex shader.
  const x = -0.415 * 52, z = -0.286 * depth, rig = 192;
  b.box(x, 0, z, 0.91, 0.34, 0.91, M.block);
  b.post(x, 0.31, z, 0.097, 5.37, M.iron, 7, 0.058);
  if (b.medium) {
    for (let i = 0; i < 3; i++) b.post(x, 1.01 + 1.43 * i, z, 0.102, 0.71, M.chalk, 7);
    b.oval([x, 5.66, z], [0.14, 0.14, 0.14], M.brass);
  }
  const p = (i: number): Point => [x + 0.17 + i * 0.56, 5.5 - i * i * 0.023, z];
  for (let i = 0; i < 5; i++) b.rod(p(i), p(i + 1), 0.47 - i * 0.054,
    rig + (i % 2 ? M.ivory : M.red), b.fine ? 12 : 6, 0.416 - i * 0.054, false);
  if (b.fine) for (const side of [-1, 1]) b.rod([x, 5.53, z], [x + 0.19, 5.5 + side * 0.45, z], 0.034, M.iron + rig, 4);
}

function strip(b: Kit, grass: boolean, fuelCourt: boolean): void {
  const z = RUNWAY.z, width = 7.29;
  b.box(0, 0, z, 50, 0.065, width, M.stone, grass ? M.turf : M.road);
  if (!grass) b.box(0, 0.012, -0.25, 40, 0.049, 6.04, M.concrete);
  if (b.far) {
    b.box(0, 0.067, z, 41, 0.024, 0.29, M.line);
    return;
  }
  for (let i = -5; i <= 5; i++) b.box(i * 3.54, 0.065, z, 1.77, 0.023, 0.15, grass ? M.ivory : M.line);
  for (const s of [-1, 1]) {
    for (let i = -2; i <= 2; i++) b.box(22.37 * s, 0.067, z + i * 1.14, 2.35, 0.033, 0.43, M.ivory);
    b.box(0, 0.065, z + s * 3.39, 46.76, 0.026, 0.113, M.line);
    if (b.fine) {
      for (let i = -5; i <= 5; i++) {
        const x = i * 4.73;
        b.box(x, 0.03, z + s * 3.58, 0.29, 0.108, 0.17, M.iron);
        b.box(x, 0.132, z + s * 3.58, 0.16, 0.059, 0.13, M.lamp);
      }
      b.box(0, 0.102, z + 2.68 * s, 46, 0.013, 0.16, grass ? M.olive : M.tar);
    }
  }
  if (grass) return;
  for (const i of [-1, 0, 1]) {
    const x = i * RUNWAY.spacing;
    b.box(x, 0.06, -0.67, 2.97, 0.028, 0.109, M.line);
    b.box(x, 0.06, 0.74, 0.115, 0.029, 2.89, M.line);
  }
  if (fuelCourt) {
    for (const s of [-1, 1]) b.post(20.84 * s, 0, -0.46, 2.38, 0.073, M.granite, 12);
    if (b.fine) for (let i = 0; i < 3; i++) {
      b.post(23.98, 0.01, -4.62 - i * 0.95, 0.39, 1.04, M.copper);
      b.post(23.98, 0.37, -4.62 - i * 0.95, 0.397, 0.19, M.line);
    }
  }
}

/** Open, ribbed shell with actual depth. The doors slide to each side
 * below a curved fanlight. Shadows pass through the opening into the shed. */
function hangar(b: Kit, glazed: boolean, tall: boolean, factory: boolean): void {
  const h = tall ? 4.91 : 3.34, r = 5.99;
  const z = 3.43, rise = tall ? 3.03 : 2.32;
  const n = b.fine ? 18 : b.medium ? 10 : 6;
  const at = (i: number, t: number, lift = 0): Point =>
    [r * Math.cos(Math.PI * i / n), h + rise * Math.sin(Math.PI * i / n) + lift, t];
  const roof = factory ? M.slate : M.canvas, frame = factory ? M.trim : M.copper;
  b.box(0, 0, -z + 0.16, r * 2, h, 0.34, M.granite);
  b.box(0, 0, 0, r * 2, 0.103, z * 2, M.shadow);
  for (let i = 0; i < n; i++) {
    const material = factory && b.medium && (i % (b.fine ? 4 : 3) === 2) ? M.deepGlass : roof;
    const panel = [at(i, -z), at(i, z), at(i + 1, z), at(i + 1, -z)];
    b.face(panel, material, [0, 1, 0]);
    if (b.medium) b.face(panel.reverse(), M.iron, [0, -1, 0]);
    for (const side of [-1, 1]) b.face([[0, h, side * z], at(i, side * z), at(i + 1, side * z)],
      side < 0 ? M.iron : glazed ? M.deepGlass : roof, [0, 0, side]);
    if (b.medium) b.rod(at(i, z), at(i + 1, z), 0.153, frame, 5);
    if (b.fine) {
      for (const t of [-z, 0]) b.rod(at(i, t), at(i + 1, t), 0.082, M.zinc, 4);
      b.rod(at(i, -z, 0.01), at(i, z, 0.01), factory ? 0.081 : 0.041, frame, 5);
      if (i > 0) b.rod(at(i, z + 0.049), [at(i, 0)[0], h, z + 0.049], 0.042, frame, 4);
    }
  }
  for (const s of [-1, 1]) {
    b.box((r - 0.14) * s, 0, 0, 0.36, h, z * 2, factory ? M.brick : M.shutter);
    b.box(s * 4.62, 0.047, z + 0.11, 2.92, h, 0.31, factory ? M.zinc : M.canvas, M.iron);
    if (b.medium) {
      b.box(s * (r - 0.03), 0, z + 0.23, 0.32, h + 0.09, 0.45, frame);
      b.box(s * 3.13, 0, z + 0.27, 0.18, h, 0.13, frame);
      if (b.fine) {
        for (const side of [-1, 1]) b.rod([4.63 * s - side * 1.39, 0.045, z + 0.33], [4.63 * s + side * 1.39, h, z + 0.33],
          0.096, frame, 4);
        b.place(s * (r + 0.043), 0, 0, -s * Math.PI / 2, 1, () => {
          for (let i = -1; i <= 1; i++) sash(b, i * 2.04, 0.81, 0.02, 1.27, h - 1.94, frame);
        });
        b.box(s * 3.34, h - 0.39, z + 0.36, 0.44, 0.164, 0.161, M.lamp);
        for (const u of [-1, 0, 1]) cargo(b, 5.03 * s, 0.09, -1.36 + u * 1.14);
      }
    }
  }
  b.box(0, h - 0.18, z + 0.22, 12.49, 0.29, 0.47, frame, M.zinc, true);
  if (b.fine) for (let i = -4; i <= 4; i++) {
    const x = i * 1.14;
    b.rod([x, h + 0.08, z + 0.12], [x + 0.62, h + 0.86, z + 0.12], 0.065, frame, 4);
    b.rod([x + 0.62, h + 0.86, z + 0.12], [x + 1.14, h + 0.08, z + 0.12], 0.065, frame, 4);
  }
}

function tower(b: Kit, masonry: boolean): void {
  const y = masonry ? 8.89 : 6.51;
  if (masonry) {
    b.box(0, -0.13, 0, 3.81, y + 0.29, 3.82, M.brick, M.chalk);
    for (let j = 0; j < 4; j++) b.place(0, 0, 0, Math.PI * j / 2, 1, () => {
      b.place(0, 0, 1.92, 0, 1, () => facade(b, 2.79, y, 3, 2, false, false, j === 0));
      if (b.medium) for (const side of [-1, 1]) b.box(side * 1.61, 0, 1.94, 0.32, y, 0.34, M.trim);
    });
  } else {
    for (let j = 0; j < 4; j++) b.place(0, 0, 0, Math.PI * j / 2, 1, () => {
      b.rod([-1.97, 0, 1.97], [-1.42, y, 1.42], 0.22, M.iron, 4, 0.176);
      if (b.medium) for (const side of [-1, 1]) b.rod([side * 1.89, 0.29, 1.89], [-side * 1.46, y - 0.24, 1.46], 0.113, M.zinc, 4);
    });
    b.box(0, 0, 0, 2.97, 2.91, 2.97, M.render, M.slate);
    if (b.fine) for (let j = 0; j < 20; j++) b.box(0, 0.28 + j * 0.3, 2.01 - j * 0.023, 0.57, 0.045, 0.11, M.oak);
  }
  b.box(0, y - 0.09, 0, 4.91, 0.25, 4.91, M.iron, M.zinc, true);
  b.box(0, y + 0.14, 0, 3.57, 0.68, 3.57, M.plaster);
  b.box(0, y + 0.81, 0, 3.71, 1.37, 3.71, M.deepGlass);
  b.roof(0, y + 2.29, 0, 4.67, 0.89, 4.67, M.slate, 2.27);
  if (b.medium) for (let j = 0; j < 4; j++) b.place(0, y, 0, Math.PI * j / 2, 1, () => {
    b.box(0, 0.84, 2.36, 4.86, 0.068, 0.07, M.iron);
    for (let i = -2; i <= 2; i++) {
      b.box(i * 0.89, 0.77, 1.86, 0.084, 1.42, 0.091, M.trim);
      if (b.fine) b.box(i * 1.18, 0.16, 2.36, 0.058, 0.74, 0.058, M.iron);
    }
  });
  b.post(0, y + 2.93, 0, 0.061, 1.66, M.iron);
  b.post(0, y + 4.54, 0, 0.12, 0.21, M.lamp);
}

function field(b: Kit, level: number, factory: boolean): void {
  const depth = factory ? 23 : 22;
  terrace(b, 0, 0, 51.9, depth - 0.19, M.olive);
  b.place(0, GRADE, 0, 0, 1, () => {
    windsock(b, depth);
    strip(b, !factory && level === 1, level >= 3);
    if (factory || level > 1) {
      b.place(-11.27, 0, -6.84, 0, 1, () => hangar(b, level >= 2, factory && level === 5, factory));
    }
    if (factory && level >= 2) {
      // Clerestory and front canopy are visible at district scale as well
      // as the full-height fanlight on the hangar face.
      const cap = level === 5 ? 7.49 : 5.21;
      b.box(-11.27, cap, -6.84, 4.54, 1.22, 5.94, M.deepGlass);
      b.roof(-11.27, cap + 1.19, -6.84, 4.93, 0.61, 6.19, M.zinc, 0.73, M.brick);
      b.box(-11.27, cap - 2.14, -2.69, 11.91, 0.15, 1.39, M.iron, M.zinc, true);
      if (b.medium) {
        for (let i = -2; i <= 2; i++) b.box(-11.27 + i * 1.06, cap, -3.84, 0.087, 1.23, 0.16, M.trim);
        for (const q of [-1, 1]) b.rod([-11.27 + q * 5.67, cap - 0.94, -3.17],
          [-11.27 + q * 5.67, cap - 2.06, -2.03], 0.088, M.trim, 4);
      }
    }
    if (factory && level >= 3) {
      b.place(1.91, 0, -6.84, 0, 1, () => hangar(b, true, level === 5, true));
    }
    if (factory ? level >= 4 : level >= 3) {
      b.place(20.22, 0, -6.61, 0, 1, () => tower(b, factory));
      if (b.medium) {
        b.box(20.26, 0, -4.02, 4.25, 0.06, 1.92, M.paving);
        for (const side of [-1, 1]) lightPost(b, 20.26 + side * 2.14, 0.053, -3.34);
      }
    }
    if (factory && level === 5) {
      b.place(13.41, 0, -6.68, 0, 0.71, () => hangar(b, true, true, true));
      b.box(9.69, 2.43, -7.07, 5.98, 1.73, 2.19, M.brick, M.zinc, true);
      b.box(17.18, 2.61, -6.8, 3.61, 1.21, 2.07, M.window, M.zinc, true);
    } else {
      hall(b, 12.83, 0, -6.89, 6.26, 2.94, 4.71, factory ? M.brick : M.plaster, M.slate);
      if (b.medium) garden(b, 14.49, -3.87, 2.88);
    }
    if (!factory && level > 2) {
      b.place(1.46, 0, -7.09, 0, 0.81, () => hangar(b, false, false, false));
    }
    if (b.medium) {
      if (!factory && level === 1) {
        for (const s of [-1, 1]) {
          b.box(-9.48 + s * 2.29, 0, -6.37, 3.07, 1.09, 4.21, M.khaki);
          b.roof(-9.48 + s * 2.29, 1.06, -6.37, 3.69, 1.29, 4.92, M.canvas, 0.18, M.canvas);
        }
      }
      for (let i = 0; i < 3; i++) cargo(b, -22.56 + i * 1.12, 0, -3.98);
      b.place(-13.37, 0.097, -3.21, 0, 0.92, () => handcart(b));
    }
  });
}

export const airbase = (b: Kit, level: number) => field(b, level, false);
export const aircraftFactory = (b: Kit, level: number) => field(b, level, true);
