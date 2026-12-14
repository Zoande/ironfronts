import { M } from '../../shaders/scenery-materials';
import { Kit, type Point } from './kit';

export function lightPost(b: Kit, x: number, y: number, z: number, height = 3.32): void {
  b.post(x, y - 0.26, z, 0.088, height + 0.26, M.iron, 5, 0.043);
  b.post(x, y + height - 0.05, z, 0.16, 0.38, M.lamp, 4, 0.24);
  b.post(x, y + height + 0.33, z, 0.32, 0.23, M.iron, 4, 0.025);
  if (b.fine) {
    b.post(x, y - 0.19, z, 0.22, 0.72, M.iron, 6, 0.14);
    b.post(x, y + height - 0.21, z, 0.075, 0.18, M.brass, 6, 0.19);
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      b.rod([x + dx * 0.115, y + height, z + dz * 0.115],
        [x + dx * 0.163, y + height + 0.34, z + dz * 0.163], 0.021, M.iron, 4, 0.02, false);
    }
  }
}

export function cargo(b: Kit, x: number, y: number, z: number, w = 0.94, d = 0.85, h = 0.82, color = M.oak): void {
  b.box(x, y, z, w, h, d, color, M.sunbleached);
  if (!b.fine) return;
  for (const sign of [-1, 1]) {
    b.box(x + w * 0.35 * sign, y - 0.01, z, 0.075, h + 0.026, d + 0.027, M.wood);
    b.box(x, y + h * (sign === 1 ? 0.83 : 0.11), z, w + 0.05, 0.078, d + 0.037, M.fence);
  }
  b.rod([x - w * 0.43, y + 0.073, z + d * 0.5], [x + w * 0.43, y + h - 0.066, z + d * 0.5], 0.061, M.fence, 4);
}

export function chimney(b: Kit, x: number, y: number, z: number, h: number, radius: number): void {
  b.post(x, y, z, radius, h, M.brick, b.fine ? 12 : 6, radius * 0.68);
  b.flues.push({ x, y: y + h + .067, z, radius: radius * .54 });
  if (b.medium) {
    b.post(x, y + h - 0.28, z, radius * 0.84, 0.32, M.eave, 8);
    b.post(x, y + h + 0.046, z, radius * 0.54, 0.021, M.coal, 8);
  }
  if (b.fine) {
    for (let i = 0; i < 5; i++) {
      const t = 0.42 + i * 0.13;
      b.post(x, y + h * t, z, radius * (1.057 - t * 0.32), 0.095, M.iron, 10);
    }
  }
}

export function foot(b: Kit, x: number, z: number, w: number, d: number, y = 0, surface = M.paving): void {
  if (!b.medium) return;
  b.box(x, y - 1.48, z, w, 1.54, d, M.block, surface);
  if (b.fine) b.box(x, y - 0.135, z, w + 0.11, 0.16, d + 0.11, M.stone, M.paving);
}

export function arch(b: Kit, x: number, y: number, z: number, w: number, rise: number, depth: number, paint: number): void {
  // Solid keystones over an open passage. Keep the underside visible.
  const n = b.fine ? 9 : 5;
  for (let i = 0; i < n; i++) {
    const t = Math.PI * i / n, u = Math.PI * (i + 1) / n;
    const a = x + w * 0.5 * Math.cos(t), c = x + w * 0.5 * Math.cos(u);
    const h = y + rise * Math.sin(t), k = y + rise * Math.sin(u);
    const f = z + depth / 2, l = z - depth / 2, top = y + rise + 0.13;
    b.face([[a, h, f], [c, k, f], [c, top, f], [a, top, f]], paint, [0, 0, 1]);
    b.face([[a, h, l], [c, k, l], [c, top, l], [a, top, l]], paint, [0, 0, -1]);
    b.face([[a, h, f], [c, k, f], [c, k, l], [a, h, l]], M.stone, [0, -1, 0]);
  }
}

export function facade(b: Kit, width: number, height: number, floors: number, columns: number,
  shop = false, shutters = false, entry = true): void {
  if (!b.medium) return;
  const pitch = width / columns, storey = height / floors;
  const door = Math.floor(columns * 0.5);
  for (let f = 0; f < floors; f++) {
    for (let i = 0; i < columns; i++) {
      const x = (i - (columns - 1) * 0.5) * pitch;
      const entrance = i === door && f === 0 && entry;
      const broad = shop && f === 0;
      const w = Math.min(1.34, pitch * (broad ? 0.74 : entrance ? 0.63 : 0.46));
      const h = entrance ? Math.min(1.96, storey * 0.85) : storey * (broad ? 0.61 : 0.46);
      const y = f * storey + (entrance ? 0.10 : storey * (broad ? 0.17 : 0.312));
      if (!b.fine) {
        b.face([[x - w / 2, y, 0.034], [x + w / 2, y, 0.034],
          [x + w / 2, y + h, 0.034], [x - w / 2, y + h, 0.034]], entrance ? M.wood : M.window);
        continue;
      }
      b.box(x, y - 0.08, 0.035, w + 0.18, h + 0.16, 0.11, M.trim);
      b.box(x, y, 0.089, w, h, 0.061, entrance ? M.wood : M.window);
      b.box(x, y + h + 0.064, 0.11, w + 0.34, 0.091, 0.19, M.chalk, M.trim, true);
      if (entrance) {
        b.box(x, y + h * 0.69, 0.13, w * 0.74, h * 0.22, 0.034, M.deepGlass);
        b.box(x + w * 0.32, y + h * 0.44, 0.155, 0.064, 0.076, 0.054, M.brass);
        b.box(x, -0.02, 0.31, w + 0.38, 0.16, 0.58, M.block, M.stone);
      } else {
        b.box(x, y - 0.073, 0.11, w + 0.25, 0.091, 0.26, M.trim);
        b.box(x, y, 0.13, 0.043, h, 0.047, M.fence);
        b.box(x, y + h * 0.59, 0.13, w, 0.05, 0.048, M.fence);
        if (shutters) {
          for (const sign of [-1, 1]) b.box(x + sign * (w * 0.65 + 0.076), y, 0.088, w * 0.31, h, 0.117, M.shutter);
        }
      }
    }
  }
  if (shop && b.medium) awning(b, 0, storey - 0.20, 0.11, width * 0.86);
}

