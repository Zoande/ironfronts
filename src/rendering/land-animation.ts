import { isAircraftKind } from './army-map-presentation';
import { LAND_FIRE_PERIODS, LAND_FIRE_PHASE } from '../shaders/land-animation-constants';
export { LAND_FIRE_PERIODS, LAND_FIRE_PHASE } from '../shaders/land-animation-constants';

export function nextLandShot(time: number, phase: number, kind: number): { cycle: number; at: number } {
  const period = LAND_FIRE_PERIODS[kind] ?? 3;
  let cycle = Math.ceil(time / period + phase - LAND_FIRE_PHASE);
  // Every fourth rifle cycle is a deliberate reload, shared with the shader.
  if ([0,7].includes(kind) && ((cycle % 4) + 4) % 4 === 3) cycle++;
  return { cycle, at: (cycle + LAND_FIRE_PHASE - phase) * period };
}

export function landStateForFlags(flags: number): number {
  if (flags & 16) return 6;
  if (flags & 2048) return 3;
  if (flags & 32) return 5;
  if (flags & 2) return flags & 4 ? 2 : 1;
  return flags & 8 ? 3 : 0;
}

export function landMuzzlePosition(
  x: number, z: number, heading: number, socket: readonly number[], scale: number,
  pivot: readonly number[] = [0,0,0], hullHeading = heading, pitch=0,
): { x: number; z: number; height: number } {
  const right=(socket[0]-pivot[0])*scale,dy=(socket[1]-pivot[1])*scale,dz=(socket[2]-pivot[2])*scale;
  const forward=dz*Math.cos(pitch)-dy*Math.sin(pitch);
  const height=pivot[1]*scale+dy*Math.cos(pitch)+dz*Math.sin(pitch);
  const px=pivot[0]*scale,pz=pivot[2]*scale;
  return { x: x + px*Math.cos(hullHeading)+pz*Math.sin(hullHeading) + right * Math.cos(heading) + forward * Math.sin(heading),
    z: z + px*Math.sin(hullHeading)-pz*Math.cos(hullHeading) + right * Math.sin(heading) - forward * Math.cos(heading), height };
}


/** Both displays receive the same short transition clock. Records belong
 * to renderer scratch memory and never modify the projected game state. */
export class ActorTransitions {
  private states=new Map<number,{state:number;previous:number;at:number}>();
  private active=new Set<number>();

  apply(records:Float32Array,count:number,elapsed:number) {
    this.active.clear();
    for(let i=0;i<count*16;i+=16){
      const flags=records[i+6];
      if(!(flags&16)) {
        const phase=records[i+9];
        this.active.add(phase);
        const state=isAircraftKind(records[i+3])
          ? (flags&64 ? 2 : flags&128 ? 1 : 0) : landStateForFlags(flags);
        let transition=this.states.get(phase);
        if(!transition)transition={state,previous:state,at:elapsed-2};
        else if(transition.state!==state)transition={state,previous:transition.state,at:elapsed};
        this.states.set(phase,transition);
        records[i+6]=(flags & ~(7<<8)) | (transition.previous<<8);
        records[i+10]=transition.at;
      }
      records[i+15]=(flags&16) ? records[i+10] : elapsed;
    }
    for(const phase of this.states.keys())if(!this.active.has(phase))this.states.delete(phase);
  }

  clear() { this.states.clear();this.active.clear(); }
}
