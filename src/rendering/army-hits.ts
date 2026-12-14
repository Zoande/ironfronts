import bounds from '../../unit-art/collection/overhead-spans.json';
import { armyMarkerOpacity, counterScale, selectedLift } from '../shaders/army-marker-visibility';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import { actorDesign } from './army-map-presentation';
import { presentedArmyPosition, type ArmyPickEntry, type CounterTarget } from './army-motion';
import { type ActorFrame, sampleActor } from './visible-actor';
import type { StrategyCamera } from './camera';

export interface HitFrame extends ActorFrame {
  details?:Float32Array;
}

export interface HitView {
  zoom:number;
  now:number;
  copies:readonly number[];
  width:number;
  terrain:(x:number,z:number)=>number;
  actorGround?:(x:number,z:number)=>number;
  /** Pixel deltas from target centre to pointer and pixels per metre. */
  relative:(x:number,y:number,z:number)=>[number,number,number] | undefined;
  ray:{origin:ArrayLike<number>; direction:ArrayLike<number>};
  flat?:boolean;
}

export function perspectivePointer(camera:StrategyCamera, rect:DOMRect, clientX:number, clientY:number,
  width:number, now:number, terrain:HitView['terrain'], actorGround?:HitView['actorGround']):HitView {
  const x=clientX-rect.left, y=clientY-rect.top, m=camera.viewProjection;
  return {
    zoom:camera.distance, now, width, copies:width ? [-width,0,width] : [0], terrain,actorGround,
    ray:camera.screenRay(clientX,clientY),
    relative:(u,v,w)=>{
      const clip=m[3]*u+m[7]*v+m[11]*w+m[15];
      if(clip<=.001)return;
      const dx=(m[0]*u+m[4]*v+m[8]*w+m[12])/clip;
      const dy=(m[1]*u+m[5]*v+m[9]*w+m[13])/clip;
      return [x-(1+dx)*rect.width*.5,y-(1-dy)*rect.height*.5,camera.projection[5]*rect.height*.5/clip];
    },
  };
}

/** CSS pixel offsets from the projected army. Canvas draws rows underneath
 * its card. The painted WebGPU roster has a separate world anchor. */
export function counterHit(counter:CounterTarget, dx:number, dy:number, zoom:number, flat=false) {
  if (zoom >= 5000 || armyMarkerOpacity(zoom) < .04) return Infinity;
  if (flat) {
    if (Math.abs(dx) <= (counter.contact ? 23 : 32) && Math.abs(dy) <= 16) return (dx*dx+dy*dy)/9600;
    if (counter.selected && !counter.contact && zoom < 1900 && Math.abs(dx) <= 27
      && dy >= 16 && dy < 16 + counter.rows*17) return .22;
    return Infinity;
  }
  const scale = counterScale(zoom);
  const x = dx/scale, y = (dy + (counter.selected ? selectedLift(zoom) : 0))/scale;
  // Both identified and unknown armies use the same painted cartouche.
  return Math.abs(x) <= 35 && Math.abs(y) <= 21 ? (x*x+y*y)/9600 : Infinity;
}

function box(ray:HitView['ray'],x:number,y:number,z:number,heading:number,w:number,h:number,l:number) {
  const c=Math.cos(heading),s=Math.sin(heading);
  const {origin,direction:d}=ray;
  const u=origin[0]-x,v=origin[2]-z;
  let min=0,max=Infinity;
  function slab(p:number,q:number,r:number) {
    if(Math.abs(q)<.000001)return Math.abs(p)<=r;
    const a=(-r-p)/q,b=(r-p)/q;
    min=Math.max(min,Math.min(a,b));
    max=Math.min(max,Math.max(a,b));
    return min<=max;
  }
  return slab(u*c+v*s,d[0]*c+d[2]*s,w) && slab(origin[1]-y,d[1],h) &&
    slab(v*c-u*s,d[2]*c-d[0]*s,l);
}

/** Test only the models belonging to this disclosed formation. The attachment
 * can be picked as its carrier, never as an independent or hidden stack. */
