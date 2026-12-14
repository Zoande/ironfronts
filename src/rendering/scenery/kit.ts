import { M } from '../../shaders/scenery-materials';

export type Point = [number, number, number];
export type Lod = 0 | 1 | 2;
export const TAU = Math.PI * 2;
export const plus = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const normalise = (v: Point): Point => {
  const scale = 1 / Math.max(0.000001, Math.hypot(...v));
  return [v[0] * scale, v[1] * scale, v[2] * scale];
};

export function seeded(seed: number): () => number {
  let bits = (seed ^ 0xb5297a4d) >>> 0;
  return () => {
    bits ^= bits << 13; bits ^= bits >>> 17; bits ^= bits << 5;
    return (bits >>> 0) / 4294967296;
  };
}

export interface Flue { x: number; y: number; z: number; radius: number }

/** A small solid-modelling vocabulary. Y up, facades toward +Z. One shared
 * instanced vertex layout. Only real surfaces are sent to the GPU. */
export class Kit {
  readonly vertices: number[] = [];
  // Local coordinates, before the finished mesh is normalized to its plot.
  readonly flues: Flue[] = [];
  readonly indices: number[] = [];
  readonly fine: boolean;
  readonly medium: boolean;
  readonly far: boolean;
  constructor(readonly lod: Lod) {
    this.fine = lod === 0;
    this.medium = lod < 2;
    this.far = lod === 2;
  }

  vertex(pos: Point, normal: Point, paint: number): number {
    const index = this.vertices.length / 7;
    this.vertices.push(...pos, ...normal, paint);
    return index;
  }

  face(points: Point[], paint: number, outward?: Point): void {
    if (points.length < 3) return;
    let n = normalise(cross(minus(points[1], points[0]), minus(points[2], points[0])));
    if (outward && n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0) {
      points = points.slice().reverse();
      n = [-n[0], -n[1], -n[2]];
    }
    const a = this.vertices.length / 7;
    for (const point of points) this.vertex(point, n, paint);
    for (let i = 2; i < points.length; i++) this.indices.push(a, a + i - 1, a + i);
  }

  /** Bottom-centred rectangular solid. The underside is optional for bases
   * which intersect the earth. */
  box(x: number, y: number, z: number, w: number, h: number, d: number,
    paint: number, top = paint, bottom = false): void {
    const l = x - w / 2, r = x + w / 2, b = z - d / 2, f = z + d / 2, t = y + h;
    this.face([[l, y, f], [r, y, f], [r, t, f], [l, t, f]], paint);
    this.face([[r, y, b], [l, y, b], [l, t, b], [r, t, b]], paint);
    this.face([[r, y, f], [r, y, b], [r, t, b], [r, t, f]], paint);
    this.face([[l, y, b], [l, y, f], [l, t, f], [l, t, b]], paint);
    this.face([[l, t, f], [r, t, f], [r, t, b], [l, t, b]], top);
    if (bottom) this.face([[l, y, b], [r, y, b], [r, y, f], [l, y, f]], paint);
  }

  /** Timber, cables, tapered branches and chimneys. */
  rod(a: Point, b: Point, radius: number, color: number, sides = 6, endRadius = radius, cap = true): void {
    const direction = normalise(minus(b, a));
    const u = normalise(cross(direction, Math.abs(direction[1]) < 0.96 ? [0, 1, 0] : [0, 0, 1]));
    const v = cross(direction, u);
    const at = (centre: Point, r: number, angle: number): Point => {
      const c = Math.cos(angle) * r, s = Math.sin(angle) * r;
      return [centre[0] + c * u[0] + s * v[0], centre[1] + c * u[1] + s * v[1], centre[2] + c * u[2] + s * v[2]];
    };
    const ring: Point[] = [];
    for (let i = 0; i < sides; i++) {
      const t = TAU * i / sides, nt = TAU * (i + 1) / sides;
      const front = at(b, endRadius, t);
      ring.push(front);
      if (endRadius <= 0.001) this.face([at(a, radius, t), at(a, radius, nt), b], color);
      else this.face([at(a, radius, t), at(a, radius, nt), at(b, endRadius, nt), front], color);
    }
    if (cap && endRadius > 0.001) this.face(ring, color);
  }

  post(x: number, y: number, z: number, radius: number, h: number, color: number, sides = 8, top = radius): void {
    this.rod([x, y, z], [x, y + h, z], radius, color, sides, top);
  }

