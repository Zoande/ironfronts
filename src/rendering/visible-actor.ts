import { designNumber } from '../../unit-art/collection/catalog';
import { POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import { isAircraftKind, isShipKind } from './army-map-presentation';
import { displayedPosition, displayedYaw, turnDelta } from './exchange-pose';

export interface ActorFrame {
  records: Float32Array;
  designs?: Float32Array;
  poses?: Float32Array;
  at: number;
  synced?: number;
}
type Height = (x: number,z: number) => number;
export interface DisplayedActor {
  x: number; z: number;
  height: number;
  root: number;
  heading: number;
  pitch: number;
  bank: number;
  size: number;
  flying: number;
  kind: number;
  design: number;
  flags: number;
  family?: string;
}

/** One bounded sample for an effect origin, hit, loss, camera or map sprite.
 * Height above terrain is the effects convention. Root is the absolute
 * vertical position of the mesh origin on the ground, ramp or flight path. */
export function sampleActor(frame: ActorFrame, index: number, now: number,
  terrain: Height, wallMs = Date.now(), includeAttachments = false): DisplayedActor | undefined {
  const { records, poses } = frame;
  const i = index * 16;
  if (i < 0 || i + 15 >= records.length) return;
  const age = Math.max(0, frame.synced === undefined ? (wallMs - frame.at) / 1000 : now - frame.synced);
  const duration = records[i+14];
  const t = duration > 0 ? Math.min(1, age/duration) : 0;
  const kind = records[i+3], flags = records[i+6], design = frame.designs?.[index] ?? 0;
  const offset = index*POSE_SIZE;
  const support = poses?.[offset] ?? SUPPORT.ground;
  const lerp = (a: number,b: number) => a+(b-a)*t;
  const channel = (k: number) => lerp(poses![offset+4+k], poses![offset+8+k]);
  // Crated passengers and the underway hull's cargo are attachments. Only
  // the carrier can be the source of a combat or destruction event.
  if (!includeAttachments && (support === SUPPORT.cargo || (support === SUPPORT.ramp && channel(2) > .12))) return;
  const point=displayedPosition(records,i,age);
  let heading=displayedYaw(records[i+11],records[i+7],age);
  let pitch=flags & 2048 ? records[i+8] : 0;
  let bank=0, size=1, flying=0;
  const plane=isAircraftKind(kind);
  if (support === SUPPORT.flight) {
    heading=records[i+11]+turnDelta(records[i+11],records[i+7])*t;
    size=lerp(poses![offset+1],poses![offset+2]);
    flying=channel(1); bank=channel(2); pitch=channel(3);
  } else if (plane && (flags&128)) {
    // Older unannotated records can still be used by replay tools.
    flying=1;
    if(flags&64) {
      const orbit=now*.44+records[i+9]*Math.PI*2;
      point.x+=Math.cos(orbit)*18; point.z+=Math.sin(orbit)*18;
      heading=orbit+Math.PI;
    }
  } else if(support === SUPPORT.cargo) {
    point.x+=Math.cos(heading)*poses![offset+1];
    point.z+=Math.sin(heading)*poses![offset+1];
  } else if((flags&8) && (!(flags&2) || (flags&2048) || (kind>=9 && kind<=12)) && ![0,5,7,11].includes(kind)){
    heading=records[i+11];
  }
  const river=support===SUPPORT.river || (support===SUPPORT.cargo && poses![offset+3]===1);
  const ground=isShipKind(kind) && !river ? .35 : Math.max(.35,terrain(point.x,point.z));
  const root=support===SUPPORT.cargo ? (river?channel(0):.35)+poses![offset+2]
    : river ? channel(0)
    : support===SUPPORT.flight || support===SUPPORT.ramp || support===SUPPORT.apron
    ? channel(0) : support===SUPPORT.chassis ? Math.max(.73,ground)+channel(2) : ground + flying*17;
  const height=Math.max(.12,root-ground+(plane ? size*(kind===14 ? 1.17 : 1.4) : .4));
  return { ...point, root, height, bank, pitch, flying, size, kind, design,
    family: designNumber(design)?.family, heading, flags };
}

export function firstActor(frame: ActorFrame | undefined, now: number, terrain: Height,
  requestedKind?: number, wallMs = Date.now()): DisplayedActor | undefined {
  if (!frame || wallMs-frame.at>1000) return;
  for(let i=0;i<frame.records.length/16;i++){
    const actor=sampleActor(frame,i,now,terrain,wallMs);
    if(!actor)continue;
    if(requestedKind===-1 && (!isAircraftKind(actor.kind) || actor.flying<.35))continue;
    if(requestedKind!==undefined && requestedKind>=0 && requestedKind!==actor.kind)continue;
    return actor;
  }
}

/** Freeze the pose that was visible at the event, never the beginning of a
 * stale leg. Destruction remains opt-in from an authoritative event. */
export function lossFrame(frame: ActorFrame | undefined, now: number, terrain: Height, wallMs = Date.now()) {
  if(!frame || wallMs-frame.at>1600) return;
  const actors: DisplayedActor[]=[];
  const data = new Float32Array(Math.min(64,frame.records.length));
  const variants = new Float32Array(data.length/16);
  const supports = new Float32Array(variants.length*POSE_SIZE);
  for(let i=0; i<frame.records.length/16 && actors.length<4;i++){
    const actor=sampleActor(frame,i,now,terrain,wallMs);
    if(!actor)continue;
    const { x,z,kind,heading,flying,root,size,bank,pitch }=actor;
    const n=actors.length,k=n*16;
    data.set(frame.records.subarray(i*16,i*16+16),k);
    data[k]=x;data[k+1]=z;
    data[k+6] = 16 | (flying>.1 ? 128 : 0);
    data[k+7]=data[k+11]=heading;
    data[k+12]=x;data[k+13]=z;data[k+14]=0;
    variants[n]=actor.design;
    if (isAircraftKind(kind)) {
      supports.set([SUPPORT.flight,size,size,0,root,flying,bank,pitch,root,flying,0,0],n*POSE_SIZE);
    } else if(frame.poses?.[i*POSE_SIZE]===SUPPORT.river) {
      supports.set([SUPPORT.river,0,0,0,root,0,0,0,root,0,0,0],n*POSE_SIZE);
    } else if(frame.poses?.[i*POSE_SIZE]===SUPPORT.chassis) {
      const o=i*POSE_SIZE;
      const age=Math.max(0,frame.synced===undefined ? (wallMs-frame.at)/1000 : now-frame.synced);
      const t=Math.min(1,age/Math.max(.001,frame.records[i*16+14]));
      const f=frame.poses;
      supports.set(f.subarray(o,o+4),n*POSE_SIZE);
      for(let j=4;j<8;j++){
        const v=f[o+j]+(f[o+j+4]-f[o+j])*t;
        supports[n*POSE_SIZE+j]=supports[n*POSE_SIZE+j+4]=v;
      }
    } else if(frame.poses?.[i*POSE_SIZE]===SUPPORT.ramp) {
      supports.set([SUPPORT.apron,0,0,0,root,0,0,0,root,0,0,0],n*POSE_SIZE);
    }
    actors.push(actor);
  }
  if(!actors.length)return;
  return { records:data.subarray(0,actors.length*16), designs:variants.subarray(0,actors.length),
    poses:supports.subarray(0,actors.length*POSE_SIZE), actors };
}
