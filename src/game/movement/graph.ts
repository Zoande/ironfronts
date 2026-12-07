/** Canonical road graph built from the same centerlines that generate the road mesh. */

import { wrapX, wrappedDeltaX, wrappedDistance } from '../geometry';
import type { CanonicalRoadNetwork, WorldData } from '../world-data';
import { SpatialIndex } from '../spatial-index';
import { PROVINCE_CAPTURE_RADIUS } from '../combat/constants';

export const GRAPH_CELL = 20;
const CONNECTION_STRIDE = 8;
const MEDIUM_LAND = 1;
const MEDIUM_SEA = 0;
const MAX_PROVINCE_APPROACH = 38;

export interface RoadGraphEdge {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly length: number;
  readonly pointOffset: number;
  readonly pointCount: number;
  readonly dotted: boolean;
}

export interface LandGraph {
  readonly nodeX: Float64Array;
  readonly nodeZ: Float64Array;
  readonly adjacency: readonly number[][];
  readonly edgeCost: readonly number[][];
  readonly adjacencyEdgeId: readonly number[][];
  readonly edges: readonly RoadGraphEdge[];
  readonly centerlines: Float32Array;
  readonly component: Int32Array;
  readonly componentSize: readonly number[];
  readonly nodeCount: number;
  readonly width: number;
  readonly height: number;
  readonly wrapX?: boolean;
  readonly seaAdjacency: readonly number[][];
  readonly seaEdgeCost: readonly number[][];
}

function components(adjacency: readonly number[][]): { component: Int32Array; componentSize: number[] } {
  const component = new Int32Array(adjacency.length).fill(-1);
  const componentSize: number[] = [];
  const stack: number[] = [];
  for (let seed = 0; seed < adjacency.length; seed += 1) {
    if (component[seed] !== -1) continue;
    const componentId = componentSize.length;
    component[seed] = componentId;
    stack.push(seed);
    let size = 0;
    while (stack.length) {
      const current = stack.pop()!;
      size += 1;
      for (const next of adjacency[current]) if (component[next] === -1) {
        component[next] = componentId;
        stack.push(next);
      }
    }
    componentSize.push(size);
  }
  return { component, componentSize };
}

