import { wrappedDeltaX } from '../game/geometry';
import { isAircraftKind, isShipKind } from './army-map-presentation';
import { CombatEffectPool, EFFECT_KIND as FX } from './combat-effects';
import type { DisplayedActor } from './visible-actor';

type Point = { x:number; z:number; height:number };
type Surface = (x:number,z:number) => boolean;
export interface AirExchange {
  now: number;
  width: number;
  from?: Point;
  target: Point;
  type: 'drop' | 'air' | 'ground' | 'flak';
  water: Surface;
  /** One deliberately small group of cues per observed combat pulse. */
  sequence: number;
  amount: number;
}

/** Impact, spray and the drift of the smoke share one clock. No callbacks
 * survive changing sessions and no emitters persist on a hidden unit. */
function burst(pool: CombatEffectPool, at: Point, now: number, strength: number,
  water: boolean, inAir: boolean, seed: number) {
  const { x,z,height } = at;
  if (water && !inAir) {
    pool.spawn(FX.splash,x,z,{ now,height:.9,worldSize:3*strength,lifetimeMs:730 });
    pool.spawn(FX.ripple,x,z,{ now:now+50,height:.12,worldSize:5*strength,lifetimeMs:1800 });
    for(const side of [-1,1]) {
      pool.spawn(FX.splash,x+side*1.1,z+side*.6,{ now:now+95,height:.5,worldSize:1.55*strength,lifetimeMs:530 });
    }
    return;
  }
  if(!inAir)pool.spawn(FX.ash,x,z,{ now,height:.11,worldSize:3.72*strength });
  pool.spawn(FX.explosion,x,z,{ now,height:height+1.12*strength,worldSize:3.26*strength,lifetimeMs:770 });
  pool.spawn(FX.impact,x,z,{ now,height:height+.55,worldSize:2.19*strength,lifetimeMs:195 });
  pool.spawn(FX.smoke,x,z,{ now:now+175,height:height+.77,worldSize:2.84*strength,lifetimeMs:inAir?1250:3850 });
  if(inAir) return;
  pool.spawn(FX.smoke,x+.45,z-.26,{ now:now+540,height:height+1.38,worldSize:2.18*strength,lifetimeMs:3160 });
  for(let i=0;i<4;i++){
    const dir=seed+i*2.39;
    pool.spawn(FX.debris,x,z,{ now:now+i*14, dir, travel:(2.2+i*.75)*strength, height:.24,
      arc:1.37+.42*i,worldSize:.28*strength,lifetimeMs:560+i*82 });
    pool.spawn(FX.dust,x+Math.cos(dir)*1.75,z+Math.sin(dir)*1.75,{ now:now+76+i*26,
      worldSize:1.57*strength, height:.45, intensity:.73, lifetimeMs:980 });
  }
}

/** With a concealed source the only cue is at the disclosed event position.
 * Otherwise sample each release separately so a moving wing leaves a short
 * sequence of falls instead of several sprites from the same point. */
export function airExchange(pool: CombatEffectPool, cue: AirExchange): number {
  const { now, type, target, from, sequence } = cue;
  const dx = from ? wrappedDeltaX(from.x,target.x,cue.width) : 0;
  const dz = from ? target.z-from.z : 0;
  const dir = Math.atan2(dz,dx);
  const scatter = from ? (sequence - (cue.amount-1)*.5) * (type==='drop'?3.45:1.22) : 0;
  const x = (from ? from.x + dx : target.x) + scatter*Math.cos(dir);
  const z = target.z + scatter*Math.sin(dir);
  const inAir = type==='air' || type==='flak';
  const fall = type==='drop';
  const duration = !from ? 0 : fall ? 865 : type==='flak' ? 455 : 225;
  if(from) {
    const travel=Math.hypot(x-from.x,z-from.z);
    const heading=Math.atan2(z-from.z,x-from.x);
    if (!fall) pool.spawn(FX.muzzleFlash,from.x,from.z,{ now, height:from.height, dir:heading,
      worldSize:type==='flak'?.68:.39,lifetimeMs:87 });
    pool.spawn(fall ? FX.falling : FX.tracer,from.x,from.z,{ now,height:from.height,dir:heading,travel,
      arc:-target.height,worldSize:fall?.43:.37,lifetimeMs:duration });
  }
  const impact={x,z,height:target.height};
  if(type==='ground' && sequence!==cue.amount-1 && from){
    pool.spawn(FX.impact,x,z,{ now:now+duration,height:target.height,worldSize:1,lifetimeMs:247 });
    pool.spawn(cue.water(x,z)?FX.splash:FX.dust,x,z,{ now:now+duration,height:.45,worldSize:1.24 });
  } else {
    burst(pool,impact,now+duration,type==='air'?.53:type==='flak'?.67:fall?1.06:.75,cue.water(x,z),inAir,dir+.9*sequence);
  }
  return duration;
}

export const FALL_SECONDS = 2;
export const FALL_DISTANCE = 12;

/** A loss has a visual lifetime, independent of how quickly the next
 * campaign projection arrives. Use the same fall as the airframe shader. */
export function actorLoss(pool: CombatEffectPool, actor: DisplayedActor, now: number,
  water: Surface, terrain: (x:number,z:number)=>number) {
  const { x,z,height,kind } = actor;
  if(kind===0 || kind===7) {
    pool.spawn(FX.dust,x,z,{ now,height:.28,worldSize:.82,lifetimeMs:790 });
    return;
  }
  if(isAircraftKind(kind) && actor.flying>.1) {
    const dx=Math.sin(actor.heading)*FALL_DISTANCE,dz=-Math.cos(actor.heading)*FALL_DISTANCE;
    pool.spawn(FX.explosion,x,z,{ now,height,worldSize:1.94,lifetimeMs:550 });
    for(let i=0;i<12;i++){
      const t=i/12, px=x+dx*t,pz=z+dz*t;
      const root=Math.max(.35,terrain(px,pz));
      pool.spawn(FX.smoke,px,pz,{ now:now+FALL_SECONDS*1000*t,height:Math.max(.25,(actor.root-root)*(1-t*t)+.85),
        worldSize:1.42-.49*t,intensity:.75,lifetimeMs:1450 });
    }
    burst(pool,{x:x+dx,z:z+dz,height:.51},now+1000*FALL_SECONDS,1.3,water(x+dx,z+dz),false,actor.heading);
    return;
  }
  if(isShipKind(kind)) {
    pool.spawn(FX.explosion,x,z,{ now,height:2.1,worldSize:3.6,lifetimeMs:880 });
    pool.spawn(FX.smoke,x,z,{ now,height:2.6,worldSize:3.22,lifetimeMs:4580 });
    burst(pool,actor,now+1020,1.39,true,false,actor.heading);
    return;
  }
  burst(pool,actor,now,1.12,false,false,actor.heading);
}
