import { describe, expect, it } from 'vitest';
import { buildLandGraph, edgeIdBetween } from '../../src/game/movement/graph';
import { orderRouteForClient, roadRouteForClient } from '../../apps/game-server/src/projection-routes';
import type { CanonicalRoadNetwork } from '../../src/game/world-data';

const roads: CanonicalRoadNetwork = {
  version: 1,
  nodes: [0, 1, 2].map((id) => ({ id, sourceNodeId: id, x: id * 100, z: 0 })),
  edges: [
    { id: 0, from: 0, to: 1, length: 300, pointOffset: 0, pointCount: 4, dotted: false },
    { id: 1, from: 0, to: 1, length: 100, pointOffset: 4, pointCount: 2, dotted: false },
    { id: 2, from: 1, to: 2, length: 100, pointOffset: 6, pointCount: 2, dotted: false },
  ],
  centerlines: Float32Array.from([
    0, 0, 0, 100, 100, 100, 100, 0,
    0, 0, 100, 0,
    100, 0, 200, 0,
  ]),
};
const graph = buildLandGraph(new Float32Array(), 1_000, 500, roads);

describe('parallel road projection', () => {
  it('renders the explicitly selected final centerline and partial stop', () => {
    expect(edgeIdBetween(graph, 0, 1)).toBe(1);
    const order = { path: [1], roadDestination: { edgeId: 0, from: 0, to: 1, distanceAlongEdge: 150 } };
    expect(orderRouteForClient(order, graph, 0, 0, null, undefined, 0)).toEqual([
      { x: 0, z: 0 }, { x: 0, z: 100 }, { x: 50, z: 100 },
    ]);
    expect(roadRouteForClient(order, graph, 0)).toEqual([
      { edgeId: 0, from: 0, to: 1, startDistance: 0, endDistance: 150 },
    ]);
  });

  it('uses the exact last road after an earlier leg, including reverse travel', () => {
    const order = { path: [1, 0], roadDestination: { edgeId: 0, from: 1, to: 0, distanceAlongEdge: 150 } };
    expect(orderRouteForClient(order, graph, 200, 0, null, undefined, 2)).toEqual([
      { x: 200, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }, { x: 50, z: 100 },
    ]);
    expect(roadRouteForClient(order, graph, 2)).toEqual([
      { edgeId: 2, from: 2, to: 1, startDistance: 0 },
      { edgeId: 0, from: 1, to: 0, startDistance: 0, endDistance: 150 },
    ]);
  });

  it('keeps the physical occupied road when reversing or given a different parallel destination', () => {
    const occupied = { edgeId: 0, from: 0, to: 1, distanceAlongEdge: 50 };
    const reverse = { path: [0], roadDestination: { edgeId: 0, from: 1, to: 0, distanceAlongEdge: 275 } };
    expect(orderRouteForClient(reverse, graph, 0, 50, occupied, undefined, 0)).toEqual([
      { x: 0, z: 50 }, { x: 0, z: 25 },
    ]);
    expect(roadRouteForClient(reverse, graph, 0, occupied)).toEqual([
      { edgeId: 0, from: 1, to: 0, startDistance: 250, endDistance: 275 },
    ]);

    const otherRoad = { path: [1], roadDestination: { edgeId: 1, from: 0, to: 1, distanceAlongEdge: 50 } };
    expect(orderRouteForClient(otherRoad, graph, 0, 50, occupied, undefined, 0)).toEqual([
      { x: 0, z: 50 }, { x: 0, z: 100 }, { x: 100, z: 100 }, { x: 100, z: 0 },
    ]);
    expect(roadRouteForClient(otherRoad, graph, 0, occupied)).toEqual([
      { edgeId: 0, from: 0, to: 1, startDistance: 50 },
    ]);
  });
});
