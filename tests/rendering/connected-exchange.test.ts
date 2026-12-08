import {expect,it} from 'vitest';
import {displayedYaw,displayedPosition} from '../../src/rendering/exchange-pose';
import {CombatEffectPool,EFFECT_KIND} from '../../src/rendering/combat-effects';

it('samples the release on the displayed leg through the shorter mount turn',()=>{
  const model=new Float32Array(16);model[0]=10;model[12]=20;model[14]=.4;
  expect(displayedPosition(model,0,.2).x).toBeCloseTo(15);
  expect(displayedYaw(Math.PI-.2,-Math.PI+.2,.21)).toBeCloseTo(Math.PI);
});
it('commits the splash to the end of the projectile path and starts the ring after arrival',()=>{
  const fx=new CombatEffectPool(32);
  const duration=fx.spawnWeaponShot(12,10,20,40,60,{now:0,height:3},true);
  function events(t:number){
    const p=fx.collect(t,{x:10,z:20},1000);
    return Array.from({length:p.count},(_,i)=>Array.from(p.floats.subarray(i*12,i*12+12)));
  }
  const moving=events(duration/2).find(e=>e[2]===EFFECT_KIND.projectile)!;
  expect(moving[9]).toBeCloseTo(50);
  expect(events(duration-1).some(e=>e[2]===EFFECT_KIND.splash)).toBe(false);
  expect(events(duration).find(e=>e[2]===EFFECT_KIND.splash)?.slice(0,2)).toEqual([40,60]);
  expect(events(duration+110).some(e=>e[2]===EFFECT_KIND.ripple)).toBe(true);
});