export function awning(b: Kit, x: number, y: number, z: number, width: number, color = M.red): void {
  const count = b.fine ? 11 : 1;
  for (let i = 0; i < count; i++) {
    const l = x - width / 2 + i * width / count, r = l + width / count;
    const c = i % 2 ? M.ivory : color;
    b.face([[l, y - 0.41, z + 0.79], [r, y - 0.41, z + 0.79], [r, y, z], [l, y, z]], c);
    b.face([[l, y - 0.62, z + 0.79], [r, y - 0.62, z + 0.79],
      [r, y - 0.408, z + 0.79], [l, y - 0.408, z + 0.79]], c);
  }
}

export function balcony(b: Kit, x: number, y: number, z: number, width: number): void {
  b.box(x, y, z + 0.39, width, 0.12, 0.86, M.stone, M.chalk, true);
  if (b.fine) {
    for (const h of [0.26, 0.84]) b.box(x, y + h, z + 0.75, width, 0.055, 0.055, M.iron);
    const n = Math.round(width / 0.31);
    for (let i = 0; i <= n; i++) b.box(x + (i / n - 0.5) * width, y + 0.11, z + 0.75, 0.036, 0.77, 0.044, M.iron);
    for (const dx of [-width * 0.5, width * 0.5]) b.box(x + dx, y + 0.84, z + 0.37, 0.055, 0.055, 0.78, M.iron);
    for (let i = 0; i < 2; i++) {
      b.box(x + (i - 0.5) * width * 0.54, y + 0.48, z + 0.83, 0.74, 0.19, 0.21, M.wood);
      b.oval([x + (i - 0.5) * width * 0.54, y + 0.69, z + 0.83], [0.4, 0.19, 0.19],
        i ? M.flower : M.leaves, 6, 3, 0.32);
    }
  }
}

export function hall(b: Kit, x: number, y: number, z: number, w: number, h: number, d: number,
  wall: number, roof: number, floors = 1, hip = 0, windows = true): void {
  b.box(x, y - 0.41, z, w, h + 0.41, d, wall);
  if (b.medium) b.box(x, y - 0.36, z, w + 0.13, 0.72, d + 0.13, M.stone);
  b.roof(x, y + h, z, w + 0.53, Math.min(2.4, d * 0.302), d + 0.54, roof, hip, wall);
  if (windows && b.medium) {
    const columns = Math.max(2, Math.round(w / 1.68));
    for (const sign of [-1, 1]) b.place(x, y, z + sign * d * 0.5, sign < 0 ? Math.PI : 0, 1,
      () => facade(b, w, h, floors, columns, false, false, sign > 0));
    if (b.fine) for (const sign of [-1, 1]) b.place(x + sign * w * 0.5, y, z, -sign * Math.PI / 2, 1,
      () => facade(b, d, h, floors, Math.max(1, Math.floor(d / 1.95)), false, false, false));
  }
}

/** A curved corrugated shed section with complete end caps. */
export function barrelRoof(b: Kit, x: number, y: number, z: number, w: number, d: number, rise: number, paint: number): void {
  const segments = b.fine ? 14 : b.medium ? 8 : 4;
  const point = (i: number, side: number): Point => [x + w / 2 * Math.cos(Math.PI * i / segments),
    y + rise * Math.sin(Math.PI * i / segments), z + side * d / 2];
  for (let i = 0; i < segments; i++) {
    b.face([point(i, -1), point(i, 1), point(i + 1, 1), point(i + 1, -1)], paint, [0, 1, 0]);
    for (const sign of [-1, 1]) b.face([[x, y, z + sign * d / 2], point(i, sign), point(i + 1, sign)],
      M.zinc, [0, 0, sign]);
  }
}

export function fence(b: Kit, x: number, z: number, length: number, y = 0, color = M.fence): void {
  if (!b.medium) return;
  const count = Math.ceil(length / 1.62);
  for (let i = 0; i <= count; i++) {
    b.box(x + (i / count - 0.5) * length, y - 0.26, z, 0.12, 1.19, 0.12, color);
  }
  for (const h of [0.34, 0.71]) b.box(x, y + h, z + 0.055, length, 0.115, 0.094, color);
}
