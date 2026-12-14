import { wrappedDeltaX, wrappedDistance } from '../game/geometry';
import type { NavalModelLeg } from './naval-model-placement';
import { pierReach, type Surfaces, type TransferSite } from './shore-transfer';

type Point = { x: number; z: number };
interface Section extends Point {
  y: number;
  dx: number;
  dz: number;
  left: number;
  right: number;
  distance: number;
}

/** Absolute levels at the two ends of a rendered leg. Never read or
 * modify simulation edges here. Only the terrain builder knows the final
 * channel elevations, including graded mouths and confluences. */
export interface RiverLeg {
  first: number;
  last: number;
  heading: number;
  turnTo: number;
}

const STEP = 6;
const CELL = 32;
const cell = (x: number,z: number) => x + z * 65536;

/** Spatial index of short sections of the navigable ribbon. Decorative
 * streams never enter the index. Keep separate banks at broad bends. */
export class RiverChannels {
  private bins = new Map<number,number[]>();

  constructor(private data: Float32Array, private wrapWidth: number) {
    if(data.length % STEP) throw new Error('Invalid river channel section');
    for(let i=STEP;i<data.length;i+=STEP) {
      if(data[i+5]) continue; // Start of a new edge, not a segment.
      const insert = (x: number) => {
        const key=cell(Math.floor(x/CELL),Math.floor(data[i+1]/CELL));
        let bin=this.bins.get(key);
        if(!bin) this.bins.set(key,bin=[]);
        bin.push(i);
      };
      insert(data[i]);
      if(wrapWidth && data[i] < 128)insert(data[i]+wrapWidth);
      if(wrapWidth && data[i] > wrapWidth-128)insert(data[i]-wrapWidth);
    }
  }

  private visit(point: Point,radius: number,callback:(section:Section)=>void) {
    // Every segment ends within 2.4 units of its previous station.
    const extra=radius+2.5;
    const {x,z}=point, a=this.data;
    const right=Math.floor((x+extra)/CELL),bottom=Math.floor((z+extra)/CELL);
    for(let j=Math.floor((z-extra)/CELL); j<=bottom; j++) {
      for(let k=Math.floor((x-extra)/CELL); k<=right; k++) {
        const bin=this.bins.get(cell(k,j));
        if(!bin)continue;
        for(const i of bin) {
          const start=i-STEP;
          const vx=wrappedDeltaX(x,a[start],this.wrapWidth), vz=a[start+1]-z;
          const dx=wrappedDeltaX(a[start],a[i],this.wrapWidth), dz=a[i+1]-a[start+1];
          const d2=dx*dx+dz*dz;
          if(d2<1e-8)continue;
          const t=Math.max(0,Math.min(1,-(dx*vx+dz*vz)/d2));
          const px=vx+dx*t,pz=vz+dz*t;
          const away=px*px+pz*pz;
          if(away>radius*radius)continue;
          const length=Math.sqrt(d2);
          const mix=(index:number)=>a[start+index]+(a[i+index]-a[start+index])*t;
          callback({x:x+px,z:z+pz,y:mix(2),dx:dx/length,dz:dz/length,
            left:mix(3),right:mix(4),distance:Math.sqrt(away)});
        }
      }
    }
  }

  nearest(p:Point,radius=18,forward?:Point):Section|undefined {
    let pick:Section|undefined, score=Infinity;
    this.visit(p,radius,s=>{
      // At a junction take the branch aligned with the observed course.
      const cost=s.distance+(forward ? 3*(1-Math.abs(forward.x*s.dx+forward.z*s.dz)) : 0);
      if(cost<score) {pick=s;score=cost;}
    });
    return pick;
  }

  /** Constrain the column to the natural fairway. Use the preferred slot
   * along the river so trailing ships do not collapse into the leader. */
  place(preferred:NavalModelLeg,anchor:NavalModelLeg,forward:Point):NavalModelLeg|null {
    const center=this.nearest(anchor.start,17,forward);
    if(!center)return null;
    const start=this.nearest(preferred.start,24,forward) ?? center;
    const end=this.nearest(preferred.end,24,forward) ?? this.nearest(anchor.end,24,forward) ?? start;
    const along=(s:Section)=>{
      const sign=forward.x*s.dx+forward.z*s.dz>=0 ? 1 : -1;
      return Math.atan2(sign*s.dx,-sign*s.dz);
    };
    return {
      start:{x:start.x,z:start.z},
      end:{x:start.x+wrappedDeltaX(start.x,end.x,this.wrapWidth),z:end.z},
      river:{first:start.y,last:end.y,heading:along(start),turnTo:along(end)},
    };
  }

  /** Search upriver and downriver for a straight reach with dry assembly
   * space. The approach is normal to the bank, independent of flow. */
  landing(anchor: Point, quay:boolean, surface:Surfaces, occupied:readonly Point[]):TransferSite|null {
    if(!this.nearest(anchor))return null;
    let best:TransferSite|null=null, cost=Infinity;
    this.visit(anchor,116,s=>{
      if(s.distance+8>=cost)return;
      if(occupied.some(p=>wrappedDistance(p.x,p.z,s.x,s.z,this.wrapWidth)<32))return;
      // Stay inside the bend across both shoulders, stem and stern.
      let drift=0;
      for(const d of [-13,-8,8,13]) {
        const p={x:s.x+d*s.dx,z:s.z+d*s.dz};
        const hit=this.nearest(p,8);
        if(!hit || hit.distance+(Math.abs(d)>10 ? 1.53 : 3.28)>Math.min(hit.left,hit.right))return;
        drift=Math.max(drift,Math.abs(s.y-hit.y));
      }
      for(const sign of [-1,1]) {
        const nx=-s.dz*sign,nz=s.dx*sign;
        const heading=Math.atan2(-nx,nz);
        const bank=sign>0 ? s.left : s.right;
        for(let length=bank+6;length<=bank+43;length+=2) {
          const stage={x:s.x+nx*length,z:s.z+nz*length};
          const distance=wrappedDistance(anchor.x,anchor.z,stage.x,stage.z,this.wrapWidth);
          const score=s.distance+.6*distance+length+drift*20;
          if(score>=cost || !surface.land(stage.x,stage.z))continue;
          const height=Math.max(.73,surface.height(stage.x,stage.z));
          const reach=pierReach(height,s.y);
          if(length-3.13<(reach-3.13)*.81 || !surface.clear(stage.x,stage.z,heading,6))continue;
          const clear=surface.space?.(s.x+nx*length*.5,s.z+nz*length*.5,heading,2.7,length*.5);
          const price=score+Math.max(0,reach-length)*5+(clear===false ? 175 : 0);
          if(price>=cost)continue;
          cost=price;
          best={stage,berth:{x:s.x,z:s.z},heading,length,height,quay,sheltered:true,waterLevel:s.y};
        }
      }
    });
    return best;
  }
}
