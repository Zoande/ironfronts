import { CAMPAIGN_MODELS, isAircraftKind } from '../../src/rendering/army-map-presentation';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAND_FIRE_PHASE, LAND_FIRE_PERIODS, landMuzzlePosition, nextLandShot } from '../../src/rendering/land-animation';
import { CombatEffectPool, EFFECT_KIND, EFFECT_STRIDE } from '../../src/rendering/combat-effects';

function asset(family:string,lod:number) {
  const data=readFileSync(`public/models/land/${family}-lod${lod}.glb`);
  expect(data.readUInt32LE(0)).toBe(0x46546c67);
  expect(data.readUInt32LE(4)).toBe(2);
  return JSON.parse(data.subarray(20,20+data.readUInt32LE(12)).toString('utf8'));
}

describe('campaign assets shared by all graphics presets',()=>{
  for(const family of CAMPAIGN_MODELS){
    it(`${family} has three compatible body meshes and one animation palette`,()=>{
      let previous=Infinity;
      let palette:string[]=[];
      for(let lod=0;lod<3;lod++){
        const glb=asset(family,lod);
        expect(glb.meshes).toHaveLength(1);
        expect(glb.meshes[0].primitives).toHaveLength(1);
        const body=glb.meshes[0].primitives[0];
        const triangles=glb.accessors[body.indices].count/3;
        expect(triangles).toBeLessThan(previous);
        expect(triangles).toBeGreaterThan(100);
        previous=triangles;
        const names:string[]=glb.skins[0].joints.map((i:number)=>glb.nodes[i].name);
        const mounts=family==='battleship'?4:family==='cruiser'?3:family==='destroyer'?2:0;
        for(let mount=0;mount<mounts;mount++){
          const suffix=mount===0?'':String(mount);
          expect(names).toEqual(expect.arrayContaining(['Turret','Gun','Muzzle'].map(bone=>bone+suffix)));
        }
        if(!lod){
          palette=names;
          const actions=glb.animations.map((a:{name:string})=>a.name);
          if(isAircraftKind(CAMPAIGN_MODELS.indexOf(family))){
            expect(actions).toEqual(expect.arrayContaining(['Cruise','BankLeft','BankRight']));
            if(family==='naval-bomber')expect(names).toEqual(expect.arrayContaining(['Airframe','Propeller.4']));
            else expect(names).toContain('Undercarriage');
          } else {
            expect(actions).toEqual(expect.arrayContaining(family==='airbase'?['Idle']:['Walk','Idle']));
          }
          if(family==='infantry'||family==='militia'){
            expect(actions).toEqual(expect.arrayContaining(['Deploy','Fire','Reload','Death','Retreat']));
            expect(names).toContain('Muzzle');
          }
        }else{
          expect(glb.animations??[]).toHaveLength(0);
          expect(names.every(n=>palette.includes(n))).toBe(true);
        }
        expect(names.length).toBeLessThan(256);
        for(const attribute of ['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0'])expect(body.attributes[attribute]).toBeDefined();
        expect(glb.images??[]).toHaveLength(0);
      }
    });
  }
});

describe('weapon choreography',()=>{
  it('separates armored-car burst rounds and keeps rifle shots single',()=>{
    for(const kind of [0,1]){
      const pool=new CombatEffectPool(128);
      pool.spawnWeaponShot(kind,0,0,40,0,{now:1000,height:2});
      for(const delay of [0,80,160]){
        const packed=pool.collect(1000+delay,{x:0,z:0},1000);
        const kinds=Array.from({length:packed.count},(_,i)=>packed.floats[i*EFFECT_STRIDE+2]);
        expect(kinds.includes(EFFECT_KIND.muzzleFlash)).toBe(kind===1||delay===0);
        expect(kinds.includes(EFFECT_KIND.projectile)).toBe(false);
      }
    }
  });
  it('shares the exact GPU fire phase and skips rifle reload cycles',()=>{
    for(let kind=0;kind<4;kind++)for(const now of [0,1.2,12.7,104]){
      const shot=nextLandShot(now,.23,kind);
      expect(shot.at).toBeGreaterThanOrEqual(now-1e-9);
      expect(shot.at/LAND_FIRE_PERIODS[kind]+.23-shot.cycle).toBeCloseTo(LAND_FIRE_PHASE);
      if(kind===0)expect(shot.cycle%4).not.toBe(3);
    }
  });
  it('rotates a muzzle around the turret pivot independently of its hull',()=>{
    const point=landMuzzlePosition(10,20,Math.PI/2,[0,2,3],2,[0,1,1],0);
    expect(point.x).toBeCloseTo(14);
    expect(point.z).toBeCloseTo(18);
    expect(point.height).toBe(4);
  });
  it('keeps the projectile endpoint and impact time aligned for different ranges',()=>{
    const pool=new CombatEffectPool(128);
    const flight=pool.spawnWeaponShot(2,10,20,40,60,{now:1000,height:3});
    const initial=pool.collect(1000,{x:10,z:20},10000);
    const projectile=Array.from({length:initial.count},(_,i)=>i*EFFECT_STRIDE).find(o=>initial.floats[o+2]===EFFECT_KIND.projectile)!;
    expect(initial.floats[projectile+8]).toBe(3);
    expect(initial.floats[projectile+9]).toBe(50);
    const before=pool.collect(1000+flight-1,{x:10,z:20},10000);
    expect(Array.from({length:before.count},(_,i)=>before.floats[i*EFFECT_STRIDE+2])).not.toContain(EFFECT_KIND.impact);
    const landed=pool.collect(1000+flight,{x:10,z:20},10000);
    const impact=Array.from({length:landed.count},(_,i)=>i*EFFECT_STRIDE).find(o=>landed.floats[o+2]===EFFECT_KIND.impact)!;
    expect(landed.floats[impact]).toBe(40);expect(landed.floats[impact+1]).toBe(60);
    expect(Array.from({length:landed.count},(_,i)=>landed.floats[i*EFFECT_STRIDE+2])).not.toContain(EFFECT_KIND.projectile);
  });
});
