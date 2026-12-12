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
  if (ray.direction[1] >= -0.0001) return null;

  const topY = maximumTerrainHeight + 12;
  let low = Math.max(0, (topY - ray.origin[1]) / ray.direction[1]);
  let high = Math.max(0, (-2 - ray.origin[1]) / ray.direction[1]);
  if (high < low) [low, high] = [high, low];

  // The ray may cross a near ridge, a valley and a second ridge. Bracket
  // the first crossing before refining, especially at a low orbit pitch.
  if (ray.direction[1] > -0.85) {
    const steps = Math.min(128, Math.max(2, Math.ceil((high - low) / 4)));
    const step = (high - low) / steps;
    for (let i = 1; i <= steps; i++) {
      const t = low + i * step;
      vec3.scaleAndAdd(result, ray.origin, ray.direction, t);
      if (result[1] <= sampleHeight(result[0], result[2])) {
        high = t;
        low = t - step;
        break;
      }
    }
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
