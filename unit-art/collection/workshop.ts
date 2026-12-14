import type { Design } from './catalog';
import { Sculpt, type Detail } from './sculpt';
import { transport } from './convoys';
import { cargoTruck } from './air-transport';
import { patrol } from './patrol';
import { bomber } from './bombers';
import { fighter } from './fighters';
import { fleet } from './fleet';
import { submarine } from './boats';
import { carriage } from './carriages';
import { infantry } from './infantry';
import { armour } from './armour';
import { scout } from './scouts';

export function carve(design: Design, lod: Detail) {
  const m = new Sculpt(lod);
  if(design.packed) cargoTruck(m,design);
  else switch(design.family) {
    case 'naval-bomber': patrol(m,design.level); break;
    case 'medium-bomber':case 'heavy-bomber': bomber(m,design.level,design.family==='heavy-bomber'); break;
    case 'light-fighter': fighter(m,design.level); break;
    case 'destroyer':case 'cruiser':case 'battleship': fleet(m,design.family,design.level); break;
    case 'submarine': submarine(m,design.level); break;
    case 'artillery':case 'anti-air': carriage(m,design.level,design.family==='anti-air'); break;
    case 'infantry': case 'militia': infantry(m,design.level,design.family==='militia'); break;
    case 'armored-car': scout(m,design.level); break;
    case 'light-tank':case 'medium-tank':case 'heavy-tank': armour(m,design.family,design.level); break;
    case 'transport': transport(m,design.level); break;
    default: throw Error('Missing design ' + design.id);
  }
  return m.finish();
}
