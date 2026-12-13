import { wrapX, wrappedDeltaX } from '../game/geometry';

type Point = { x: number; z: number };
type RouteWriter = (ax: number, az: number, bx: number, bz: number, arrow: number, remaining: number) => void;

/** Use the remaining planned polyline, starting at the displayed army position. */
export function orderRoutePoints(
  from: Point, route: readonly Point[] | undefined, width: number,
): Point[] {
  if (!route || route.length < 2) return [];
  const deltaX = (a: Point, b: Point): number => width
    ? wrappedDeltaX(wrapX(a.x, width), wrapX(b.x, width), width) : b.x - a.x;
  let first = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const dx = deltaX(a, b);
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq <= 0.0001) continue;
    const x = deltaX(a, from);
    const z = from.z - a.z;
    const t = (x * dx + z * dz) / lengthSq;
    if (t >= 0 && t <= 1 && Math.hypot(x - dx * t, z - dz * t) <= 0.1) {
      first = i;
      break;
    }
  }
  const points = [from];
  for (let i = first; i < route.length; i++) {
    const point = route[i];
    const last = points[points.length - 1];
    if (Math.hypot(deltaX(last, point), point.z - last.z) > 0.01) points.push(point);
  }
  return points;
}

/**
 * The visible distance to the destination anchors the moving chevrons. It
 * stays constant at a bend as the lead unit advances. Only the two terminal
 * wings are separate segments. They are resized in the projection.
 */
export function drawOrderRoute(points: readonly Point[], width: number, selected: boolean, write: RouteWriter): void {
  const delta = (a: Point, b: Point) => width ? wrappedDeltaX(wrapX(a.x, width), wrapX(b.x, width), width) : b.x-a.x;
  let remaining = 0;
  for (let i=1; i<points.length; i++) {
    remaining += Math.hypot(delta(points[i-1],points[i]), points[i].z-points[i-1].z);
  }
  for (let i=1; i<points.length; i++) {
    const from = points[i-1], to = points[i];
    const startX = width ? wrapX(from.x, width) : from.x;
    const dx = delta(from,to), dz = to.z-from.z;
    const length = Math.hypot(dx,dz);
    if (length <= .01) continue;
    const parts = Math.ceil(length / (selected ? 140 : 175));
    for (let part=0; part<parts; part++) {
      const t = part / parts;
      const ax = startX + dx*t;
      const x = width ? wrapX(ax, width) : ax;
      write(x, from.z+dz*t, x+dx/parts, from.z+dz*(t+1/parts), 0, remaining-length*t);
    }
    remaining -= length;
    if (remaining > .01) continue;
    const x = width ? wrapX(to.x,width) : to.x;
    for (const sign of [-1,1]) {
      const back = Math.cos(2.5)*10/length, spread = sign*Math.sin(2.5)*10/length;
      write(x+dx*back-dz*spread, to.z+dz*back+dx*spread, x, to.z, 1, 0);
    }
  }
}