  /** Domes, grounded boulders and irregular lobes of foliage. */
  oval(center: Point, extent: Point, paint: number, sides = 8, bands = 4, jitter = 0, seed = 12): void {
    const random = seeded(seed);
    const point = (angle: number, pitch: number) => {
      const u = Math.cos(pitch) * Math.sin(angle), v = Math.sin(pitch), w = Math.cos(pitch) * Math.cos(angle);
      const r = 1 + (random() - 0.5) * jitter;
      return this.vertex([center[0] + u * r * extent[0], center[1] + v * r * extent[1], center[2] + w * r * extent[2]],
        normalise([u / extent[0], v / extent[1], w / extent[2]]), paint);
    };
    const start = point(0, -Math.PI / 2);
    for (let i = 1; i < bands; i++) {
      for (let j = 0; j < sides; j++) point(TAU * j / sides, Math.PI * (i / bands - 0.5));
    }
    const end = point(0, Math.PI / 2);
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      this.indices.push(start, start + 1 + k, start + 1 + j);
      for (let i = 1; i < bands - 1; i++) {
        const a = start + 1 + (i - 1) * sides + j, b = start + 1 + (i - 1) * sides + k;
        this.indices.push(a, b, b + sides, a, b + sides, a + sides);
      }
      this.indices.push(end - sides + j, end - sides + k, end);
    }
  }

  /** A ridge along X, with a closed gable or hipped ends. */
  roof(x: number, y: number, z: number, w: number, h: number, d: number, paint: number, hip = 0, wall = M.render): void {
    const l = x - w / 2, r = x + w / 2, f = z + d / 2, b = z - d / 2;
    const c = Math.min(hip, w * 0.499), top = y + h;
    const a: Point = [l + c, top, z], e: Point = [r - c, top, z];
    this.face([[l, y, f], [r, y, f], e, a], paint);
    this.face([[r, y, b], [l, y, b], a, e], paint);
    this.face([[l, y, b], [l, y, f], a], c ? paint : wall);
    this.face([[r, y, f], [r, y, b], e], c ? paint : wall);
    if (this.medium) this.box(x, y - 0.14, z, w, 0.14, d, M.eave, paint, true);
    if (this.fine && w - 2 * c > 0.2) {
      this.rod(a, e, 0.096, paint === M.slate ? M.iron : M.tile, 6);
      if (c) for (const side of [-1, 1]) {
        this.rod([l, y, z + side * d / 2], a, 0.068, paint, 5);
        this.rod([r, y, z + side * d / 2], e, 0.068, paint, 5);
      }
    }
  }

  /** Reuse one authored piece on another side of a building or in a yard. */
  place(x: number, y: number, z: number, yaw: number, scale: number, draw: () => void): void {
    const start = this.vertices.length;
    const chimney = this.flues.length;
    draw();
    const c = Math.cos(yaw), s = Math.sin(yaw), a = this.vertices;
    for (let i = chimney; i < this.flues.length; i++) {
      const flue = this.flues[i];
      const u = flue.x, v = flue.z;
      flue.x = x + scale * (u * c - v * s);
      flue.y = y + scale * flue.y;
      flue.z = z + scale * (v * c + u * s);
      flue.radius *= scale;
    }
    for (let i = start; i < a.length; i += 7) {
      const u = a[i], v = a[i + 2], nx = a[i + 3], nz = a[i + 5];
      a[i] = x + scale * (u * c - v * s);
      a[i + 1] = y + scale * a[i + 1];
      a[i + 2] = z + scale * (v * c + u * s);
      a[i + 3] = nx * c - nz * s;
      a[i + 5] = nz * c + nx * s;
    }
  }

  finish(dimensions: readonly [number, number, number] = [1, 1, 1]) {
    const vertices = new Float32Array(this.vertices);
    if (vertices.length / 7 >= 65536) throw new RangeError('Scenery mesh exceeds uint16 range');
    for (let i = 0; i < vertices.length; i += 7) {
      for (let axis = 0; axis < 3; axis++) {
        vertices[i + axis] /= dimensions[axis];
        vertices[i + 3 + axis] *= dimensions[axis];
      }
    }
    if ((this.indices.length & 1) !== 0) this.indices.push(0, 0, 0);
    return { vertices, indices: Uint16Array.from(this.indices), flues: this.flues };
  }
}
