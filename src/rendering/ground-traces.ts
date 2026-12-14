import spans from '../../unit-art/collection/overhead-spans.json';
import type { Design } from '../../unit-art/collection/catalog';
import { TROOP_MODEL_SCALE } from '../shaders/land-animation-constants';
import { wrappedDeltaX } from '../game/geometry';
import { type CollectResult, EFFECT_KIND as FX, EFFECT_STRIDE } from './combat-effects';
import { turnDelta } from './exchange-pose';
import { runningGear } from './running-gear';

export const TYRE = 16, BELT = 17, PRINT = 18;
export const MAX_TRACES = 640;

interface Step {
  x:number; z:number; heading:number; at:number; travelled:number;
}

interface Trace {
  kind:number; x:number; z:number; at:number; duration:number;
  phase:number; size:number; strength:number; wet:number;
  dx:number; dz:number;
}

interface Path {
  design:number;
  mark:Step;
  live:boolean;
  traces:Trace[];
}

const fade = (v:number) => Math.min(1,Math.max(0,v));

/** History is owned by a disclosed representative rather than the global
 * effects pool. Retiring a contact instantly retires its footprints, wheel
 * marks and dust. No history is reconstructed from undisclosed waypoints. */
export class GroundTraces {
  private paths = new Map<string,Path>();
  private buffer?: Float32Array;

  begin() {
    for (const path of this.paths.values()) path.live = false;
  }

  follow(key:string, design:Design, point:Step, moving:boolean, retreat:boolean, seed:number, width:number, rain:number) {
    const path = this.paths.get(key);
    if (!path || path.design!==design.index || point.at-path.mark.at>1.3 || point.at<path.mark.at) {
      if (moving) this.paths.set(key,{design:design.index, mark:point, traces:[], live:true});
      else this.paths.delete(key);
      return;
    }
    path.live = true;
    const a=path.mark;
    const dx=wrappedDeltaX(a.x,point.x,width), dz=point.z-a.z;
    const span=Math.hypot(dx,dz);
    const age=point.at-a.at;
    const advance=point.travelled-a.travelled;
    const delta=turnDelta(a.heading,point.heading);
    // A snapshot jump, spawn or rebase must not draw a line across town.
    if (!moving || advance<0 || span>Math.min(18,1.8+30*age) || Math.abs(delta)>1.3) {
      path.mark=point;
      path.live=moving || path.traces.length>0;
      return;
    }
    if (advance<.032 || span<.032) return;
    const wet=fade(rain);
    const gear=runningGear(design);
    const lifetime=2.85+4.38*wet;
    const intensity=.384+.193*wet;
    const traces=path.traces;
    const at=(t:number)=>a.at+age*t;
    const contact=(t:number,lateral:number,behind:number) => {
      const h=a.heading+delta*t;
      return {x:a.x+dx*t+lateral*Math.cos(h)-behind*Math.sin(h),
        z:a.z+dz*t+lateral*Math.sin(h)+behind*Math.cos(h)};
    };
    if (gear) {
      const tracked=design.family.endsWith('-tank');
      const [width,length]=gear.wheels;
      const size=tracked ? width*.18 : width*.107;
      const lateral=width-size;
      const rear=length*(tracked?.75:.93);
      // Short chords keep the trail on a convex bridge and avoid gaps
      // between two rear wheel paths when the body turns.
      const pieces=Math.max(1,Math.ceil(span/1.82),Math.ceil(Math.abs(delta)*4.3));
      for (const side of [-1,1]) {
        let start=contact(0,side*lateral,rear);
        for (let k=1; k<=pieces; k++) {
          const t=k/pieces;
          const end=contact(t,side*lateral,rear);
          const x=end.x-start.x,z=end.z-start.z;
          if (x*x+z*z>.0001) traces.push({
            kind:tracked?BELT:TYRE,...start,dx:x,dz:z,at:at(t),duration:lifetime,
            phase:a.travelled+advance*(k-1)/pieces, size,strength:intensity,wet,
          });
          start=end;
        }
      }
      const spacing=retreat?1.81:tracked?1.21:1.55;
      const puff=Math.floor(point.travelled/spacing+seed);
      if (puff!==Math.floor(a.travelled/spacing+seed) && (retreat || wet<.84)) {
        const speed=fade(span/Math.max(.11,age)/5.8);
        const t=fade(((puff-seed)*spacing-a.travelled)/advance);
        const pos=contact(t,lateral*((puff&1)?-1:1),rear);
        traces.push({kind:retreat?FX.smoke:FX.dust,...pos,dx:0,dz:0,at:at(t),
          duration:retreat?1.79:1.83,phase:(seed+puff*.683)%1,size:(retreat?1.91:tracked?2.54:1.96)*(.5+.5*speed),
          strength:retreat?.78:(.33+.52*speed)*(1-wet),wet});
      }
    } else if (design.family==='infantry' || design.family==='militia') {
      // The export carries the exact travel per walk cycle. Heel strikes
      // are half a cycle apart, with the right boot leading at phase zero.
      const stride=spans[design.id as keyof typeof spans][1]*TROOP_MODEL_SCALE;
      const first=2*(a.travelled/stride+seed);
      const last=2*(point.travelled/stride+seed);
      for (let n=Math.floor(first)+1;n<=last;n++) {
        const t=(n-first)/(last-first);
        const heading=a.heading+delta*t;
        const pos=contact(t,((n&1)?-1:1)*.098*TROOP_MODEL_SCALE,-stride*(retreat?.2165:.263)+.12);
        traces.push({kind:PRINT,...pos,dx:.41*Math.sin(heading),dz:-.41*Math.cos(heading),
          at:at(t),duration:lifetime*.83,phase:n&1,size:.112,strength:intensity*.88,wet});
      }
    }
    if (traces.length>128) traces.splice(0,traces.length-128);
    path.mark=point;
  }

