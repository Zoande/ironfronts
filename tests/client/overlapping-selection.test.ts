import { it, expect } from 'vitest';
import { createSelection } from '../../src/app/selection';
import { createUiStore, createInitialState } from '../../src/ui/ui-state';
import { RemoteGameSession } from '../../src/client/remote-session';
import { projectFor } from '../../apps/game-server/src/projection';
import { fixture, army } from '../../tests/helpers/simulation';
import { unitType } from '../../src/game/units/unit-catalog';

it('cycles through all overlapping formations in order and returns to the first', () => {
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
let picks = ['a', 'b', 'c'];
const renderer = {pickArmyAt:()=> picks[0],pickArmiesAt:()=>picks,clearProvinceSelection:()=>{}};
const store=createUiStore(createInitialState());
const selection=createSelection(session as any,renderer as any,store,{playUiCue:()=>Promise.resolve()} as any,()=>{},()=>{},new AbortController().signal);
const selections=[];
for(let i=0;i<6;i++){
 selection.mapClick(10,10,false);
 selections.push([...selection.selectedArmyIds]);
 // The presenter prioritizes the selected army on the next upload.
 const selected = selections.at(-1)![0];
 picks = [selected, ...picks.filter(id => id !== selected)];
}
expect(selections).toEqual([['a'], ['b'], ['c'], ['a'], ['b'], ['c']]);
});
