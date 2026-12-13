import anchors from '../../unit-art/collection/effect-anchors.json';
import { designNumber } from '../../unit-art/collection/catalog';
import { actorDesign } from './army-map-presentation';

type Anchor = {tip?:number[]; effects?:number[][]};
const data: Record<string,Anchor> = anchors;

/** Keep the authored origins available in the flat renderer and during a
 * cold mesh request. This table is generated from the same GLB palettes. */
export function wingtip(design:number):[number,number,number] | undefined {
  const id=designNumber(design)?.id;
  const tip=id && data[id]?.tip;
  if(tip)return [tip[0],tip[1],tip[2]];
}

export function effectOrigin(kind:number,mount:number,design:number) {
  const id=actorDesign(kind,design)?.id;
  const points=id && data[id]?.effects;
  if(!points || !points[mount])return;
  const [x,y,z,px,py,pz,restYaw]=points[mount];
  return {point:[x,y,z],pivot:[px,py,pz],scale:1,restYaw,mountCount:points.length};
}
