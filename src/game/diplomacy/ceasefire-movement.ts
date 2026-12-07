import type { SimContext } from '../sim-context';
import { wrapX, wrappedDeltaX } from '../geometry';
import { activeTreaty, hasCeasefire } from './treaty-effects';
import { breakCeasefire } from './war';

type Point = { x: number; z: number };

export function ownerAt(ctx: SimContext, point: Point): number {
  return ctx.state.provinceOwners[ctx.world.provinceAt(wrapX(point.x, ctx.world.width), point.z)] ?? 0;
}

/** Probe the traveled road, including a territorial crossing that ends outside the province. */
export function firstCeasefireEntry(
  ctx: SimContext, countryId: number, path: readonly Point[], ignored?: ReadonlySet<number>,
): { owner: number; distance: number } | undefined {
  if (path.length < 2 || !hasCeasefire(ctx.state, countryId)) return undefined;
  let previous = ownerAt(ctx, path[0]);
  let traveled = 0;
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i];
    const dx = wrappedDeltaX(from.x, to.x, ctx.world.width), dz = to.z - from.z;
    const length = Math.hypot(dx, dz), steps = Math.max(1, Math.ceil(length / 2));
    for (let step = 1; step <= steps; step++) {
      const progress = step / steps;
      const owner = ownerAt(ctx, { x: from.x + dx * progress, z: from.z + dz * progress });
      if (owner && owner !== previous && !ignored?.has(owner) && activeTreaty(ctx.state, countryId, owner, 'ceasefire')) {
        let low = (step - 1) / steps, high = progress;
        for (let probe = 0; probe < 14; probe++) {
          const middle = (low + high) / 2;
          if (ownerAt(ctx, { x: from.x + dx * middle, z: from.z + dz * middle }) === owner) high = middle;
          else low = middle;
        }
        return { owner, distance: traveled + length * high };
      }
      previous = owner;
    }
    traveled += length;
  }
  return undefined;
}

export function breachOnTerritorialArrival(ctx: SimContext, countryId: number, previous: number, point: Point): void {
  const owner = ownerAt(ctx, point);
  if (owner && owner !== previous) breakCeasefire(ctx.state, countryId, owner, ctx.wallTimeMs ?? Date.now());
}