export function buildLandGraph(
  connections: Float32Array,
  width: number,
  height: number,
  canonical?: CanonicalRoadNetwork,
  world?: Pick<WorldData, 'provinces' | 'provinceAt' | 'wrapX' | 'authoredMovement'>,
): LandGraph {
  if (canonical) {
    if (canonical.version !== 1) throw new Error(`Unsupported canonical road version: ${canonical.version}`);
    canonical.nodes.forEach((node, id) => {
      if (node.id !== id || !Number.isFinite(node.x) || !Number.isFinite(node.z)) {
        throw new Error('Canonical road nodes must be dense and finite.');
      }
    });
    for (const edge of canonical.edges) {
      const end = (edge.pointOffset + edge.pointCount) * 2;
      if (edge.from < 0 || edge.from >= canonical.nodes.length || edge.to < 0 || edge.to >= canonical.nodes.length
        || edge.pointCount < 2 || edge.pointOffset < 0 || end > canonical.centerlines.length
        || !Number.isFinite(edge.length) || edge.length <= 0) {
        throw new Error('Canonical road edge metadata is invalid.');
      }
    }
  }
  const wraps = world?.wrapX !== false;
  const xAt = (x: number) => wraps ? wrapX(x, width) : x;
  const delta = (a: number, b: number) => wraps ? wrappedDeltaX(a, b, width) : b - a;
  const authored = world?.authoredMovement === true;
  const xs: number[] = canonical?.nodes.map((node) => xAt(node.x)) ?? [];
  const zs: number[] = canonical?.nodes.map((node) => node.z) ?? [];
  const adjacency: number[][] = xs.map(() => []);
  const edgeCost: number[][] = xs.map(() => []);
  const adjacencyEdgeId: number[][] = xs.map(() => []);
  const seaAdjacency: number[][] = xs.map(() => []);
  const seaEdgeCost: number[][] = xs.map(() => []);
  const edges: RoadGraphEdge[] = [];
  const centerlineValues: number[] = canonical ? Array.from(canonical.centerlines) : [];

  const cellKey = (x: number, z: number): number => (
    Math.round(xAt(x) / GRAPH_CELL) * 1_000_000 + Math.round(z / GRAPH_CELL)
  );
  const idByKey = new Map<number, number>();
  for (let id = 0; id < xs.length; id += 1) if (!idByKey.has(cellKey(xs[id], zs[id]))) {
    idByKey.set(cellKey(xs[id], zs[id]), id);
  }
  const appendNode = (x: number, z: number): number => {
    const id = xs.length;
    xs.push(xAt(x)); zs.push(z);
    adjacency.push([]); edgeCost.push([]); adjacencyEdgeId.push([]);
    seaAdjacency.push([]); seaEdgeCost.push([]);
    return id;
  };
  const bySourceId = new Map(canonical?.nodes.map((node) => [node.sourceNodeId, node.id]));
  const getNode = (x: number, z: number, sourceId: number): number => {
    if (authored) {
      if (!Number.isInteger(sourceId) || sourceId < 0) throw new Error('Invalid authored movement node ID');
      const existing = bySourceId.get(sourceId);
      if (existing !== undefined) {
        if (xs[existing] !== xAt(x) || zs[existing] !== z) throw new Error('Authored node coordinates disagree');
        return existing;
      }
      const appended = appendNode(x, z);
      bySourceId.set(sourceId, appended);
      return appended;
    }
    const key = cellKey(x, z);
    const found = idByKey.get(key);
    if (found !== undefined) return found;
    const id = appendNode(x, z);
    idByKey.set(key, id);
    return id;
  };
  const linkRoad = (edge: RoadGraphEdge): void => {
    const link = (a: number, b: number): void => {
      const at = adjacency[a].indexOf(b);
      if (at < 0) {
        adjacency[a].push(b); edgeCost[a].push(edge.length); adjacencyEdgeId[a].push(edge.id);
      } else if (edge.length < edgeCost[a][at]) {
        edgeCost[a][at] = edge.length; adjacencyEdgeId[a][at] = edge.id;
      }
    };
    link(edge.from, edge.to); link(edge.to, edge.from);
  };
  const linkSea = (a: number, b: number, cost: number): void => {
    const link = (from: number, to: number): void => {
      const at = seaAdjacency[from].indexOf(to);
      if (at < 0) { seaAdjacency[from].push(to); seaEdgeCost[from].push(cost); }
      else seaEdgeCost[from][at] = Math.min(seaEdgeCost[from][at], cost);
    };
    link(a, b); link(b, a);
  };

  if (canonical) for (const raw of canonical.edges) {
    if (raw.id !== edges.length) throw new Error('Canonical road edge ids must be dense and stable.');
    const edge: RoadGraphEdge = { ...raw };
    edges.push(edge);
    linkRoad(edge); // dotted visual roads are ordinary traversable roads
  }

  for (let offset = 0; offset + CONNECTION_STRIDE <= connections.length; offset += CONNECTION_STRIDE) {
    const medium = connections[offset + 4];
    if (authored) {
      if (medium !== MEDIUM_SEA && !(medium === MEDIUM_LAND && connections[offset + 5] === 2)) continue;
    } else if (medium !== MEDIUM_SEA && (!canonical && medium !== MEDIUM_LAND)) continue;
    const a = getNode(connections[offset], connections[offset + 1], connections[offset + 6]);
    const b = getNode(connections[offset + 2], connections[offset + 3], connections[offset + 7]);
    if (a === b) continue;
    const length = Math.hypot(delta(xs[a], xs[b]), zs[a] - zs[b]) || GRAPH_CELL;
    if (medium === MEDIUM_SEA) {
      linkSea(a, b, length);
    } else {
      const pointOffset = centerlineValues.length / 2;
      centerlineValues.push(xs[a], zs[a], xs[b], zs[b]);
      const edge: RoadGraphEdge = {
        id: edges.length, from: a, to: b, length, pointOffset, pointCount: 2,
        dotted: connections[offset + 5] === 1,
      };
      edges.push(edge); linkRoad(edge);
    }
  }

  if (canonical && world && !authored) {
    // Coastal terrain adaptation can shift a road endpoint off the displayed
    // center. Append short local approaches without renumbering saved roads.
    const nearby = new SpatialIndex(xs.map((x, id) => ({ id, x, z: zs[id] })), width);
    for (const { id, center: [x, z] } of world.provinces) {
      if (nearby.query(x, z, PROVINCE_CAPTURE_RADIUS).length || world.provinceAt(x, z) !== id) continue;
      const approaches = nearby.query(x, z, MAX_PROVINCE_APPROACH)
        .map((node) => ({ ...node, distance: wrappedDistance(node.x, node.z, x, z, width) }))
        .sort((a, b) => a.distance - b.distance || a.id - b.id);
      const approach = approaches.find((node) => {
        const dx = wrappedDeltaX(node.x, x, width);
        const steps = Math.ceil(node.distance / 2);
        for (let step = 0; step < steps; step++) {
          const t = step / steps;
          if (world.provinceAt(wrapX(node.x + dx * t, width), node.z + (z - node.z) * t) !== id) return false;
        }
        return true;
      });
      if (!approach) continue;
      const to = appendNode(x, z);
      const pointOffset = centerlineValues.length / 2;
      centerlineValues.push(approach.x, approach.z, xs[to], zs[to]);
      const edge = { id: edges.length, from: approach.id, to, length: approach.distance, pointOffset, pointCount: 2, dotted: false };
      edges.push(edge);
      linkRoad(edge);
    }
  }

  const { component, componentSize } = components(adjacency);
  return {
    nodeX: Float64Array.from(xs), nodeZ: Float64Array.from(zs), adjacency, edgeCost,
    adjacencyEdgeId, edges, centerlines: Float32Array.from(centerlineValues), component,
    componentSize, nodeCount: xs.length, width, height, wrapX: wraps, seaAdjacency, seaEdgeCost,
  };
}

