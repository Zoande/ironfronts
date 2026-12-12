import { FACILITY_SIZE, type Facility } from '../../../unit-art/scene/plots';
import { M } from '../../shaders/scenery-materials';
import { airbase, aircraftFactory } from './airfields';
import { cargo } from './architecture';
import { barracks, fort, recruitmentOffice } from './garrisons';
import { GRADE, terrace } from './grounds';
import { industry, tankPlant } from './industrial';
import { Kit, type Lod } from './kit';
import { handcart } from './steelwork';
import { ordnance } from './stores';
import { missileSite, shipyard } from './yards';

const draw: Record<Facility, (b: Kit, tier: number) => void> = {
  airbase, aircraftFactory, barracks, fort, recruitmentOffice, industry, tankPlant, ordnance, missileSite, shipyard,
};

export type WorkStage = 0 | 1 | 2 | 3;
export interface FacilityDesign {
  type: Facility;
  tier: number;
  /** Zero is complete. Stages 1–3 are the active order's progress. */
  stage: WorkStage;
}

function scaffold(b: Kit, length: number, height: number, stage: number): void {
  const n = b.fine ? Math.ceil(length / 1.69) : 4;
  const lifts = stage === 1 ? 1 : Math.ceil(height / 1.93);
  const end = lifts * 1.93 + 0.16;
  for (let i = 0; i <= n; i++) {
    const x = length * (i / n - 0.5);
    b.box(x, 0, 0, 0.134, end, 0.134, M.wood);
    if (!b.medium) continue;
    b.box(x, 0, -0.76, 0.13, end, 0.13, M.wood);
    if (i === n) continue;
    for (let j = 0; j < lifts; j++) {
      const y = j * 1.93;
      b.rod([x, y + 0.17, 0], [x + length / n, y + 1.84, 0], 0.074, M.fence, 4);
      if (b.fine) b.rod([x, y + 1.84, -0.76], [x + length / n, y + 0.17, -0.76], 0.066, M.oak, 4);
    }
  }
  for (let j = 0; j < lifts; j++) {
    const y = 1.93 * (j + 1);
    b.box(0, y - 0.24, -0.41, length + 0.25, 0.17, 1.01, M.oak, M.fence, true);
  }
  if (b.medium) {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const x = (i / n - 0.5) * length, y = end - (i % 2 ? 1.17 : 1.31);
      b.box(x + length / n / 2, y, 0.093, length / n, end - 0.08 - y, 0.057, i % 2 ? M.ivory : M.ochre);
    }
    if (b.fine) {
      for (const s of [-1, 1]) b.rod([length / 3 + s * 0.28, 0, 0.81], [length / 3 + s * 0.28, end, 0.19], 0.056, M.wood, 4);
      const n = Math.ceil(end / 0.29);
      for (let i = 0; i < n; i++) b.box(length / 3, 0.07 + end * i / n, 0.81 - 0.62 * i / n, 0.58, 0.057, 0.058, M.wood);
    }
  }
}

function buildingWorks(b: Kit, { type, stage, tier }: FacilityDesign): void {
  const [w, h, d] = FACILITY_SIZE[type];
  const runway = type === 'airbase' || type === 'aircraftFactory';
  const dock = type === 'shipyard';
  if (tier > 1 || stage === 3) draw[type](b, stage === 3 ? tier : tier - 1);
  else if (dock) terrace(b, 0, -4.66, 21.93, 6.42, M.block);
  else terrace(b, 0, 0, w - 0.2, d - 0.2, M.dirt);
  const x = runway ? (tier > 2 ? 1.79 : -11.16) : 0;
  const z = runway ? -3.29 : dock ? -2.19 : d * 0.22;
  const width = runway ? 11.93 : dock ? 7.22 : w * 0.72;
  const depth = runway ? 6.77 : dock ? 5.44 : d * 0.58;
  b.place(x, GRADE, z, 0, 1, () => {
    if (tier === 1 && stage < 3) {
      b.box(0, 0, -depth * 0.5, width - 1, 0.27, depth, M.block, M.concrete);
      for (const s of [-1, 1]) {
        const X = (width * 0.5 - 0.64) * s;
        b.box(X, 0, -depth * 0.56, 0.39, stage === 1 ? 0.59 : h * 0.62, depth - 0.62, M.brick, M.stone);
        b.box(X, 0, -depth * 0.94, 0.41, stage === 1 ? 1.73 : h, 0.42, M.iron);
      }
      if (stage === 2) {
        b.box(0, 0, -depth * 0.96, width - 1.26, h * 0.79, 0.47, M.brick);
        if (b.medium) for (let j = 0; j < 5; j++) b.box(0, h * 0.61, -depth * (0.14 + j * 0.19), width - 0.83, 0.21, 0.17, M.wood, M.oak, true);
      }
    }
    // Leave a shorter section at the west end as the staging comes down.
    if (stage === 3) b.place(-width * 0.21, 0, 0.07, 0, 1, () => scaffold(b, width * 0.57, h * 0.67, stage));
    else scaffold(b, width, h, stage);
    if (b.medium) {
      cargo(b, -width * 0.32, 0.01, 1.01);
      if (stage < 3) b.place(0, 0, dock ? -1.21 : 1.53, 0, 0.91, () => handcart(b));
    }
  });
}

export function maxFacilityTier(type: Facility): number { return type === 'airbase' ? 3 : 5; }

export function facilityMesh(design: FacilityDesign, lod: Lod) {
  const { type, tier, stage } = design;
  if (!Number.isInteger(tier) || tier < 1 || tier > maxFacilityTier(type)) {
    throw new RangeError('Unknown ' + type + ' level ' + tier);
  }
  const b = new Kit(lod);
  if (stage) buildingWorks(b, design);
  else draw[type](b, tier);
  return b.finish(FACILITY_SIZE[type]);
}
