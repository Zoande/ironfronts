import { describe, expect, it } from 'vitest';
import { army, fixture } from '../helpers/simulation';
import { buildLandGraph, edgeIdBetween, nearestRoadPosition } from '../../src/game/movement/graph';
import { issueMoveOrder, stepMovement } from '../../src/game/units/movement';
import { parseGameState } from '../../src/game/state-schema';
import { validateWorldState } from '../../src/game/state-invariants';
import type { SimContext } from '../../src/game/sim-context';
import type { CanonicalRoadNetwork } from '../../src/game/world-data';

const parallelRoads: CanonicalRoadNetwork = {
  version: 1,
  nodes: [[100, 100], [300, 100], [100, 300]].map(([x, z], id) => ({ id, sourceNodeId: id, x, z })),
  edges: [
    { id: 0, from: 0, to: 1, length: 400, pointOffset: 0, pointCount: 4, dotted: false },
    { id: 1, from: 0, to: 1, length: 200, pointOffset: 4, pointCount: 2, dotted: false },
    { id: 2, from: 0, to: 2, length: 200, pointOffset: 6, pointCount: 2, dotted: false },
  ],
  centerlines: Float32Array.from([100, 100, 100, 200, 300, 200, 300, 100,
    100, 100, 300, 100, 100, 100, 100, 300]),
};

function context(roadNetwork = parallelRoads): SimContext {
  const base = fixture();
  base.state.nextDiplomacyId = 1;
  base.state.armies.a = army();
  return { ...base, world: { ...base.world, roadNetwork },
    graph: buildLandGraph(new Float32Array(), base.world.width, base.world.height, roadNetwork) };
}

/** Use the JSON/schema and rebuilt-world checks used when loading a save. */
function restore(ctx: SimContext): SimContext {
  const restored = { ...ctx, state: parseGameState(JSON.parse(JSON.stringify(ctx.state))) };
  validateWorldState(restored);
  return restored;
}

function orderedContext(): SimContext {
  const ctx = context();
  expect(issueMoveOrder(ctx, 'a', 200, 200).ok).toBe(true);
  expect(ctx.state.armies.a.order?.roadDestination?.edgeId).toBe(0);
  return ctx;
}

describe('saved exact road destinations', () => {
  it('restores a valid selected road even when a shorter parallel road has the same endpoints', () => {
    const ctx = orderedContext();
    expect(edgeIdBetween(ctx.graph, 0, 1)).toBe(1);
    const restored = restore(ctx);
    expect(restored.state.armies.a.order?.roadDestination).toEqual({ edgeId: 0, from: 0, to: 1, distanceAlongEdge: 200 });
    stepMovement(restored, 0.2);
    expect(restored.state.armies.a.edge?.edgeId).toBe(0);
    const moving = restore(restored);
    expect(moving.state.armies.a.x).toBe(100);
    expect(moving.state.armies.a.z).toBeGreaterThan(100);
    expect(issueMoveOrder(moving, 'a', 100, 105).ok).toBe(true);
    const reversing = restore(moving);
    expect(reversing.state.armies.a.order?.roadDestination).toMatchObject({ edgeId: 0, from: 1, to: 0 });
    stepMovement(reversing, 1);
    expect(reversing.state.armies.a.z).toBeCloseTo(105, 8);
  });

  it.each([
    { edgeId: 2, from: 0, to: 1, distanceAlongEdge: 100 },
    { edgeId: 0, from: 2, to: 1, distanceAlongEdge: 100 },
    { edgeId: 0, from: 1, to: 0, distanceAlongEdge: 100 },
  ])('rejects a destination whose road or endpoints do not match its path: %j', roadDestination => {
    const ctx = orderedContext();
    ctx.state.armies.a.order = { ...ctx.state.armies.a.order!, roadDestination };
    expect(() => restore(ctx)).toThrow('Invalid exact road destination');
  });

  it('rejects changing the final road while the formation occupies a parallel road', () => {
    const ctx = orderedContext();
    stepMovement(ctx, 0.2);
    const formation = ctx.state.armies.a;
    formation.order = { ...formation.order!, roadDestination: { edgeId: 1, from: 0, to: 1, distanceAlongEdge: 100 } };
    expect(() => restore(ctx)).toThrow('Invalid exact road destination');
  });

  it('rejects an occupied road ID with unrelated endpoints', () => {
    const ctx = context();
    Object.assign(ctx.state.armies.a, { x: 140, z: 100,
      edge: { edgeId: 2, from: 0, to: 1, distanceAlongEdge: 40 } });
    expect(() => restore(ctx)).toThrow('Invalid occupied movement edge');
  });

  it('rejects a cached position on a different parallel road', () => {
    const ctx = context();
    Object.assign(ctx.state.armies.a, { x: 200, z: 100,
      edge: { edgeId: 0, from: 0, to: 1, distanceAlongEdge: 200 } });
    expect(() => restore(ctx)).toThrow('Invalid occupied movement edge');
  });
});

describe('road endpoint rounding', () => {
  const length = Math.hypot(1, 6);
  const road: CanonicalRoadNetwork = {
    version: 1,
    nodes: [{ id: 0, sourceNodeId: 0, x: 100, z: 100 }, { id: 1, sourceNodeId: 1, x: 101, z: 106 }],
    edges: [{ id: 0, from: 0, to: 1, length, pointOffset: 0, pointCount: 2, dotted: false }],
    centerlines: Float32Array.from([100, 100, 101, 106]),
  };

  function endpointOrder(distanceAlongEdge: number): SimContext {
    const ctx = context(road);
    Object.assign(ctx.state.armies.a, { status: 'moving', order: { path: [1], destX: 101, destZ: 106,
      intent: 'move', edgeProgress: 0, roadDestination: { edgeId: 0, from: 0, to: 1, distanceAlongEdge } } });
    return ctx;
  }

  it('clamps a snapped endpoint to the authoritative road length', () => {
    const ctx = context(road);
    // Both formulas describe this centerline, but differ by one rounding step.
    expect(Math.sqrt(37)).toBeGreaterThan(length);
    expect(nearestRoadPosition(ctx.graph, 101, 106)).toMatchObject({ x: 101, z: 106, distanceAlongEdge: length });
  });

  it('normalizes previously saved endpoint rounding before restoring movement', () => {
    const restored = restore(endpointOrder(Math.sqrt(37)));
    expect(restored.state.armies.a.order?.roadDestination?.distanceAlongEdge).toBe(length);
    stepMovement(restored, 1);
    expect(restored.state.armies.a).toMatchObject({ x: 101, z: 106, status: 'idle' });
  });

  it('still rejects distances materially beyond the road', () => {
    expect(() => restore(endpointOrder(length + 1e-7))).toThrow('Invalid exact road destination');
  });
});