function graphDelta(graph: LandGraph, from: number, to: number) {
  return graph.wrapX === false ? to - from : wrappedDeltaX(from, to, graph.width);
}

function graphX(graph: LandGraph, x: number) {
  return graph.wrapX === false ? x : wrapX(x, graph.width);
}

function graphDistance(graph: LandGraph, ax: number, az: number, bx: number, bz: number) {
  return Math.hypot(graphDelta(graph, ax, bx), bz - az);
}

export function edgeIdBetween(graph: LandGraph, from: number, to: number): number {
  const index = graph.adjacency[from]?.indexOf(to) ?? -1;
  if (index < 0) return -1;
  // A few focused test/third-party fixtures predate canonical edge metadata.
  // Encode their directed pair without weakening generated-world authority.
  return graph.adjacencyEdgeId?.[from]?.[index]
    ?? 1_000_000_000 + from * graph.nodeCount + to;
}

function syntheticPair(graph: LandGraph, edgeId: number): { from: number; to: number } | null {
  if (edgeId < 1_000_000_000) return null;
  const value = edgeId - 1_000_000_000;
  return { from: Math.floor(value / graph.nodeCount), to: value % graph.nodeCount };
}

export function edgePosition(
  graph: LandGraph, edgeId: number, distanceFromEdgeStart: number,
): { x: number; z: number } {
  const edge = graph.edges?.[edgeId];
  if (!edge) {
    const pair = syntheticPair(graph, edgeId);
    if (!pair) return { x: NaN, z: NaN };
    const length = graphDistance(graph, graph.nodeX[pair.from], graph.nodeZ[pair.from], graph.nodeX[pair.to], graph.nodeZ[pair.to]);
    const t = length > 0 ? Math.max(0, Math.min(1, distanceFromEdgeStart / length)) : 0;
    const dx = graphDelta(graph, graph.nodeX[pair.from], graph.nodeX[pair.to]);
    return { x: graphX(graph, graph.nodeX[pair.from] + dx * t),
      z: graph.nodeZ[pair.from] + (graph.nodeZ[pair.to] - graph.nodeZ[pair.from]) * t };
  }
  let remaining = Math.max(0, Math.min(edge.length, distanceFromEdgeStart));
  let ax = graph.centerlines[edge.pointOffset * 2];
  let az = graph.centerlines[edge.pointOffset * 2 + 1];
  for (let i = 1; i < edge.pointCount; i += 1) {
    let bx = graph.centerlines[(edge.pointOffset + i) * 2];
    const bz = graph.centerlines[(edge.pointOffset + i) * 2 + 1];
    const dx = graphDelta(graph, ax, bx);
    bx = ax + dx;
    const length = Math.hypot(dx, bz - az);
    if (remaining <= length || i === edge.pointCount - 1) {
      const t = length > 0 ? Math.min(1, remaining / length) : 0;
      return { x: graphX(graph, ax + dx * t), z: az + (bz - az) * t };
    }
    remaining -= length;
    ax = bx; az = bz;
  }
  return { x: graph.nodeX[edge.to], z: graph.nodeZ[edge.to] };
}