export function displayedHit(entry:ArmyPickEntry, elapsedMs:number, view:HitView, frame?:HitFrame):number {
  const counter=entry.counter!;
  const {width,zoom,terrain,now,copies}=view;
  let best=Infinity;
  const wrapped=(x:number)=>width ? x-Math.floor(x/width)*width : x;
  if(zoom>100) {
    const {x,z}=presentedArmyPosition(entry,elapsedMs);
    const u=wrapped(x), y=terrain(u,z)+4;
    for(const offset of copies) {
      const delta=view.relative(u+offset,y,z);
      if(delta)best=Math.min(best,counterHit(counter,delta[0],delta[1],zoom,view.flat));
      if (!view.flat && counter.selected && !counter.contact && counter.rows > 2 && zoom < 1800) {
        // armyCompositionVertex places a fixed 76.8 x 96 plaque at ground + 17.
        const roster = view.relative(u+offset,y+13,z);
        if (roster && Math.abs(roster[0]-58) <= 38.4 && Math.abs(roster[1]+selectedLift(zoom)-2) <= 48) {
          best = Math.min(best,.22);
        }
      }
    }
  }
  if(best<1 || !frame || counter.contact || zoom>=(view.flat?700:1900))return best;
  const age=Math.max(0,elapsedMs/1000);
  for(let i=counter.firstModel;i<counter.firstModel+counter.modelCount;i++) {
    const code=frame.details?.[2*i+1]??1, pair=-1-code, blend=Math.min(1,age/.46);
    const opacity=code>=0 ? code : ((pair&255)*(1-blend)+(pair>>>8)*blend)/255;
    if(opacity<.06)continue;
    const actor=sampleActor(frame,i,now,view.actorGround??terrain,0,true);
    if(!actor || actor.flags&16)continue;
    const o=i*POSE_SIZE;
    const pose=frame.poses;
    if(pose?.[o]===SUPPORT.ramp) {
      const t=Math.min(1,age/Math.max(.0001,frame.records[i*16+14]));
      if(pose[o+6]*(1-t)+pose[o+10]*t>.48)continue;
    }
    const design=actorDesign(actor.kind,actor.design);
    if(!design)continue;
    const [, ,w,l,h]=(bounds as Record<string,number[]>)[design.id];
    const y=actor.root+actor.size*h*.5;
    for(const offset of copies) {
      const x=wrapped(actor.x)+offset;
      const delta=view.relative(x,y,actor.z);
      if(!delta)continue;
      const [dx,dy,pixels]=delta;
      const r=actor.size*Math.max(w,l,h)*pixels;
      if(dx*dx+dy*dy>(r*2+21)**2)continue;
      const padding=8/pixels;
      if(box(view.ray,x,y,actor.z,actor.heading,w*actor.size+padding,h*actor.size*.5+padding,l*actor.size+padding)) {
        best=Math.min(best,.29+.69*Math.min(1,(dx*dx+dy*dy)/(r+13)**2));
      }
    }
  }
  return best;
}

/** A lifted counter can be 38px above the other stacks in its exact slot.
 * Restore repeat-click cycling after a real hit without giving the empty
 * space beneath an isolated selection its own target. */
export function includeStackMates(ids:string[], entries:readonly ArmyPickEntry[], ms:number, screen:HitView) {
  if(!ids.length || armyMarkerOpacity(screen.zoom)<.04)return ids;
  const lead=entries.find(e=>e.id===ids[0]);
  if(!lead?.counter)return ids;
  const shown=presentedArmyPosition(lead,ms);
  const hits=new Set(ids);
  for(const entry of entries) {
    if(!entry.counter || hits.has(entry.id))continue;
    const point=presentedArmyPosition(entry,ms);
    let dx=point.x-shown.x;
    if(screen.width)dx-=Math.round(dx/screen.width)*screen.width;
    if(dx*dx+(point.z-shown.z)**2<=.01)hits.add(entry.id);
  }
  return [...hits];
}
