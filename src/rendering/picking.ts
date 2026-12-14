import { terrainRange } from '../shaders/horizon';
import { vec3 } from 'gl-matrix';
import type { StrategyCamera } from './camera';
import type { CountryRecord, HoverInfo, ProvinceRecord } from './types';

export function pickTerrainPoint(
  camera: StrategyCamera,
  clientX: number,
  clientY: number,
  maximumTerrainHeight: number,
  worldHeight: number,
  sampleHeight: (worldX: number, worldZ: number) => number,
  result: vec3,
): vec3 | null {
  const ray = camera.screenRay(clientX, clientY);
  // The new low orbit can aim above the horizontal. A ray may still
  // strike a nearby ridge, but must never pick through the sky or haze.
  const top = maximumTerrainHeight + 12;
  const dy = ray.direction[1], y = ray.origin[1];
  if (dy>=0 && y>top) return null;
  let low = dy<0 ? Math.max(0,(top-y)/dy) : 0;
  let high = terrainRange(camera.distance ?? 9000)*.91;
  if (dy<0) high = Math.min(high,(-2-y)/dy);
  if (dy>0) high = Math.min(high,(top-y)/dy);
  if (low>=high) return null;

  // Bracket the first crossing before refining. Concentrate samples on
  // the near relief even if the ray skims the whole visible landscape.
  if (dy > -0.85) {
    const start=low, span=high-low;
    const steps=Math.min(192,Math.max(3,Math.ceil(span/2.5)));
    let found=false;
    for(let i=1;i<=steps;i++){
      const u=i/steps;
      const t=start+span*u*(.13+.87*u);
      vec3.scaleAndAdd(result,ray.origin,ray.direction,t);
      if(result[1]<=sampleHeight(result[0],result[2])){
        high=t;
        found=true;
        break;
      }
      low=t;
    }
    if(!found)return null;
  }

  // Twelve bisections keep close-zoom orders pinned to the visible terrain
  // pixel instead of drifting several world units on steep ground.
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const distance = (low + high) * 0.5;
    vec3.scaleAndAdd(result, ray.origin, ray.direction, distance);
    if (result[1] > sampleHeight(result[0], result[2])) low = distance;
    else high = distance;
  }
  vec3.scaleAndAdd(result, ray.origin, ray.direction, (low + high) * 0.5);
  return result[2] < 0 || result[2] >= worldHeight ? null : result;
}

export type PrimaryClickAction =
  | { readonly kind: 'select'; readonly encodedProvinceId: number }
  | { readonly kind: 'clear-selection' };

/** Convert the GPU province field's 1-based value into the 0-based gameplay
 * province id. Zero is reserved for water/void. */
export function gameplayProvinceId(encodedProvinceId: number): number {
  return encodedProvinceId > 0 ? encodedProvinceId - 1 : -1;
}

/**
 * Resolve a normal left-click / tap on the map. This is selection only: it never
 * changes province ownership. Ownership changes are authoritative GameState
 * transitions (capture via combat) projected onto the renderer, never a click.
 */
export function resolvePrimaryClick(encodedProvinceId: number): PrimaryClickAction {
  return encodedProvinceId > 0
    ? { kind: 'select', encodedProvinceId }
    : { kind: 'clear-selection' };
}

export function createHoverInfo(
  encodedId: number,
  provinces: ReadonlyMap<number, ProvinceRecord>,
  countries: ReadonlyMap<number, CountryRecord>,
  provinceOwners: Uint32Array,
): HoverInfo | null {
  const province = provinces.get(encodedId - 1);
  if (!province) return null;
  const country = countries.get(provinceOwners[encodedId]);
  return {
    id: province.id,
    name: province.name,
    terrain: province.terrain,
    country: country?.name ?? 'Unassigned',
    countryColor: country?.color ?? '#808080',
  };
}
