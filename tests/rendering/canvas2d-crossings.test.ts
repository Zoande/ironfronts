import { describe, expect, it } from 'vitest';
import { crossingPoints } from '../../src/rendering/canvas2d/crossings';
import type { CanonicalRoadNetworkMetadata } from '../../src/rendering/types';

const network: CanonicalRoadNetworkMetadata = {
  nodes: [], version: 1,
  edges: [{ id: 0, from: 0, to: 1, length: 10, pointOffset: 1, pointCount: 6, dotted: false }],
};
const world = { width: 100, height: 100, wrapX: true, overlapX: 10 };
const data = new Float32Array([0,0, 94,55, 96,55, 99,55, 99,55, 2,59, 3,60]);
const span = { edge: 0, from: 1, to: 4 };

describe('software bridge footprints', () => {
  it('uses the graded section, wraps it on the short side and ignores duplicate samples', () => {
    expect(crossingPoints(span,world,network,data)).toEqual([
      {x: 96, z: 55, d: 0}, {x: 99, z: 55, d: 3}, {x: 102, z: 59, d: 8},
    ]);
    const flat = crossingPoints(span,{...world, wrapX:false},network,data);
    expect(flat.at(-1)?.x).toBe(2);
  });

  it('never draws bridges on abstract links or stale sample ranges', () => {
    const abstract = { ...network, edges: [{...network.edges[0], dotted: true}] };
    expect(crossingPoints(span,world,abstract,data)).toEqual([]);
    expect(crossingPoints({...span,edge:1},world,network,data)).toEqual([]);
    expect(crossingPoints({...span,to:6},world,network,data)).toEqual([]);
    expect(crossingPoints({...span,to:0},world,network,data)).toEqual([]);
    expect(crossingPoints(span,world,network,data.subarray(0,8))).toEqual([]);
  });
});
