import { afloat, isAirframe, type Design } from './catalog';
import { trainStand, trainDrive, towStand, towDrive } from './haulers';
import { sub, type Carving } from './sculpt';

export function chassis(design: Design) {
  return design.packed || (!afloat(design.family) && !isAirframe(design.family)
    && design.family !== 'infantry' && design.family !== 'militia');
}

/** Measure model metres in the travelling pose. Wheels and belts set the
 * support plane. Side steps and bumpers also need room on a tight corner.
 * A parked tow occupies a wider, shorter bay beside the deployed carriage. */
export function measureGear(model: Carving) {
  const { vertices, weights, bones } = model;
  const tow = bones.some(b => b.name === 'Hauler');
  const offsets = bones.map((_, i) => {
    if (tow) {
      for (let j=i; j>=0; j=bones[j].parent) {
        if (bones[j].name === 'Hauler') return sub(towDrive, towStand);
        if (bones[j].name === 'Carriage') return sub(trainDrive, trainStand);
      }
    }
    return [0,0,0];
  });
  const result = [0,0,0,0,0,0];
  for (let i=0; i<weights.length; i++) {
    const n=i*7;
    const y=vertices[n+1];
    if (y>1.17) continue;
    const d=offsets[weights[i]];
    const x=Math.abs(vertices[n]+d[0]), z=Math.abs(vertices[n+2]+d[2]);
    result[0]=Math.max(result[0],x);
    result[1]=Math.max(result[1],z);
    if (y<.094) {
      result[2]=Math.max(result[2],x);
      result[3]=Math.max(result[3],z);
    }
    if (tow) {
      result[4]=Math.max(result[4],Math.abs(vertices[n]));
      result[5]=Math.max(result[5],Math.abs(vertices[n+2]));
    }
  }
  if (!tow) result.length=4;
  return result.map(v=>Math.ceil(v*100)/100);
}