export function edgePositionFrom(
  graph: LandGraph, edgeId: number, from: number, distanceAlongEdge: number,
): { x: number; z: number } {
  const edge = graph.edges?.[edgeId];
  const pair = edge ?? syntheticPair(graph, edgeId);
  const length = edge?.length ?? (pair ? graphDistance(graph, graph.nodeX[pair.from], graph.nodeZ[pair.from], graph.nodeX[pair.to], graph.nodeZ[pair.to]) : 0);
  const canonicalDistance = pair?.from === from ? distanceAlongEdge : length - distanceAlongEdge;
  return edgePosition(graph, edgeId, canonicalDistance);
}

export function edgePolyline(
  graph: LandGraph, edgeId: number, from: number, startDistance = 0, endDistance = Infinity,
): Array<{ x: number; z: number }> {
  const edge = graph.edges?.[edgeId];
  if (!edge) {
    const pair = syntheticPair(graph, edgeId);
    if (!pair) return [];
    const points = from === pair.from ? [pair.from, pair.to] : [pair.to, pair.from];
    const result = points.map((node) => ({ x: graph.nodeX[node], z: graph.nodeZ[node] }));
    const length = graphDistance(graph, result[0].x, result[0].z, result[1].x, result[1].z);
    const start = Math.max(0, Math.min(length, startDistance));
    const end = Math.max(start, Math.min(length, endDistance));
    return [edgePositionFrom(graph, edgeId, from, start), edgePositionFrom(graph, edgeId, from, end)];
  }
  const points: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < edge.pointCount; i += 1) points.push({
    x: graph.centerlines[(edge.pointOffset + i) * 2],
    z: graph.centerlines[(edge.pointOffset + i) * 2 + 1],
  });
  if (from === edge.to) points.reverse();
  const clippedEnd = Math.max(startDistance, Math.min(edge.length, endDistance));
  if (startDistance <= 0 && clippedEnd >= edge.length) return points;
  const start = edgePositionFrom(graph, edgeId, from, startDistance);
  let consumed = 0, index = 1;
  while (index < points.length) {
    const segment = graphDistance(graph, points[index - 1].x, points[index - 1].z, points[index].x, points[index].z);
    if (consumed + segment >= startDistance - 1e-6) break;
    consumed += segment; index += 1;
  }
  const result = [start];
  let distance = consumed;
  for (let i = index; i < points.length; i += 1) {
    const segment = graphDistance(graph, points[i - 1].x, points[i - 1].z, points[i].x, points[i].z);
    if (distance + segment >= clippedEnd - 1e-6) break;
    result.push(points[i]);
    distance += segment;
  }
  const end = edgePositionFrom(graph, edgeId, from, clippedEnd);
  const last = result[result.length - 1];
  if (graphDistance(graph, last.x, last.z, end.x, end.z) > 1e-6) result.push(end);
  return result;
}

