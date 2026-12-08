import { wrappedDeltaX, wrappedDistance, wrapX } from '../geometry';
import { MinHeap } from '../movement/min-heap';
import { SpatialIndex } from '../spatial-index';
import type { WorldData } from '../world-data';

type Point = { x: number; z: number };
type Waypoint = Point & { id: number };
const GRID_SPACING = 24;
const GRID_SEARCH_RADIUS = 3;
const ENDPOINT_RANGE = GRID_SPACING * 4;
const CONNECTION_STRIDE = 8;
const SEA_MEDIUM = 0;

export function isWater(world: WorldData, point: Point): boolean {
  return point.x >= 0 && point.x < world.width && point.z >= 0 && point.z < world.height
    && world.provinceAt(point.x, point.z) < 0;
}

export function clearWaterSegment(world: WorldData, a: Point, b: Point): boolean {
  if (!isWater(world, a) || !isWater(world, b)) return false;
  if (world.isWaterSegment) return world.isWaterSegment(a.x, a.z, b.x, b.z);
  const dx = wrappedDeltaX(a.x, b.x, world.width), dz = b.z - a.z;
  const steps = Math.ceil(Math.hypot(dx, dz) / 4);
  for (let i = 1; i < steps; i++) {
    if (!isWater(world, { x: wrapX(a.x + dx * i / steps, world.width), z: a.z + dz * i / steps })) return false;
  }
  return true;
}

function buildWaterGraph(world: WorldData) {
  const columns = Math.ceil(world.width / GRID_SPACING), rows = Math.ceil(world.height / GRID_SPACING);
  const cellWidth = world.width / columns, cellHeight = world.height / rows, gridSize = columns * rows;
  const gridPoint = (id: number): Point => ({ x: (id % columns + 0.5) * cellWidth,
    z: (Math.floor(id / columns) + 0.5) * cellHeight });
  const nearbyGridIds = (point: Point, radius: number): number[] => {
    const ids: number[] = [];
    const column = Math.floor(point.x / cellWidth), row = Math.floor(point.z / cellHeight);
    for (let dz = -radius; dz <= radius; dz++) {
      if (row + dz < 0 || row + dz >= rows) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        ids.push((row + dz) * columns + (column + dx + columns * radius) % columns);
      }
    }
    return ids;
  };

  const waypoints: Waypoint[] = [];
  const byPosition = new Map<string, number>();
  const seaLinks = new Map<number, number[]>();
  const getWaypoint = (point: Point): number => {
    const key = `${point.x}:${point.z}`;
    const existing = byPosition.get(key);
    if (existing !== undefined) return existing;
    const id = gridSize + waypoints.length;
    waypoints.push({ ...point, id });
    byPosition.set(key, id);
    return id;
  };
  const addLink = (from: number, to: number): void => {
    const neighbors = seaLinks.get(from);
    if (neighbors) neighbors.push(to);
    else seaLinks.set(from, [to]);
  };
  const link = (a: number, b: number): void => {
    if (a === b) return;
    addLink(a, b);
    addLink(b, a);
  };

  // Keep the coarse grid for open water. Authored sea links cover channels
  // where there is no continuous chain of water cells at that spacing.
  const { connections } = world;
  for (let i = 0; i + CONNECTION_STRIDE <= connections.length; i += CONNECTION_STRIDE) {
    if (connections[i + 4] !== SEA_MEDIUM) continue;
    const a = { x: wrapX(connections[i], world.width), z: connections[i + 1] };
    const b = { x: wrapX(connections[i + 2], world.width), z: connections[i + 3] };
    // Sea records also include ferry approaches on land. Fleet routes must
    // satisfy the same water check on those records as on the open-water grid.
    if (clearWaterSegment(world, a, b)) link(getWaypoint(a), getWaypoint(b));
  }
  for (const waypoint of waypoints) {
    for (const id of nearbyGridIds(waypoint, GRID_SEARCH_RADIUS)) {
      link(waypoint.id, id);
    }
  }
  const index = new SpatialIndex(waypoints, world.width, ENDPOINT_RANGE);
  const point = (id: number): Point => id < gridSize ? gridPoint(id) : waypoints[id - gridSize];
  const nearby = (origin: Point): number[] => [
    ...nearbyGridIds(origin, GRID_SEARCH_RADIUS), ...index.query(origin.x, origin.z, ENDPOINT_RANGE).map(({ id }) => id),
  ].filter(id => clearWaterSegment(world, origin, point(id)));
  const neighbors = (id: number, from: Point): number[] => {
    const authored = seaLinks.get(id) ?? [];
    if (id >= gridSize) return authored;
    return [...authored, ...nearbyGridIds(from, 1)];
  };
  return { size: gridSize + waypoints.length, gridSize, point, nearby, neighbors };
}

const waterGraphs = new WeakMap<WorldData, ReturnType<typeof buildWaterGraph>>();

/** Water-only A* over the open-water grid and authored sea links. */
export function waterRoute(world: WorldData, start: Point, destination: Point): Point[] | null {
  const goal = { x: destination.x, z: destination.z };
  if (!isWater(world, start) || !isWater(world, goal)) return null;
  if (clearWaterSegment(world, start, goal)) return [goal];
  let graph = waterGraphs.get(world);
  if (!graph) {
    graph = buildWaterGraph(world);
    waterGraphs.set(world, graph);
  }
  const { size, gridSize, point, nearby, neighbors } = graph;
  const starts = nearby(start), ends = new Set(nearby(goal));
  if (!starts.length || !ends.size) return null;
  const cost = new Float64Array(size).fill(Infinity), previous = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const heap = new MinHeap();
  const distance = (a: Point, b: Point): number => wrappedDistance(a.x, a.z, b.x, b.z, world.width);
  for (const id of starts) {
    const p = point(id);
    cost[id] = distance(start, p);
    heap.push(cost[id] + distance(p, goal), id);
  }
  while (heap.size) {
    const [, id] = heap.pop();
    if (closed[id]) continue;
    closed[id] = 1;
    if (ends.has(id)) {
      const route: Point[] = [goal];
      for (let current = id; current >= 0; current = previous[current]) {
        const { x, z } = point(current);
        route.push({ x, z });
      }
      route.reverse();
      // Remove grid zigzags without cutting across a bank or peninsula.
      const smooth: Point[] = [];
      let origin = start;
      for (let i = 0; i < route.length;) {
        let next = route.length - 1;
        while (next > i && !clearWaterSegment(world, origin, route[next])) next--;
        smooth.push(route[next]);
        origin = route[next];
        i = next + 1;
      }
      return smooth;
    }
    const p = point(id);
    for (const next of neighbors(id, p)) {
      if (closed[next]) continue;
      const q = point(next), candidate = cost[id] + distance(p, q);
      if (candidate >= cost[next]) continue;
      // Authored links were checked when built. Check grid links on demand.
      if ((id < gridSize || next < gridSize) && !clearWaterSegment(world, p, q)) continue;
      cost[next] = candidate;
      previous[next] = id;
      heap.push(candidate + distance(q, goal), next);
    }
  }
  return null;
}
