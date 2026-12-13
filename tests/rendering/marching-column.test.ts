import { expect, it } from 'vitest';
import { buildArmyFormation } from '../../src/rendering/army-map-presentation';
import { MarchingColumn, representativeKeys } from '../../src/rendering/marching-column';

it('keeps walkers in staggered pairs on opposite shoulders with small gaps',()=>{
  const groups=buildArmyFormation([{typeId:'infantry-l4',count:8,health:1}]);
  const keys=representativeKeys('column',groups);
  const slots=new MarchingColumn().layout(groups,keys,()=>undefined,{x:2,z:53},100,0,false,0);
  expect(slots[0].right).toBeLessThan(0);
  expect(slots[1].right).toBeGreaterThan(0);
  expect(slots[0].along-slots[1].along).toBeLessThan(3);
  expect(slots[1].along-slots[2].along).toBeGreaterThan(4);
  expect(slots[2].stop).toBeGreaterThan(slots[1].stop);
});

it('inherits the visible file order through a turn across the world seam and a refit',()=>{
  const road=new MarchingColumn();
  const formation=(level:number)=>buildArmyFormation(['armored-car-l'+level,'infantry-l3','anti-air-l5']
    .map(typeId=>({typeId,count:1,health:1})));
  const groups=formation(3), keys=representativeKeys('a',groups);
  const initial=road.layout(groups,keys,()=>undefined,{x:0,z:30},100,Math.PI/2,false,0);
  const get=(k:string)=>({x:(100+initial[keys.findIndex(v=>v.key===k)].along)%100,z:30,heading:Math.PI/2});
  const reverse=road.layout(groups,keys,get,{x:0,z:30},100,-Math.PI/2,true,.25);
  for(let i=0;i<groups.length;i++){
    expect(reverse[i].rank).toBe(groups.length-1-initial[i].rank);
  }
  const upgraded=formation(4), next=representativeKeys('a',upgraded);
  const after=road.layout(upgraded,next,()=>undefined,{x:99,z:30},100,-Math.PI/2,true,.5);
  for(const [i,key] of next.entries())expect(after[i].rank).toBe(reverse[keys.findIndex(v=>v.key===key.key)].rank);
});
