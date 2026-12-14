/** Subdivide the displayed ribbon only. Shared between the instance count,
 * the WGSL terrain sampler and the 2D decluttering rules. */
export const ROUTE_FACETS = 8;
export const ROUTE_DETAIL_LIMIT = 460;
export const ROUTE_NEAR = 68;
export const ROUTE_FULL = 177;
export const ROUTE_FOLLOW_HIDE = 128;

export function orderVisibility(zoom: number): number {
  const t = Math.max(0, Math.min(1, (zoom - ROUTE_NEAR) / (ROUTE_FULL - ROUTE_NEAR)));
  return t*t*(3-2*t);
}
