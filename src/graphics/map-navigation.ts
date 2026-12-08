import { wrapX, wrappedDeltaX } from '../game/geometry';

type Point = { x: number; z: number };
type Segment = readonly [from: Point, to: Point];
type Node = Point & { id: number; center: boolean; sea: boolean; landNeighbors: Set<Node> };
type MapExtent = { width: number; height: number; wrapX: boolean };

/** Recover port approaches from the original land links that meet the sea network. */
export function collectMapNavigation(
  connections: Float32Array, centers: Iterable<readonly [number, number]>, world: MapExtent,
): { seaPoints: Point[]; ports:Point[]; harborRoads: Segment[] } {
  const nodes = new Map<string, Node>();
  const nodeAt = (rawX: number, rawZ: number): Node => {
    const x = Math.fround(world.wrapX ? wrapX(rawX, world.width) : rawX);
    const z = Math.fround(rawZ);
    const key = `${x},${z}`;
    const existing = nodes.get(key);
    if (existing) return existing;
    const node: Node = { x, z, id: nodes.size, center: false, sea: false, landNeighbors: new Set() };
    nodes.set(key, node);
    return node;
  };
  for (const [x, z] of centers) nodeAt(x, z).center = true;
  for (let i = 0; i + 7 < connections.length; i += 8) {
    const a = nodeAt(connections[i], connections[i + 1]);
    const b = nodeAt(connections[i + 2], connections[i + 3]);
    if (a === b) continue;
    if (connections[i + 4] === 0) {
      a.sea = true;
      b.sea = true;
    } else {
      a.landNeighbors.add(b);
      b.landNeighbors.add(a);
    }
  }

  const seaPoints: Point[] = [];
  const harborRoads = new Map<string, Segment>();
  for (const port of nodes.values()) {
    if (!port.sea) continue;
    if (port.landNeighbors.size === 0) {
      if (!port.center) seaPoints.push(port);
      continue;
    }
    const towardPort = new Map<Node, Node | null>([[port, null]]);
    const pending = [port];
    for (let i = 0; i < pending.length; i++) {
      const current = pending[i];
      if (current.center) {
        let from = current;
        for (let to = towardPort.get(from); to; to = towardPort.get(from)) {
          const key = `${Math.min(from.id, to.id)},${Math.max(from.id, to.id)}`;
          harborRoads.set(key, [from, to]);
          from = to;
        }
        continue;
      }
      if (current !== port && current.sea) continue;
      for (const next of current.landNeighbors) {
        if (towardPort.has(next)) continue;
        towardPort.set(next, current);
        pending.push(next);
      }
    }
  }
  return { seaPoints, ports:[...nodes.values()].filter(n=>n.sea&&n.landNeighbors.size>0).map(n=>({x:n.x,z:n.z})), harborRoads: [...harborRoads.values()] };
}

/** Match the terrain-draped dirt-road vertex layout and the existing road chunks. */
export function buildHarborRoadMesh(
  roads: readonly Segment[], world: MapExtent, chunksX: number, chunksY: number,
  heightAt: (x: number, z: number) => number,
) {
  const vertices: number[] = [];
  const chunks: number[][] = Array.from({ length: chunksX * chunksY }, () => []);
  const inside = (value: number, size: number, chunks: number): number =>
    Math.max(0, Math.min(chunks - 1, Math.floor(value / size * chunks)));
  for (const [from, to] of roads) {
    const dx = world.wrapX ? wrappedDeltaX(from.x, to.x, world.width) : to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.1) continue;
    const pieces = Math.ceil(length / 2);
    const nx = -dz / length * 0.75;
    const nz = dx / length * 0.75;
    const addRoadEdge = (t: number, copyShift: number): number => {
      const vertex = vertices.length / 9;
      for (const side of [-1, 1]) {
        const x = from.x + dx * t + nx * side + copyShift;
        const z = from.z + dz * t + nz * side;
        const slopeX = (heightAt(x - 1, z) - heightAt(x + 1, z)) / 2;
        const slopeZ = (heightAt(x, z - 1) - heightAt(x, z + 1)) / 2;
        vertices.push(x, heightAt(x, z) + 0.22, z, slopeX, 1, slopeZ, length * t, (side + 1) / 2, 0);
      }
      return vertex;
    };
    let lastVertex = -1;
    let lastCopyShift = Number.NaN;
    for (let i = 0; i < pieces; i++) {
      const start = i / pieces;
      const end = (i + 1) / pieces;
      const midX = from.x + dx * (start + end) / 2;
      const copyShift = world.wrapX ? -Math.floor(midX / world.width) * world.width : 0;
      const mapX = midX + copyShift;
      const midZ = from.z + dz * (start + end) / 2;
      const chunk = inside(mapX, world.width, chunksX) + chunksX * inside(midZ, world.height, chunksY);
      const firstVertex = copyShift === lastCopyShift ? lastVertex : addRoadEdge(start, copyShift);
      lastVertex = addRoadEdge(end, copyShift);
      lastCopyShift = copyShift;
      chunks[chunk].push(firstVertex, lastVertex, lastVertex + 1, firstVertex, lastVertex + 1, firstVertex + 1);
    }
  }
  const indices = new Uint32Array(chunks.reduce((count, chunk) => count + chunk.length, 0));
  let firstIndex = 0;
  const ranges = chunks.map((chunk) => {
    const range = { firstIndex, indexCount: chunk.length };
    indices.set(chunk, firstIndex);
    firstIndex += chunk.length;
    return range;
  });
  return { vertices: new Float32Array(vertices), indices, ranges };
}
