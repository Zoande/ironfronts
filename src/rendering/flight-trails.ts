import { wrappedDeltaX } from '../game/geometry';
import { CombatEffectPool, EFFECT_KIND } from './combat-effects';
import { visibleFlight, type FlightLeg, type FlightPose } from './flight-motion';

type Tip = readonly [number,number,number];
interface Trail {
  leg: FlightLeg;
  design: number;
  health: number;
  last?: FlightPose;
  stamp?: number;
}

// The same bank channel and local axes as the skeletal airframe. Use the
// authored tip, including the individual design's sweep and dihedral.
function wingtip(tip: Tip, pose: FlightPose, side: number) {
  const scale=pose.size;
  const bank=-.54*pose.bank, c=Math.cos(bank), s=Math.sin(bank);
  const x=side*tip[0]*c-tip[1]*s, y=tip[1]*c+side*tip[0]*s;
  const z=tip[2]*Math.cos(pose.pitch)-y*Math.sin(pose.pitch);
  return { x:pose.x+scale*(x*Math.cos(pose.heading)+z*Math.sin(pose.heading)),
    z:pose.z+scale*(x*Math.sin(pose.heading)-z*Math.cos(pose.heading)),
    y:pose.y+scale*(y*Math.cos(pose.pitch)+tip[2]*Math.sin(pose.pitch)) };
}

/** Emit short connected ribbons only on tighter turns, plus a brief puff on
 * touchdown. Trails are local history; a camera jump drops the old end. */
export class FlightTrails {
  private readonly paths = new Map<string,Trail>();
  follow(key: string, leg: FlightLeg, design: number, health: number) {
    const path = this.paths.get(key);
    if (!path || path.design!==design) this.paths.set(key,{ leg, design, health });
    else { path.leg=leg;path.health=health; }
  }

  update(pool: CombatEffectPool, now: number, width: number, tipFor: (design:number)=>Tip|undefined,
    terrain: (x:number,z:number)=>number, wallMs = Date.now()) {
    let budget=14;
    for(const path of this.paths.values()){
      const { leg, last, stamp, health }=path;
      if(stamp!==undefined && now-stamp<.104) continue;
      const pose=visibleFlight(leg,now);
      path.stamp=now;
      path.last=pose;
      if(!last || stamp===undefined || now-stamp>.4 || !budget)continue;
      if (last.flying>=.018 && pose.flying<.018) {
        pool.spawn(EFFECT_KIND.dust,pose.x,pose.z,{now:wallMs,worldSize:.74,intensity:.42,
          height:Math.max(.09,pose.y-terrain(pose.x,pose.z)),lifetimeMs:450});
        budget--;
      }
      if(pose.flying<.76 || last.flying<.76 || budget<2)continue;
      if(health<.46){
        pool.spawn(EFFECT_KIND.smoke,pose.x,pose.z,{now:wallMs,height:pose.y+1-terrain(pose.x,pose.z),
          worldSize:health<.2?1.14:.69,intensity:.53,lifetimeMs:1000});
        budget--;
      }
      if(Math.abs(pose.bank)<.54 || budget<2)continue;
      const tip=tipFor(path.design);
      if(!tip)continue;
      for(const side of [-1,1]){
        const a=wingtip(tip,last,side), b=wingtip(tip,pose,side);
        const dx=wrappedDeltaX(a.x,b.x,width), dz=b.z-a.z;
        const distance=Math.hypot(dx,dz);
        if(distance<.08 || distance>10) continue;
        pool.spawn(EFFECT_KIND.vapor,a.x,a.z,{ now:wallMs,height:a.y,arc:b.y,dir:Math.atan2(dz,dx),
          travel:distance,worldSize:.116,intensity:Math.max(0,Math.abs(pose.bank)-.49)*1.95,lifetimeMs:685 });
        budget--;
      }
    }
  }

  retain(keys: ReadonlySet<string>) {
    for(const key of this.paths.keys())if(!keys.has(key))this.paths.delete(key);
  }

  clear() { this.paths.clear(); }
}
