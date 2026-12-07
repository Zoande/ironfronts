import type { SimContext } from '../sim-context';
import type { ArmyStack, MoveOrder } from '../units/army';
import { wrappedDistance } from '../geometry';
import { findPath, pathLength, type EdgeAllowed, type EdgeCost, type RoadSegment } from './pathfind';
import { edgeDistanceAtPoint, edgeIdBetween, type LandGraph } from './graph';

export const ARRIVAL_DISTANCE = 0.01;

interface OccupiedRoad {
  edgeId: number;
  from: number;
  to: number;
  distanceAlongEdge: number;
}

export function armyAtNode(ctx: SimContext, army: ArmyStack, node = army.graphNodeId): boolean {
  return node >= 0 && node < ctx.graph.nodeCount && wrappedDistance(
    army.x, army.z, ctx.graph.nodeX[node], ctx.graph.nodeZ[node], ctx.world.width,
  ) <= ARRIVAL_DISTANCE;
}

/** Physical edge persists through stop, split, combat and order replacement. */
export function occupiedEdge(ctx: SimContext, army: ArmyStack): OccupiedRoad | null {
  if (army.navalCrossing || armyAtNode(ctx, army)) return null;
  if (army.edge) {
    const edgeId = army.edge.edgeId ?? edgeIdBetween(ctx.graph, army.edge.from, army.edge.to);
    if (edgeId < 0) return null;
    return { ...army.edge, edgeId, distanceAlongEdge: army.edge.distanceAlongEdge
      ?? edgeDistanceAtPoint(ctx.graph, edgeId, army.edge.from, army.x, army.z) };
  }
  const next = army.order?.path[0] ?? army.suspendedOrder?.path[0];
  const edgeId = next === undefined ? -1 : edgeIdBetween(ctx.graph, army.graphNodeId, next);
  return next !== undefined && edgeId >= 0
    ? { edgeId, from: army.graphNodeId, to: next,
      distanceAlongEdge: edgeDistanceAtPoint(ctx.graph, edgeId, army.graphNodeId, army.x, army.z) } : null;
}

/** A path can turn back on its first road or stop before reaching its last node. */
export function routeLeg(
  graph: LandGraph, startNode: number, to: number, occupied: OccupiedRoad | null = null,
  destination?: MoveOrder['roadDestination'],
): { from: number; segment?: RoadSegment } {
  const from = occupied ? (to === occupied.to ? occupied.from : occupied.to) : startNode;
  const stop = destination?.from === from && destination.to === to ? destination : undefined;
  const edgeId = occupied?.edgeId ?? stop?.edgeId;
  const edge = edgeId === undefined ? undefined : graph.edges?.[edgeId];
  if (!edge) return { from };
  const startDistance = occupied
    ? (from === occupied.from ? occupied.distanceAlongEdge : edge.length - occupied.distanceAlongEdge)
    : 0;
  return { from, segment: {
    edgeId: edge.id,
    startDistance,
    endDistance: stop?.edgeId === edge.id ? stop.distanceAlongEdge : edge.length,
  } };
}

/** Distance on an occupied edge measured from the canonical `edge.from`. */
export function canonicalEdgeDistance(
  graph: LandGraph, edge: NonNullable<ReturnType<typeof occupiedEdge>>,
): number {
  const road = graph.edges[edge.edgeId];
  return road && edge.from === road.to ? road.length - edge.distanceAlongEdge
    : edge.distanceAlongEdge;
}

/** The endpoint behind the stack's current/recent direction of travel. */
export function armyApproachNode(ctx: SimContext, army: ArmyStack): number {
  const edge = occupiedEdge(ctx, army);
  if (!edge) return army.lastGraphNodeId ?? army.graphNodeId;
  const target = army.order?.path[0] ?? army.suspendedOrder?.path[0];
  if (target === edge.from) return edge.to;
  if (target === edge.to) return edge.from;
  if (army.lastGraphNodeId === edge.from || army.lastGraphNodeId === edge.to) {
    return army.lastGraphNodeId;
  }
  return edge.from;
}

/** Returns the existing inclusive-node route convention, including a partial
 * leading edge. Reversing on an edge explicitly visits its origin first. */
export function routeFromArmy(
  ctx: SimContext, army: ArmyStack, goal: number, allowed?: EdgeAllowed,
  graph: LandGraph = ctx.graph, edgeCost?: EdgeCost,
): number[] | null {
  // The chosen sea-graph anchor is the start of the graph route. The order
  // planner keeps the approach to that anchor in the active crossing.
  if (army.status === 'atSea' && army.navalCrossing) {
    return findPath(graph, army.graphNodeId, goal, allowed, edgeCost);
  }
  if (armyAtNode(ctx, army)) return findPath(graph, army.graphNodeId, goal, allowed, edgeCost);
  const edge = occupiedEdge(ctx, army);
  if (!edge) return null;
  const choices: Array<{ path: number[]; cost: number }> = [];
  for (const endpoint of [edge.from, edge.to]) {
    const leg = routeLeg(graph, army.graphNodeId, endpoint, edge);
    if (allowed && !allowed(leg.from, endpoint, leg.segment)) continue;
    const tail = findPath(graph, endpoint, goal, allowed, edgeCost);
    if (!tail) continue;
    const tailCost = edgeCost
      ? tail.slice(1).reduce((total, node, index) => {
        const from = tail[index];
        const edgeIndex = graph.adjacency[from].indexOf(node);
        return total + edgeCost(from, node, graph.edgeCost[from][edgeIndex]);
      }, 0)
      : pathLength(graph, tail);
    const fullDistance = ctx.graph.edges[edge.edgeId].length;
    const partialDistance = endpoint === edge.from
      ? edge.distanceAlongEdge : fullDistance - edge.distanceAlongEdge;
    const partialCost = edgeCost && fullDistance > 0
      ? edgeCost(edge.from, edge.to, fullDistance) * partialDistance / fullDistance
      : partialDistance;
    choices.push({ path: [army.graphNodeId, ...tail], cost: tailCost + partialCost });
  }
  choices.sort((a, b) => a.cost - b.cost || a.path[1] - b.path[1]);
  return choices[0]?.path ?? null;
}

export function leadingEdgeValid(
  ctx: SimContext, army: ArmyStack, next: number, allowed: EdgeAllowed,
  destination?: MoveOrder['roadDestination'],
): boolean {
  const edge = occupiedEdge(ctx, army);
  if (edge) {
    if ((next !== edge.from && next !== edge.to) || !ctx.graph.adjacency[edge.from]?.includes(edge.to)) return false;
    if (army.status === 'retreating' && next === edge.from) return true;
  } else if (!ctx.graph.adjacency[army.graphNodeId]?.includes(next)) return false;
  const leg = routeLeg(ctx.graph, army.graphNodeId, next, edge, destination);
  return allowed(leg.from, next, leg.segment);
}
