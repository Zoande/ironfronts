import { wrappedDeltaX } from '../game/geometry';
import type { ArmyFormationGroup } from './army-map-presentation';
import { ColumnRoute } from './column-route';
import { isFoot, type GroundPoint } from './engagement-motion';
import { contactSize, type GroundPose } from './ground-clearance';

interface Slot {
  rank: number;
  right: number;
  along: number;
  stop: number;
}

export function representativeKeys(army: string, rows: readonly ArmyFormationGroup[]) {
  const count = new Map<string, number>();
  return rows.map(({design:{family}})=>{
    const ordinal = count.get(family) ?? 0;
    count.set(family,ordinal+1);
    return { ordinal, key: JSON.stringify([army,family,ordinal]) };
  });
}

// Keep scouts in front on the open road. Foot representatives travel in
// staggered pairs. Support and freight trail the rest of the column.
function priority(kind: number) {
  return kind===1 || kind===4 ? 0 : isFoot(kind) ? 1 : kind===3 || kind===13 ? 3 : kind===17 ? 4 : 2;
}

export class MarchingColumn extends ColumnRoute {
  private sequence = new Map<string,number>();
  private heading?: number;
  private retreating = false;
  private last = -Infinity;

  layout(formation: readonly ArmyFormationGroup[], keys: readonly { key:string }[],
    visible: (key:string)=>GroundPose|undefined, center: GroundPoint, width: number, heading: number,
    retreating: boolean, now: number): Slot[] {
    const restart = this.heading===undefined || now-this.last>1.55 || now<this.last;
    const turn = !restart && Math.cos(heading-this.heading!)<-.58;
    const reorder = restart || turn || this.retreating!==retreating;
    const axisX = Math.sin(heading), axisZ = -Math.cos(heading);
    const order = formation.map((group,i)=>{
      const key=keys[i].key;
      const pose = reorder ? visible(key) : undefined;
      // A reverse order makes the former tail the new head. Sorting by
      // physical position avoids swapping models or forcing them to cross.
      const at = pose ? wrappedDeltaX(center.x,pose.x,width)*axisX + (pose.z-center.z)*axisZ : undefined;
      const rank = reorder ? undefined : this.sequence.get(key);
      const size=contactSize(group.kind,group.design);
      return {i,key,size,kind:group.kind,at,rank};
    });
    order.sort((a,b)=>{
      if(a.at!==undefined && b.at!==undefined)return b.at-a.at;
      if(a.at!==undefined || b.at!==undefined)return a.at===undefined?1:-1;
      return (a.rank??Infinity)-(b.rank??Infinity) || priority(a.kind)-priority(b.kind) || a.i-b.i;
    });
    this.sequence.clear();
    this.heading=heading;
    this.retreating=retreating;
    this.last=now;

    const slots: Slot[]=[];
    let depth=0, feet=0;
    order.forEach(({i,key,size,kind},rank)=>{
      const prev=order[rank-1];
      feet=isFoot(kind) ? feet+1 : 0;
      if(prev) {
        const half=prev.size[1]+size[1];
        const interval=feet && feet%2===0 ? 1.48 : feet>1 ? 3.9 : isFoot(kind)||isFoot(prev.kind) ? 2.98 : 3.42;
        depth+=half+interval;
      }
      const wing=feet ? feet%2===1 ? -1 : 1 : rank%2===0 ? 1 : -1;
      const shoulder=feet ? 1.33 : Math.max(.03, Math.min(.38, 2.66-size[0]));
      slots[i]={rank,right:order.length>1 ? wing*shoulder : 0,along:-depth,stop:depth+order[0].size[1]+.92};
      this.sequence.set(key,rank);
    });
    const lead=Math.min(13.5,depth*.5);
    for(const slot of slots) slot.along+=lead;
    return slots;
  }
}
