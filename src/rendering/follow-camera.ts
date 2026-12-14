import { wrappedDeltaX } from '../game/geometry';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import bounds from '../../unit-art/collection/overhead-spans.json';
import { actorDesign, isAircraftKind, isShipKind } from './army-map-presentation';
import type { StrategyCamera } from './camera';
import { sampleActor, type ActorFrame } from './visible-actor';

export interface CameraSubject {
  x: number;
  z: number;
  y: number;
  distance: number;
  slot?: number;
  pitch?: number;
  velocity?: Point;
  halfLength?: number;
}
type Point = { x: number; z: number };

/** Read the same interpolated pose as the model, including its runway height.
 * Follow one stable representative unless somebody is using the gangway. */
export function cameraSubject(frame: ActorFrame | undefined, previous: number | undefined, now: number,
  fallback: Point, height: (x:number,z:number)=>number, wall=Date.now()): CameraSubject {
  let best: CameraSubject | undefined;
  let priority=-Infinity;
  if(frame && (frame.synced===undefined ? wall-frame.at<1500 : now-frame.synced<1.5)){
    for(let i=0;i<frame.records.length/16;i++){
      const actor=sampleActor(frame,i,now,height,wall);
      if(!actor || actor.flags&16)continue;
      const slot=frame.records[i*16+9];
      const pose=frame.poses?.[i*POSE_SIZE];
      const ship=isShipKind(actor.kind);
      const air=isAircraftKind(actor.kind);
      const crossing=pose===SUPPORT.ramp;
      const working=crossing && (actor.flags&2)!==0;
      const score=(working?100:crossing?15:ship?12:10)+(slot===previous?26:0);
      if(score<=priority)continue;
      priority=score;
      const hull=ship ? actorDesign(actor.kind,actor.design) : undefined;
      const span=hull && (bounds as Record<string,number[]>)[hull.id];
      const halfLength=span?.[3];
      const offset=ship?Math.max(2.45,(span?.[4]??0)*.39):air?actor.size*1.16:1.36;
      const distance=ship?49:air?(actor.kind===14?29:41):crossing?35:32;
      const k=i*16, duration=frame.records[k+14];
      const age=frame.synced===undefined ? (wall-frame.at)/1000 : now-frame.synced;
      // Use the visible leg, never a hidden future order or the direction
      // the model faces. Reversing out of a berth is a common exception.
      const moving=(actor.flags & 2) && duration>.008 && age < duration+.054;
      const velocity=moving ? {
        x:(frame.records[k+12]-frame.records[k])/duration,
        z:(frame.records[k+13]-frame.records[k+1])/duration,
      } : undefined;
      best={x:actor.x,z:actor.z,y:actor.root+offset,distance,slot,velocity,halfLength,pitch:air?.362:ship?.385:.475};
    }
  }
  return best ?? { ...fallback, y:height(fallback.x,fallback.z)+1.65, distance:63 };
}

const ramp=(dt:number,speed:number)=>1-Math.exp(-dt*speed);

/** The camera owns view state only. It receives fresh, disclosed samples
 * from the presentation, and never holds a game object or an order. */
export class ArmyFollow {
  private focus?: CameraSubject;
  private tracked?: string;
  private automaticZoom=false;
  private automaticPitch=false;
  private acquiring=false;
  private reduced=false;
  private altitude?: number;
  private leadX=0;
  private leadZ=0;
  private clearance=0;
  private elapsed=0;
  sightline?: (subject:CameraSubject, dx:number,dz:number)=>number;
  private release?: ()=>void;
  get id(){return this.tracked;}
  get slot(){return this.focus?.slot;}
  get height(){return this.altitude;}

