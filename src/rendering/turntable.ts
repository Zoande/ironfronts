import { afloat, designFor, isAirframe } from '../../unit-art/collection/catalog';
import { FACILITY_SIZE, type Facility } from '../../unit-art/scene/plots';
import { carve } from '../../unit-art/collection/workshop';
import { scenerySwatches } from '../shaders/scenery-materials';
import { facilityMesh } from './scenery/facilities';
import type { MiniatureSource } from './miniature';

export interface StudySubject {
  id: string;
  facility?: Facility;
  level: number;
}
export interface TurntableRequest {
  key: string;
  subjects: StudySubject[];
  width: number;
  height: number;
  yaw: number;
  pitch: number;
  zoom: number;
}
export interface TurntableResult {
  key: string;
  bitmap?: ImageBitmap;
  backend?: 'webgl2' | 'software';
}
export interface StudyMesh extends MiniatureSource {
  facility: boolean;
  ground: number;
  radius: number;
  airborne: boolean;
}

export function prepareStudy(subject: StudySubject, lod: 0 | 1): StudyMesh {
  const { facility, level, id } = subject;
  const design = designFor(id);
  const model = facility ? facilityMesh({ type: facility, tier: level, stage: 0 }, lod)
    : design ? carve(design, lod) : undefined;
  if (!model) throw new RangeError('No matching model');
  const { vertices: v, indices } = model;
  const [w, h, d] = facility ? FACILITY_SIZE[facility] : [1, 1, 1];
  const palette = facility ? Object.values(scenerySwatches) : ('palette' in model ? model.palette : []);
  let radius = 0;
  for (let i = 0; i < v.length; i += 7) {
    if (facility) {
      v[i] *= w; v[i+1] *= h; v[i+2] *= d;
      const x = v[i+3]/w, y = v[i+4]/h, z = v[i+5]/d;
      const k = 1 / Math.max(.00001, Math.hypot(x, y, z));
      v[i+3] = x*k; v[i+4] = y*k; v[i+5] = z*k;
      v[i+6] &= 63;
    }
    radius = Math.max(radius, v[i]**2 + v[i+1]**2 + v[i+2]**2);
  }
  return {
    vertices: v, indices, palette, size: [1,1,1], radius: Math.sqrt(radius) * 1.01,
    ground: design && afloat(design.family) ? -.12 : -.026,
    airborne: Boolean(design && !design.packed && isAirframe(design.family)),
    facility: Boolean(facility),
  };
}

export interface Framing {
  scale: number;
  x: number;
  y: number;
}

/** Measure in view space, not a sphere around the pivot. A long ship can fill
 * the window in profile. Comparisons use one scale and a common baseline. */
export function frameStudies(models: StudyMesh[], view: TurntableRequest): Framing[] {
  const { yaw, pitch, height, zoom } = view;
  const width = view.width / models.length;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const t = Math.sin(pitch), u = Math.cos(pitch);
  let minY = Infinity, maxY = -Infinity, span = 0;
  const centers = models.map(({ vertices: v, ground }) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < v.length; i += 7) {
      const px = v[i], pz = v[i+2];
      const x = px*c - pz*s, y = Math.max(ground, v[i+1])*u - (pz*c + px*s)*t;
      lo = Math.min(lo, x); hi = Math.max(hi, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    span = Math.max(span, hi-lo);
    return (lo+hi) * .5;
  });
  const scale = zoom * Math.min(.9 * width / span, .88 * height / (maxY-minY));
  return centers.map(mid => ({ scale, x: -mid * scale, y: (minY+maxY) * .5 * scale }));
}
