import { describe, expect, it } from 'vitest';
import { DEFAULT_SCENE, ScenePlayback, loadScene, saveScene } from '../../src/graphics/scene-preferences';
import { CombatEffectPool, EFFECT_KIND as FX, EFFECT_STRIDE } from '../../src/rendering/combat-effects';

describe('local motion and particle settings', () => {
  it('uses the device preference unless the player overrides it, resuming smoothly', () => {
    const clock = new ScenePlayback();
    clock.configure(DEFAULT_SCENE,false,0);
    expect(clock.ambient(5)).toBe(5);
    clock.configure(DEFAULT_SCENE,true,5);
    expect(clock.reduced).toBe(true);
    expect(clock.ambient(12)).toBe(5);
    clock.configure({...DEFAULT_SCENE,effects:'essential'},true,13);
    expect(clock.ambient(17)).toBe(5);
    expect(clock.particles).toBe(false);
    clock.configure({...DEFAULT_SCENE,motion:'full'},true,18);
    expect(clock.reduced).toBe(false);
    expect(clock.ambient(21)).toBe(8);
    expect(clock.rain).toBe(true);
    clock.configure({...DEFAULT_SCENE,motion:'reduced'},false,22);
    expect(clock.rain).toBe(false);
    expect(clock.particles).toBe(true);
    expect(clock.ambient(49)).toBe(9);
  });

  it('handles denied storage, malformed content and partial settings', () => {
    let stored = 'bad';
    const store = {getItem:()=>stored, setItem:(_k:string,v:string)=>{stored=v;}};
    expect(loadScene(store)).toEqual(DEFAULT_SCENE);
    stored = '{"motion":"reduced","effects":true}';
    expect(loadScene(store)).toEqual({motion:'reduced',effects:'full'});
    const chosen = {motion:'full',effects:'essential'} as const;
    saveScene(chosen,store);
    expect(loadScene(store)).toEqual(chosen);
    const deny = () => { throw Error('private browsing'); };
    expect(loadScene({getItem:deny})).toEqual(DEFAULT_SCENE);
    expect(()=>saveScene(chosen,{setItem:deny})).not.toThrow();
  });

  it('retains the exact flight and impact times and combines secondary bursts at the target', () => {
    const pool = new CombatEffectPool();
    const seen = (t:number, visible=true,particles=false,reduced=false) => {
      const out = pool.collect(t,{x:40,z:20},500,undefined,()=>visible,0,{particles,reduced});
      return Array.from({length:out.count},(_,i)=>out.floats[i*EFFECT_STRIDE+2]);
    };
    pool.setBattle('a',14,22);
    pool.spawn(FX.muzzleFlash,0,20,{now:0});
    pool.spawn(FX.falling,0,20,{now:0,dir:0,travel:40,lifetimeMs:800});
    pool.spawn(FX.impact,40,20,{now:800});
    pool.spawn(FX.explosion,40,20,{now:800});
    pool.spawn(FX.ash,40,20,{now:800});
    pool.spawn(FX.splash,41,20,{now:802});
    expect(seen(1)).toEqual([FX.battleMarker,FX.falling]);
    expect(seen(799)).toEqual([FX.battleMarker,FX.falling]);
    expect(seen(800)).toEqual([FX.battleMarker,FX.hitCue]);
    expect(seen(810)).toEqual([FX.battleMarker,FX.hitCue,FX.hitCue]);
    expect(seen(810,false)).toEqual([]);
    expect(seen(1382)).toEqual([FX.battleMarker]);
    expect(seen(808,true,true,true)).toContain(FX.ash);
    expect(seen(808,true,true,true)).not.toContain(FX.explosion);
    expect(seen(808,true,true)).toContain(FX.explosion);
  });
});
