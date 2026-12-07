import { wrappedDeltaX } from '../game/geometry';

export interface GroundPoint { x:number; z:number }
interface Leg { start:GroundPoint; end:GroundPoint; at:number; duration:number }
export const deploymentSeconds = 1.35;
export const isFoot = (kind:number) => kind===0 || kind===7;
const clamp = (x:number) => Math.max(0,Math.min(1,x));

/** Four irregular perches, then a second, deeper row. Both axes matter on bends. */
export function fieldSlot(index:number,kind:number,phase:number):[number,number] {
  const side=index%2===0 ? -1 : 1;
  return [side*(4+Math.floor(index%4/2)*10+phase*3.4),
    -(isFoot(kind)?3.8:8)-Math.floor(index/4)*9-(index%3)*1.8-phase*2.7];
}
export function approachAmount(distance:number):number {
  const t=clamp((46-distance)/36);
  return t*t*(3-2*t);
}

/** Remain in the current province for lateral excursions. Fold narrow shoulders into the road. */
export function fitShoulder(center:GroundPoint, desired:GroundPoint, clearance:number,
  province:(x:number,z:number)=>number):GroundPoint {
  const id=province(center.x,center.z);
  if(id<0)return center;
  for(const amount of [1,.75,.5,.25,0]){
    const x=center.x+(desired.x-center.x)*amount,z=center.z+(desired.z-center.z)*amount;
    if([[0,0],[1,1],[1,-1],[-1,1],[-1,-1]].every(([dx,dz])=>province(x+dx*clearance,z+dz*clearance)===id)) return {x,z};
  }
  return center;
}

/** Start the next leg exactly where the GPU currently draws this representative. */
export class FieldMotion {
  private legs=new Map<string,Leg>();
  follow(key:string,initial:GroundPoint,target:GroundPoint,now:number,width:number,speed:number):Leg {
    const old=this.legs.get(key);
    const t=old?clamp((now-old.at)/old.duration):0;
    const start=old?{x:old.start.x+(old.end.x-old.start.x)*t,z:old.start.z+(old.end.z-old.start.z)*t}:initial;
    const dx=wrappedDeltaX(start.x,target.x,width),dz=target.z-start.z;
    const duration=.46,step=Math.min(1,duration*speed/Math.max(.001,Math.hypot(dx,dz)));
    const leg={start,end:{x:start.x+step*dx,z:start.z+step*dz},duration,at:now};
    this.legs.set(key,leg);return leg;
  }
  retain(active:Set<string>):void {for(const key of this.legs.keys())if(!active.has(key))this.legs.delete(key);}
}
interface Work extends GroundPoint { heading:number; at:number; touched:number; army:string }
export class Fieldworks {
  private sites=new Map<string,Work>();
  private records=new Float32Array(256*16);
  get(key:string){return this.sites.get(key);}
  clear(){this.sites.clear();}
  place(key:string,army:string,actor:GroundPoint,heading:number,now:number):Work|undefined {
    let site=this.sites.get(key);
    if(!site && this.sites.size<256){
      site={x:actor.x+Math.sin(heading)*1.75,z:actor.z-Math.cos(heading)*1.75,heading,at:now,touched:now,army};
      this.sites.set(key,site);
    }
    if(site)site.touched=now;
    return site;
  }
  collect(now:number,visible:Set<string>,inView:(x:number,z:number)=>boolean){
    let count=0;
    for(const [key,site] of this.sites){
      const abandoned=now-site.touched;
      if(!visible.has(site.army)||abandoned>4){this.sites.delete(key);continue;}
      if(!inView(site.x,site.z))continue;
      this.records.set([site.x,site.z,0,0,site.at,clamp((4-abandoned)/1.2),0,site.heading],count++*16);
    }
    return {records:this.records,count};
  }
}