  end(now:number) {
    for (const [key,path] of this.paths) {
      if (!path.live) { this.paths.delete(key); continue; }
      let n=0;
      for (const trace of path.traces) if (now-trace.at<trace.duration) path.traces[n++]=trace;
      path.traces.length=n;
    }
  }

  collect(combat:CollectResult, now:number, cameraDistance:number, enabled:boolean):CollectResult {
    if (!enabled || cameraDistance>=328 || !this.paths.size) return combat;
    const total = combat.count+MAX_TRACES;
    if (!this.buffer || this.buffer.length<total*EFFECT_STRIDE) {
      this.buffer=new Float32Array(Math.max(1024,total)*EFFECT_STRIDE);
    }
    const out=this.buffer;
    let count=0;
    // Distribute a bounded budget across the formation, newest first.
    const perActor=Math.ceil(MAX_TRACES/this.paths.size);
    for (const path of this.paths.values()) {
      if (now-path.mark.at>1.3) continue;
      const end=Math.max(0,path.traces.length-perActor);
      for (let i=path.traces.length-1;i>=end && count<MAX_TRACES;i--) {
        const tr=path.traces[i];
        const age=(now-tr.at)/tr.duration;
        if (age<0 || age>=1) continue;
        const mark=tr.kind>=TYRE;
        const range=mark?(tr.kind===PRINT?99:204):328;
        if (cameraDistance>=range) continue;
        const intensity=tr.strength*fade((range-cameraDistance)/(range*.48));
        const n=count++*EFFECT_STRIDE;
        out[n]=tr.x;out[n+1]=tr.z;out[n+2]=tr.kind;out[n+3]=age;
        out[n+4]=tr.phase;out[n+5]=mark?tr.size:1;out[n+6]=intensity;out[n+7]=mark?tr.wet:-999;
        out[n+8]=mark?tr.dx:tr.kind===FX.smoke?1.38:.18;out[n+9]=tr.dz;
        out[n+10]=0;out[n+11]=mark?0:tr.size;
      }
    }
    if (!count) return combat;
    // Never evict combat or obscure it with a ground decal.
    if (combat.count) out.set(combat.floats.subarray(0,combat.count*EFFECT_STRIDE),count*EFFECT_STRIDE);
    return {floats:out,count:count+combat.count};
  }

  clear() { this.paths.clear(); }
}
