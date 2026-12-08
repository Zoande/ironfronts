export interface GroundPoint { x:number; z:number }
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
