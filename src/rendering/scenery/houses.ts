import { STRUCTURES, type Structure } from '../../../unit-art/scene/catalog';
import { M } from '../../shaders/scenery-materials';
import { arch, balcony, facade, foot, hall } from './architecture';
import { Kit, type Point } from './kit';

function dormer(b: Kit, x: number, y: number, z: number, cover: number): void {
  if (!b.fine) return;
  b.box(x, y, z, 1.07, 0.96, 1.26, M.trim);
  b.box(x, y + 0.16, z + 0.64, 0.69, 0.65, 0.068, M.window);
  b.box(x, y + 0.14, z + 0.69, 0.052, 0.71, 0.074, M.trim);
  b.place(x, y + 0.91, z, Math.PI / 2, 1, () => b.roof(0, 0, 0, 1.73, 0.48, 1.31, cover, 0, M.trim));
}

function pots(b: Kit, x: number, y: number, z: number): void {
  if (!b.medium) return;
  b.box(x, y, z, 0.76, 1.52, 0.54, M.brick);
  b.flues.push({ x: x + .19, y: y + 1.94, z, radius: .12 });
  if (!b.fine) return;
  b.box(x, y + 1.46, z, 0.91, 0.14, 0.68, M.trim);
  for (const s of [-1, 1]) b.post(x + 0.19 * s, y + 1.56, z, 0.15, 0.38, M.eave, 7, 0.14);
}

/** Short town blocks share window spacing, but keep their own section.
 * The back of each house can be seen as clearly as its road frontage. */
export function house(b: Kit, type: Structure): void {
  const [w, height, d] = STRUCTURES[type];
  const villa = type === 'villa', tenement = type === 'tenement', shop = type === 'shop', tropical = type === 'veranda';
  const alpine = type === 'logHouse' || type === 'cabin', small = type === 'cottage' || type === 'cabin';
  const floors = small || alpine ? 1 : tenement ? 3 : 2;
  const wall = alpine ? M.oak : tenement ? M.brick : tropical || villa ? M.plaster : M.render;
  const cover = alpine || tenement ? M.slate : tropical ? M.zinc : M.roof;
  const porch = tropical || shop || villa || tenement ? 1.1 : 0.64;
  const xWidth = w - (tropical ? 1.32 : 0.94), zWidth = d - porch - 0.69, z = (0.57 - porch) * 0.51;
  const ridge = alpine ? 2.45 : tropical ? 1.7 : small ? 1.51 : 1.65;
  const hip = alpine ? 0 : villa || tropical ? zWidth * 0.48 : small ? 0.33 : 0.09;
  const y = tropical ? 0.52 : 0;
  foot(b, 0, 0, w - 0.3, d - 0.19);
  if (tropical && b.medium) {
    for (const sign of [-1, 1]) for (let i = 0; i < 4; i++) {
      b.box((i - 1.5) * 1.73, -0.19, z + sign * (zWidth / 2 - 0.29), 0.26, y + 0.65, 0.26, M.wood);
    }
    b.box(0, y - 0.14, 0, w - 0.59, 0.29, d - 0.64, M.wood, M.fence, true);
  }
  b.box(0, y > 0 && b.medium ? y : -0.65, z, xWidth, height - (y > 0 && b.medium ? y : -0.65), zWidth, wall);
  const front = z + zWidth / 2, roofZ = tropical ? 0 : z;
  b.roof(0, height, roofZ, w - 0.1, ridge, tropical ? d - 0.1 : zWidth + 0.79, cover, hip, wall);
  if (!b.medium) return;
  if (!tropical) {
    pots(b, xWidth * 0.31, height + 0.39, z - 0.55);
    b.box(0, 0.06, z, xWidth + 0.11, 0.38, zWidth + 0.11, M.stone, M.chalk);
    if (tenement || type === 'townhouse' || alpine && !small) {
      for (const sign of [-1, 1]) dormer(b, xWidth * 0.216 * sign, height + 0.36, z + zWidth * 0.265, cover);
    }
  }
  const columns = tenement ? 5 : small && alpine ? 2 : 3;
  b.place(0, y, front, 0, 1, () => facade(b, xWidth, height - y, floors, columns, shop, villa || small || type === 'townhouse'));
  b.place(0, y, z - zWidth / 2, Math.PI, 1, () => facade(b, xWidth, height - y, floors, columns, false, false, false));
  if (b.fine) for (const sign of [-1, 1]) {
    const x = sign * xWidth * 0.5;
    b.place(x, y, z, -sign * Math.PI / 2, 1, () => facade(b, zWidth, height - y, floors, Math.floor(zWidth / 1.78), false, false, false));
    for (const end of [-1, 1]) {
      b.box(x, y + 0.14, z + zWidth * 0.5 * end, 0.16, height - y - 0.14, 0.18, alpine ? M.wood : M.trim);
      if (tenement || villa) for (let i = 0; i < Math.floor(height / 0.44); i++) {
        b.box(x, y + 0.09 + i * 0.44, z + zWidth * 0.5 * end, i % 2 ? 0.38 : 0.23, 0.37, i % 2 ? 0.23 : 0.38, M.chalk);
      }
    }
  }
  if (alpine) {
    b.box(0, height - 0.52, front, xWidth + 0.24, 0.18, 0.29, M.wood);
    if (b.fine) {
      for (let i = 0; i < Math.floor(height / 0.31); i++) {
        for (const sign of [-1, 1]) b.rod([-xWidth / 2 - 0.21, 0.31 * i + 0.19, z + sign * (zWidth * 0.5 - 0.08)],
          [xWidth / 2 + 0.21, 0.31 * i + 0.19, z + sign * (zWidth / 2 - 0.08)], 0.143, M.oak, 6);
      }
      for (let i = 0; i < 8; i++) b.box((i - 3.5) * xWidth / 7.3, height - 0.34, front, 0.14, 0.18, 0.94, M.wood);
    }
  } else {
    for (let floor = 1; floor < floors; floor++) {
      const by = y + floor * (height - y) / floors;
      b.box(0, by - 0.12, z, xWidth + 0.18, 0.14, zWidth + 0.16, M.trim);
      if (villa || tenement || tropical) balcony(b, 0, by, front, xWidth * (villa ? 0.63 : 0.91));
    }
    if (tropical) {
      for (let i = -2; i <= 2; i++) b.box(i * xWidth * 0.222, y, front + 0.68, 0.13, height - y, 0.14, M.wood);
      b.box(0, height - 0.44, front + 0.68, xWidth, 0.24, 0.2, M.fence);
      for (let i = 0; i < 3; i++) b.box(0, i * 0.17, d * 0.5 - 0.19 - i * 0.17, 1.6, 0.19, 0.42, M.wood);
    } else if (shop && b.fine) {
      b.box(xWidth * 0.47, 2.94, front + 0.45, 0.073, 0.071, 1.01, M.iron);
      b.box(xWidth * 0.47, 2.32, front + 0.69, 0.096, 0.59, 0.48, M.shutter);
      for (const s of [-1, 1]) b.box(xWidth * 0.47 + s * 0.051, 2.51, front + 0.69, 0.012, 0.142, 0.29, M.brass);
    }
  }
}

