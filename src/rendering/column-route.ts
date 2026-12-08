import { wrappedDeltaX } from '../game/geometry';
import type { GroundPoint } from './engagement-motion';

export interface RoadPose extends GroundPoint { heading: number }
const WINDOW = 112;
const distance = (a: GroundPoint, b: GroundPoint) => Math.hypot(b.x-a.x,b.z-a.z);

/** Signed distances from the displayed army center. Retain the section behind
 * the center when a snapshot drops the waypoints that the rear has yet to reach. */
export class ColumnRoute {
  private history: GroundPoint[] = [];
  private preview: GroundPoint[] = [];
  private spine: Array<GroundPoint & { at:number }> = [];
  private fallback = 0;

  update(center: GroundPoint, route: readonly GroundPoint[], heading:number, width:number): void {
    this.fallback = heading;
    const unwrap=(x:number,near:number)=>width ? near+wrappedDeltaX((near % width + width) % width,x,width) : x;
    const last=this.history.at(-1);
    const anchor={x:last?unwrap(center.x,last.x):center.x,z:center.z};
    if(last && distance(last,anchor)>WINDOW)this.history=[];
    if(this.history.length && last && distance(last,anchor)>.12){
      let previous=last;
      for(const [index,point] of this.preview.entries()){
        const dx=point.x-previous.x,dz=point.z-previous.z;
        const t=Math.max(0,Math.min(1,((anchor.x-previous.x)*dx+(anchor.z-previous.z)*dz)/(dx*dx+dz*dz)));
        if(Math.hypot(previous.x+t*dx-anchor.x,previous.z+t*dz-anchor.z)<.15){
          this.history.push(...this.preview.slice(0,index));
          break;
        }
        previous=point;
      }
    }
    if(!this.history.length || distance(this.history.at(-1)!,anchor)>.12)this.history.push(anchor);
    const forward:GroundPoint[]=[];
    let length=0,previous=anchor;
    for(const point of route){
      const next={x:unwrap(point.x,previous.x),z:point.z};
      const step=distance(next,previous);
      if(step<.08)continue;
      forward.push(next);
      previous=next;
      length+=step;
      if(length>WINDOW)break;
    }
    // A predicted display center can already be past the first server
    // waypoint. Drop that prefix so front slots do not briefly face backwards.
    for(let i=1;i<forward.length;i++){
      const a=forward[i-1],b=forward[i],dx=b.x-a.x,dz=b.z-a.z;
      const t=((anchor.x-a.x)*dx+(anchor.z-a.z)*dz)/(dx*dx+dz*dz);
      if(t>=0 && t<=1 && Math.hypot(anchor.x-a.x-t*dx,anchor.z-a.z-t*dz)<.15){
        forward.splice(0,i+(distance(b,anchor)<.08?1:0));
        break;
      }
    }
    this.preview=forward;

    let index=this.history.length-2;
    if(index>=0 && forward.length){
      const back=this.history[index],ahead=forward[Math.min(2,forward.length-1)];
      if((back.x-anchor.x)*(ahead.x-anchor.x)+(back.z-anchor.z)*(ahead.z-anchor.z)>0){
        this.history=[anchor];index=-1;
      }
    }
    this.spine=[];
    previous=anchor;length=0;
    for(;index>=0;index--){
      const point=this.history[index],step=distance(previous,point);
      if(step<.05)continue;
      length+=step;
      this.spine.push({...point,at:-length});
      previous=point;
      if(length>=WINDOW)break;
    }
    if(index>0)this.history.splice(0,index);
    this.spine.reverse();
    this.spine.push({...anchor,at:0});
    previous=anchor;length=0;
    for(const point of forward){
      length+=distance(previous,point);
      this.spine.push({...point,at:length});
      previous=point;
    }
  }

  private point(offset:number): GroundPoint {
    const points=this.spine;
    let lo=0,hi=points.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(points[mid].at<offset)lo=mid+1;else hi=mid;
    }
    const b=points[Math.max(1,lo)] ?? points[0],a=points[Math.max(0,lo-1)];
    const span=b.at-a.at;
    if(span<.001)return {x:a.x+Math.sin(this.fallback)*(offset-a.at),z:a.z-Math.cos(this.fallback)*(offset-a.at)};
    const t=(offset-a.at)/span;
    return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};
  }

  sample(offset:number,lateral=0):RoadPose {
    const center=this.point(offset),back=this.point(offset-1.6),front=this.point(offset+1.6);
    const heading=Math.atan2(front.x-back.x,back.z-front.z);
    return {x:center.x+Math.cos(heading)*lateral,z:center.z+Math.sin(heading)*lateral,heading};
  }
}
