import { wrappedDeltaX } from '../game/geometry';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import { isAircraftKind, isShipKind } from './army-map-presentation';
import type { StrategyCamera } from './camera';
import { sampleActor, type ActorFrame } from './visible-actor';

export interface CameraSubject {
  x: number;
  z: number;
  y: number;
  distance: number;
  slot?: number;
  pitch?: number;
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
      const offset=ship?2.45:air?actor.size*1.16:1.36;
      const distance=ship?49:air?(actor.kind===14?29:41):crossing?35:32;
      best={x:actor.x,z:actor.z,y:actor.root+offset,distance,slot,pitch:air?.362:ship?.385:.475};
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
    const dx=wrappedDeltaX(camera.target[0],p.x,camera.wrapX?camera.worldWidth:0);
    const dz=p.z-camera.target[2];
    // Approach the nearest copy of an army across the date line. At close
    // range use a short time constant so a fast plane never escapes the shot.
    const delta=Math.hypot(dx,dz);
    const catchup=Math.max(0,1-camera.distance*.25/Math.max(.001,delta));
    const time=this.acquiring ? 6.4 : 12;
    const pan=this.reduced?1:Math.max(this.acquiring?0:catchup,ramp(dt,time));
    camera.target[0]+=dx*pan;
    camera.target[2]+=dz*pan;
    const y=flat ? 0 : p.y;
    const start=this.altitude??camera.target[1];
    this.altitude=start+(y-start)*(this.reduced ? 1 : ramp(dt,11));
    const zoom=this.reduced?1:ramp(dt,5.25);
    if(this.automaticZoom){
      const size=Math.max(camera.minDistance,p.distance*(flat?1.62:1));
      const desired=Math.min(camera.maxDistance,Math.max(size,delta*.95));
      const factor=this.reduced ? size/camera.distance : Math.pow(desired/camera.distance,zoom);
      camera.distance*=factor;
    }
    if(this.automaticPitch){
      const pitch=flat?1.26:p.pitch??.49;
      camera.pitch+=(pitch-camera.pitch)*zoom;
    }
    if(delta<3)this.acquiring=false;
  }
}
