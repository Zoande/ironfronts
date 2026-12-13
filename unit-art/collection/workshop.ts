import type { Design } from './catalog';
import { Sculpt, type Detail } from './sculpt';
import { transport } from './convoys';
import { scout } from './scouts';

export function carve(design: Design, lod: Detail) {
  const m = new Sculpt(lod);
  switch(design.family) {
    case 'armored-car': scout(m,design.level); break;
    case 'transport': transport(m,design.level); break;
    default: throw Error('Missing design ' + design.id);
  }
  return m.finish();
}