export interface RoadPosition {
  readonly edgeId: number;
  readonly from: number;
  readonly to: number;
  /** Distance measured from `from` along the canonical centerline. */
  readonly distanceAlongEdge: number;
  readonly x: number;
  readonly z: number;
  readonly distanceToRoad: number;
}

/** Exact closest point on the rendered canonical road network. */
export function nearestRoadPosition(
  graph: LandGraph, x: number, z: number, maxDistance = Infinity,
  restrictComponent = -1, accept?: (x: number, z: number) => boolean,
): RoadPosition | null {
  let best: RoadPosition | null = null;
  let bestErrorSq = maxDistance * maxDistance;
  // Older focused fixtures can provide only adjacency/node arrays. Treat
  // those as having no exact road geometry instead of crashing the caller;
  // routing may still use their node graph as a compatibility fallback.
  for (const edge of graph.edges ?? []) {
    if (restrictComponent >= 0 && graph.component[edge.from] !== restrictComponent) continue;
    const points = edgePolyline(graph, edge.id, edge.from);
    let consumed = 0;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const dx = graphDelta(graph, a.x, points[i].x);
      const px = graphDelta(graph, a.x, x);
      const dz = points[i].z - a.z;
      const lengthSq = dx * dx + dz * dz;
      const t = lengthSq > 0 ? Math.max(0, Math.min(1, (px * dx + (z - a.z) * dz) / lengthSq)) : 0;
      const worldX = graphX(graph, a.x + dx * t);
      const worldZ = a.z + dz * t;
      const errorSq = (px - dx * t) ** 2 + (z - worldZ) ** 2;
      if (errorSq < bestErrorSq && (!accept || accept(worldX, worldZ))) {
        bestErrorSq = errorSq;
        best = { edgeId: edge.id, from: edge.from, to: edge.to,
          distanceAlongEdge: consumed + Math.sqrt(lengthSq) * t,
          x: worldX, z: worldZ, distanceToRoad: Math.sqrt(errorSq) };
      }
      consumed += Math.sqrt(lengthSq);
    }
  }
  return best;
}

/** Closest distance along an oriented centerline to a cached world position. */
export function edgeDistanceAtPoint(
  graph: LandGraph, edgeId: number, from: number, x: number, z: number,
): number {
  const points = edgePolyline(graph, edgeId, from);
  let bestDistance = 0, bestError = Infinity, consumed = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const dx = graphDelta(graph, a.x, points[i].x);
    const px = graphDelta(graph, a.x, x);
    const dz = points[i].z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, (px * dx + (z - a.z) * dz) / lengthSq)) : 0;
    const error = Math.hypot(px - dx * t, z - (a.z + dz * t));
    if (error < bestError) { bestError = error; bestDistance = consumed + Math.sqrt(lengthSq) * t; }
    consumed += Math.sqrt(lengthSq);
  }
  return bestDistance;
}

export function nearestNode(
  graph: LandGraph, x: number, z: number, maxDistance = Infinity, restrictComponent = -1,
): number {
  let best = -1;
  let bestDistSq = maxDistance * maxDistance;
  for (let id = 0; id < graph.nodeCount; id += 1) {
    if (restrictComponent >= 0 && graph.component[id] !== restrictComponent) continue;
    const dx = graphDelta(graph, x, graph.nodeX[id]);
    const dz = graph.nodeZ[id] - z;
    const distSq = dx * dx + dz * dz;
    if (distSq < bestDistSq) { bestDistSq = distSq; best = id; }
  }
  return best;
}

export function largestComponent(graph: LandGraph): number {
  let best = -1, bestSize = -1;
  for (let id = 0; id < graph.componentSize.length; id += 1) if (graph.componentSize[id] > bestSize) {
    best = id; bestSize = graph.componentSize[id];
  }
  return best;
}