export function courtyard(b: Kit): void {
  foot(b, 0, 0, 8.29, 7.52, 0, M.sand);
  for (const s of [-1, 1]) {
    const h = s > 0 ? 2.86 : 3.39;
    b.box(2.98 * s, -0.48, 0.85, 2.14, h + 0.48, 5.26, M.render, M.sand);
    if (b.medium) {
      b.box(s * 2.98, 1.09, 3.51, 0.84, 0.96, 0.09, M.shutter);
      for (const sign of [-1, 1]) {
        b.box(2.98 * s + 0.98 * sign, h, 0.85, 0.18, 0.36, 5.26, M.plaster);
        b.box(2.98 * s, h, 0.85 + sign * 2.55, 2.03, 0.31, 0.15, M.plaster);
      }
      if (b.fine) for (let i = 0; i < 4; i++) b.box(s * 2.98 + (i - 1.5) * 0.52, h - 0.31, 3.48, 0.11, 0.12, 0.61, M.wood);
    }
  }
  b.box(0, -0.64, -2.29, 8.09, 4.84, 2.75, M.plaster, M.sand);
  if (b.medium) {
    b.place(0, 0, -0.912, 0, 1, () => facade(b, 4.29, 4.19, 2, 3));
    b.place(0, 0, -3.69, Math.PI, 1, () => facade(b, 7.69, 4.19, 2, 4, false, false, false));
    for (const s of [-1, 1]) {
      b.box(0, 4.2, -2.29 + s * 1.28, 8.09, 0.41, 0.19, M.render);
      b.box(3.96 * s, 4.2, -2.29, 0.17, 0.44, 2.61, M.render);
      b.box(s * 1.43, -0.3, 3.28, 1.28, 2.89, 0.49, M.plaster);
    }
    arch(b, 0, 1.97, 3.28, 1.62, 0.53, 0.51, M.trim);
    b.post(0, 0.05, 0.93, 1.05, 0.28, M.chalk, 8);
    b.post(0, 0.33, 0.93, 0.92, 0.02, M.water, 8);
  }
}

