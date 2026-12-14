import { expect, it } from 'vitest';
import { STRUCTURE_ID } from '../../unit-art/scene/catalog';
import { footprint } from '../../unit-art/scene/plots';
import { shorePoint } from '../../src/rendering/shore-transfer';
import { civilianGates, workingBerth, type Coast } from '../../src/rendering/scenery/berths';
import { lotPoint, type FacilityLot } from '../../src/rendering/scenery/districts';
import { GRADE } from '../../src/rendering/scenery/grounds';
import { WHARF_EDGE, WHARF_LANE } from '../../src/rendering/scenery/yards';

const coast: Coast = { width: 200, land: (_, z) => z < 40 ? 12 : -1, fits: (_, z) => z >= 56 };
const anchor = { x: 80, z: 42 };
const yard: FacilityLot = { rect: footprint(80, 40, 22, 16, 0), yaw: 0, scale: 1, style: 1, tier: 5,
  provinceId: 12, stage: 0, type: 'shipyard', elevation: 1.15 };
const records = Float32Array.of(79, 40, 15.2, 5.3, 10.8, 0, .1, STRUCTURE_ID.quay);
const gates = civilianGates(records, Float32Array.of(79, 40, 15.2, 5.3, 10.8, 0, .1, 1.2));

it('uses the visible masonry surface and clears the entire transport', () => {
  const quay = workingBerth(anchor, coast, [], gates)!;
  expect(quay.source).toBe('quay');
  expect(quay.height).toBeCloseTo(1.74);
  expect(quay.stage.z).toBeCloseTo(45.37);
  expect(quay.berth.z).toBeGreaterThanOrEqual(56);
  expect(shorePoint(quay, quay.length, 0).z).toBeCloseTo(quay.berth.z);
  expect(workingBerth(anchor, coast, [quay.berth], gates)).toBeNull();
  expect(workingBerth(anchor, coast, [], gates, Uint8Array.of(1))).toBeNull();
});

it('uses a disclosed working wharf through upgrades and waits for initial construction', () => {
  const gate = lotPoint(yard, WHARF_LANE, WHARF_EDGE, GRADE);
  const pier = workingBerth(anchor, coast, [], gates, Uint8Array.of(1), [yard])!;
  expect(pier.stage).toEqual({ x: gate.x, z: gate.z });
  expect(pier.height).toBeCloseTo(gate.y);
  for (const stage of [1, 2, 3] as const) {
    const berth = (tier: number) => workingBerth(anchor, coast, [], gates, Uint8Array.of(1), [{ ...yard, stage, tier }]);
    expect(berth(1)).toBeNull();
    expect(berth(2)).toEqual(pier);
    expect(berth(5)).toEqual(pier);
  }
  expect(workingBerth(anchor, { ...coast, fits: () => false }, [], gates, undefined, [yard])).toBeNull();
  expect(workingBerth({ x: 80, z: 36 }, { ...coast, land: (_, z) => z < 35 ? 6 : z < 40 ? 12 : -1 },
    [], gates, undefined, [yard])).toBeNull();
});

it('projects across the World seam only on maps that wrap', () => {
  const gate = { ...gates[0], x: 199 };
  const landing = { ...anchor, x: 1 };
  expect(workingBerth(landing, coast, [], [gate])!.stage.x).toBe(-1);
  expect(workingBerth(landing, { ...coast, width: 0 }, [], [gate])).toBeNull();
  expect(workingBerth(landing, coast, [{ x: 198, z: 57 }], [gate])).toBeNull();
});

it('gives cliffside gates a longer approach or declines a pitch too steep to drive', () => {
  const cliff={...gates[0],y:15.5};
  expect(workingBerth(anchor,coast,[],[cliff])!.length).toBeGreaterThan(54);
  const cove={...coast,land:(x:number,z:number)=>z>74 ? 12 : coast.land(x,z)};
  expect(workingBerth(anchor,cove,[],[cliff])).toBeNull();
  const narrow={...coast,fits:()=>false,mooring:()=>true};
  expect(workingBerth(anchor,narrow,[],gates)?.sheltered).toBe(true);
});
