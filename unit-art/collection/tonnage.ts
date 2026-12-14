import type { Design } from './catalog';
import { transportSize } from './berths';

export type Squadron='destroyer'|'cruiser'|'battleship';
type Profile=[length:number,beam:number,deck:number,bow:number,forecastle:number,bluff:number,rake:number];
// Campaign scale. All lengths are measured stem to stern. Keep these
// dimensions available even when no close hull has been streamed yet.
const profiles:Record<Squadron,Profile[]>={
  destroyer:[
    [19.42,2.528,.823,.096,0,.276,.24],
    [20.17,2.661,.853,.254,.181,.314,.37],
    [20.93,2.732,.894,.314,.19,.319,.435],
    [21.64,2.774,.91,.373,.225,.335,.484],
    [22.41,2.827,.942,.41,.277,.336,.559],
    [23.38,2.966,1.013,.387,.302,.328,.597],
    [24.32,3.124,1.103,.506,.227,.294,.722],
    [25.47,3.209,1.151,.691,.188,.31,.891],
  ],
  cruiser:[
    [24.639,3.452,1.062,.193,0,.336,.293],
    [25.756,3.567,1.117,.287,.246,.348,.372],
    [26.887,3.646,1.168,.352,.311,.356,.446],
    [28.114,3.803,1.211,.386,.362,.364,.514],
    [29.132,3.917,1.27,.432,.391,.377,.616],
    [30.688,4.119,1.321,.553,.316,.329,.804],
  ],
  battleship:[
    [27.931,4.886,1.304,.193,.029,.481,.271],
    [29.172,5.035,1.371,.543,.133,.454,.386],
    [30.633,5.221,1.451,.554,.205,.448,.487],
    [31.876,5.394,1.508,.65,.247,.442,.592],
    [33.236,5.662,1.617,.667,.311,.437,.807],
    [34.639,5.85,1.692,.871,.338,.419,1.041],
  ],
};
export function fleetSize(family:Squadron,level:number) {
  const [length,beam,deck,bow,forecastle,bluff,rake]=profiles[family][level-1];
  return {length,beam,deck,bow,forecastle,bluff,rake};
}

const boats=[
  [15.339,1.737,.637],[16.117,1.831,.668],[16.916,1.887,.723],[17.736,1.93,.751],
  [18.52,2.049,.768],[19.272,2.114,.793],[20.042,2.218,.836],[21.183,2.289,.862],
];
export function submarineSize(level:number) {
  const [length,beam,deck]=boats[level-1];
  return {length,beam,deck};
}
export function hullSize(design:Design) {
  const {family,level}=design;
  if(family==='transport')return transportSize(level);
  if(family==='submarine')return submarineSize(level);
  if(family==='battleship'||family==='cruiser'||family==='destroyer')return fleetSize(family,level);
}

export function hullClearance(design:Design) {
  const size=hullSize(design);
  return size ? Math.hypot(size.length*.5,size.beam*.5)+.823 : undefined;
}
