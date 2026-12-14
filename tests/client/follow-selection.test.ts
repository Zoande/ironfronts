import { it, expect } from 'vitest';
import { createSelection } from '../../src/app/selection';
import { createUiStore, createInitialState } from '../../src/ui/ui-state';
import { RemoteGameSession } from '../../src/client/remote-session';
import { projectFor } from '../../apps/game-server/src/projection';
import { fixture, army } from '../../tests/helpers/simulation';
import { unitType } from '../../src/game/units/unit-catalog';

import { ScenePlayback } from '../../src/graphics/scene-preferences';
import { StrategyCamera } from '../../src/rendering/camera';

it('keeps follow local to the selected, disclosed single stack and releases for orders or contact loss',()=>{
  const context = fixture();
  const { state, world, graph } = context;
  state.armies.a = army('a',1);
  state.armies.b = army('b',2);
  state.armies.c = army('c',3);
  const session = {
   state: projectFor(state,world,graph,1), playerCountryId:1, fresh:true,
   get ownCountry(){return this.state.ownCountry;},
   army(id:string){return this.state.armies[id]??null;},
   ownsArmy(id:string){return this.army(id)?.own??false;},
   ownsProvince(id:number){return state.provinceOwners[id]===1;},
   describeProvince:RemoteGameSession.prototype.describeProvince,
   pendingForProvince:()=>false,pendingForArmy:()=>false,unit:unitType,speedFor:()=>1,serverNow:()=>0,
  };
  const picks = ['a', 'b', 'c'];
  const renderer = {camera:new StrategyCamera(),scene:new ScenePlayback(),pickArmyAt:()=> picks[0],pickArmiesAt:()=>picks,clearProvinceSelection:()=>{}};
  const store=createUiStore(createInitialState());
  const selection=createSelection(session as any,renderer as any,store,{playUiCue:()=>Promise.resolve()} as any,()=>{},()=>{},new AbortController().signal);
  const view=renderer.camera.follow;
  const key={code:'KeyF',target:null} as KeyboardEvent;
  selection.onKey(key);
  expect(view.id).toBeUndefined();
  selection.mapClick(10,10,false);
  renderer.scene.configure({motion:'reduced',effects:'full'},false,0);
  selection.onKey(key);
  view.observe({x:40,z:30,y:4,distance:54});
  view.update(renderer.camera,0,false,0);
  expect([renderer.camera.target[0],view.height,renderer.camera.target[2]]).toEqual([40,4,30]);
  expect(view.id).toBe('a');
  expect(store.get().selectedArmy?.following).toBe(true);
  selection.onKey({...key,repeat:true} as KeyboardEvent);
  expect(view.id).toBe('a');
  selection.onKey(key);
  expect(view.id).toBeUndefined();
  expect(store.get().selectedArmy?.following).toBe(false);
  selection.onKey(key);
  selection.handleArmyCommand('move');
  expect(view.id).toBeUndefined();
  expect(store.get().selectedArmy?.following).toBe(false);
  selection.handleArmyCommand('deselect');
  selection.mapClick(10,10,false);
  selection.onKey({...key,ctrlKey:true} as KeyboardEvent);
  expect(view.id).toBeUndefined();
  selection.onKey(key);
  expect(view.id).toBe('a');
  selection.mapClick(10,10,false);
  expect(view.id).toBeUndefined();
  expect(selection.selectedArmyIds.has('b')).toBe(true);
  selection.onKey(key);
  expect(view.id).toBe('b');
  Object.assign(session.state.armies.b,{contact:'contact',composition:null});
  selection.refreshArmy();
  expect(view.id).toBeUndefined();
  selection.onKey(key);
  expect(view.id).toBeUndefined();
  expect(store.get().selectedArmy?.following).toBe(false);
  selection.dispose();
});