export function arcade(b: Kit): void {
  foot(b, 0, 0, 9.54, 6.93);
  hall(b, 0, 0, -0.85, 8.83, 6.72, 4.24, M.render, M.tile, 2, 1.48);
  b.box(0, 2.69, 2.05, 8.82, 4.03, 1.76, M.render, M.trim, true);
  b.roof(0, 6.72, 2.14, 9.36, 0.78, 2.37, M.tile, 0.84);
  if (!b.medium) return;
  b.place(0, 3.09, 2.94, 0, 1, () => facade(b, 8.57, 3.24, 1, 5, false, true, false));
  b.box(0, 2.97, 2.94, 9.14, 0.27, 0.41, M.chalk);
  for (let i = 0; i <= 4; i++) {
    const x = (i - 2) * 2.09;
    b.box(x, 0.04, 2.68, 0.42, 2.78, 0.49, M.plaster);
    if (b.fine) {
      b.box(x, 0.06, 2.68, 0.60, 0.46, 0.62, M.block);
      b.box(x, 1.94, 2.68, 0.55, 0.23, 0.55, M.chalk);
      if (i < 4) arch(b, x + 1.045, 2.07, 2.68, 1.84, 0.52, 0.51, M.plaster);
    }
  }
}

/** A continuous swept eave with upswept corners. */
export function pavilionRoof(b: Kit, y: number, width: number, depth: number, rise: number): void {
  const slices = b.fine ? 10 : b.medium ? 5 : 2;
  for (let side = 0; side < 4; side++) {
    const w = (side % 2 ? depth : width) / 2, d = (side % 2 ? width : depth) / 2;
    b.place(0, y, 0, side * Math.PI / 2, 1, () => {
      const point = (t: number, f: number): Point => [
        w * t * (1 - 0.85 * f), rise * (f * f + 0.27 * Math.pow(t, 6) * (1 - f) + 0.04), d * (1 - 0.85 * f),
      ];
      for (let i = 0; i < slices; i++) {
        const a = i * 2 / slices - 1, c = (i + 1) * 2 / slices - 1;
        const rings = b.fine ? 4 : b.medium ? 2 : 1;
        for (let ring = 0; ring < rings; ring++) {
          const u = ring / rings, v = (ring + 1) / rings;
          b.face([point(a, u), point(c, u), point(c, v), point(a, v)], M.slate);
          if (b.fine && i === 0) b.rod(point(a, u), point(a, v), 0.085, M.copper, 5);
        }
        if (b.medium) b.rod(point(a, 0), point(c, 0), 0.09, M.eave, 4, 0.09, false);
      }
    });
  }
  b.box(0, y - 0.14, 0, width * 0.91, 0.26, depth * 0.91, M.eave, M.slate, true);
  b.box(0, y + rise * 0.92, 0, width * 0.17, rise * 0.15, depth * 0.17, M.slate, M.copper, true);
}

export function shophouse(b: Kit): void {
  foot(b, 0, 0, 6.42, 7.11);
  b.box(0, -0.43, -0.3, 5.31, 5.95, 5.51, M.plaster);
  for (let i = 0; i < 2; i++) {
    const y = 2.71 * (i + 1);
    if (i === 0) b.box(0, y - 0.12, 0, 6.28, 0.38, 6.87, M.wood, M.slate, true);
    if (b.medium) {
      for (let j = 0; j < 5; j++) b.box((j - 2) * 1.33, y - 2.7, 2.57, 0.18, 2.72, 0.19, M.eave);
      b.box(0, y - 0.58, 2.46, 5.45, 0.14, 0.32, M.eave);
      b.box(0, y - 2.12, 2.47, 5.25, 1.34, 0.08, M.deepGlass);
      if (b.fine) for (let j = -8; j <= 8; j++) b.box(j * 0.31, y - 2.13, 2.53, 0.055, 1.39, 0.058, M.oak);
    }
  }
  pavilionRoof(b, 5.49, 6.47, 7.14, 1.68);
  if (b.medium) {
    b.box(0, 0.09, 2.55, 1.14, 2.08, 0.18, M.wood);
    b.place(0, 0, -3.06, Math.PI, 1, () => facade(b, 5.31, 5.43, 2, 3, false, false, false));
    for (const s of [-1, 1]) {
      b.box(2.59 * s, -0.12, 3.05, 0.21, 2.89, 0.21, M.red);
      b.oval([s * 1.96, 2.09, 3.17], [0.26, 0.44, 0.26], M.red, 6, 4);
      b.post(s * 1.96, 1.62, 3.17, 0.1, 0.11, M.brass, 6);
    }
  }
}