  start(id: string, reduced = false, release?: ()=>void) {
    this.stop();
    this.tracked=id;
    this.reduced=reduced;
    this.release=release;
    this.acquiring=true;
    this.leadX=this.leadZ=this.clearance=this.elapsed=0;
    this.automaticPitch=this.automaticZoom=true;
  }
  observe(subject: CameraSubject) {
    if(this.tracked!==undefined)this.focus=subject;
  }
  setReduced(reduced:boolean){this.reduced=reduced;}
  orbit(){this.automaticPitch=false;}
  zoom(){this.automaticZoom=false;}
  stop() {
    this.focus=undefined;
    this.tracked=undefined;
    this.acquiring=false;
    const fn=this.release;
    this.release=undefined;
    fn?.();
  }
  clear() {
    this.stop();
    this.altitude=undefined;
  }

  update(camera: StrategyCamera, seconds: number, flat: boolean, defaultHeight: number) {
    const p=this.focus;
    const dt=Math.max(0,seconds);
    if(!p){
      if(this.altitude!==undefined){
        const t=this.reduced||flat ? 1 : ramp(dt,9);
        this.altitude+=(defaultHeight-this.altitude)*t;
        if(Math.abs(this.altitude-defaultHeight)<.015)this.altitude=undefined;
      }
      return;
    }
    this.elapsed+=dt;
    const frameWidth=Math.min(1,camera.viewportWidth/Math.max(1,camera.viewportHeight));
    const vx=p.velocity?.x??0, vz=p.velocity?.z??0;
    const horizon=Math.min(.59, .119*Math.min(p.distance,camera.distance)*frameWidth/Math.max(.001,Math.hypot(vx,vz)));
    const adjust=this.reduced?1:ramp(dt,5.46);
    this.leadX+=((this.reduced ? 0 : vx*horizon)-this.leadX)*adjust;
    this.leadZ+=((this.reduced ? 0 : vz*horizon)-this.leadZ)*adjust;
    const dx=wrappedDeltaX(camera.target[0],p.x,camera.wrapX?camera.worldWidth:0)+this.leadX;
    const dz=p.z+this.leadZ-camera.target[2];
    // Approach the nearest copy of an army across the date line. At close
    // range use a short time constant so a fast plane never escapes the shot.
    const delta=Math.hypot(dx,dz);
    const catchup=Math.max(0,1-camera.distance*frameWidth*.129/Math.max(.001,delta));
    const time=this.acquiring ? 6.4 : 12;
    const pan=this.reduced?1:Math.max(this.acquiring?0:catchup,ramp(dt,time));
    camera.target[0]+=dx*pan;
    camera.target[2]+=dz*pan;
    const y=flat ? 0 : p.y;
    const start=this.altitude??camera.target[1];
    this.altitude=start+(y-start)*(this.reduced ? 1 : ramp(dt,11));
    const zoom=this.reduced?1:ramp(dt,5.25);
    if(this.automaticZoom){
      // A ship broadside or a plane in a bank must also fit a portrait view.
      const fit=Math.max(1,.741/Math.max(.29,frameWidth));
      const hull=(p.halfLength??0)*3.63/Math.max(.29,frameWidth);
      const size=Math.max(camera.minDistance,Math.max(hull,p.distance*fit)*(flat?1.62:1));
      const desired=Math.min(camera.maxDistance,Math.max(size,delta*.95));
      const factor=this.reduced ? size/camera.distance : Math.pow(desired/camera.distance,zoom);
      camera.distance*=factor;
    }
    if(this.automaticPitch){
      const pitch=flat?1.26:p.pitch??.49;
      if(this.sightline && !flat && !this.reduced && p.slot!==undefined && camera.distance<155){
        const reach=Math.min(49,camera.distance*Math.cos(pitch));
        const needed=this.sightline(p,this.leadX+Math.sin(camera.yaw)*reach,this.leadZ+Math.cos(camera.yaw)*reach);
        // Rise in time to clear a street front, settle slowly past it.
        this.clearance=Math.max(needed,this.clearance-dt*.42);
      } else this.clearance=0;
      const next=Math.max(pitch,this.clearance);
      camera.pitch+=(next-camera.pitch)*(this.clearance>camera.pitch?ramp(dt,8):zoom);
    }
    if(delta<Math.max(3,p.distance*.14) || this.elapsed>.82)this.acquiring=false;
  }
}
