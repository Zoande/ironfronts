/** District coordinates belong to the immutable landscape. A site has the
 * same address before construction, through an upgrade and after capture.
 * All coordinates are public, contents are supplied by the game projection.
 * The runway is parallel to X. The front entrance or the sea is toward +Z. */
export const FACILITY_SIZE = {
  barracks: [18, 5, 14],
  recruitmentOffice: [14, 6, 12],
  fort: [20, 5, 17],
  tankPlant: [20, 6, 15],
  ordnance: [16, 5, 12],
  industry: [18, 7, 14],
  shipyard: [22, 6, 16],
  airbase: [52, 6, 22],
  aircraftFactory: [52, 7, 23],
  missileSite: [17, 7, 15],
} as const;
export type Facility = keyof typeof FACILITY_SIZE;
export const FACILITY_ORDER = Object.keys(FACILITY_SIZE) as Facility[];
export function maxFacilityTier(type: Facility): number { return type === 'airbase' ? 3 : 5; }
export const SITE_STRIDE = 5; // x, z, rotation in radians, scale, region + color variation

export function siteOffset(provinceId: number, facility: Facility) {
  return (provinceId * FACILITY_ORDER.length + FACILITY_ORDER.indexOf(facility)) * SITE_STRIDE;
}

export interface Rect {
  x: number;
  z: number;
  u: number;
  v: number;
  c: number;
  s: number;
  rx: number;
  rz: number;
}

export function footprint(x: number, z: number, w: number, d: number, yaw: number): Rect {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const u = w / 2, v = d / 2;
  return { x, z, u, v, c, s, rx: Math.abs(c) * u + Math.abs(s) * v, rz: Math.abs(s) * u + Math.abs(c) * v };
}

/** Separating axes for two oriented lots. dx can be a wrapped difference. */
export function overlaps(a: Rect, b: Rect, padding = 0, dx = b.x - a.x, dz = b.z - a.z): boolean {
  if (Math.abs(dx) >= a.rx + b.rx + padding || Math.abs(dz) >= a.rz + b.rz + padding) return false;
  const c = Math.abs(a.c * b.c + a.s * b.s), s = Math.abs(a.s * b.c - a.c * b.s);
  return Math.abs(dx * a.c + dz * a.s) < a.u + b.u * c + b.v * s + padding
    && Math.abs(dx * a.s - dz * a.c) < a.v + b.u * s + b.v * c + padding
    && Math.abs(dx * b.c + dz * b.s) < b.u + a.u * c + a.v * s + padding
    && Math.abs(dx * b.s - dz * b.c) < b.v + a.u * s + a.v * c + padding;
}
