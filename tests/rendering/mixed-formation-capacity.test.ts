import { expect, it, vi } from 'vitest';
import { createArmyPresentation } from '../../src/app/army-presentation';
import { buildArmyFormation } from '../../src/rendering/army-map-presentation';
import { mergeCoLocatedFormations } from '../../src/game/units/formation-merging';
import { parseGameState } from '../../src/game/state-schema';
import { projectFor } from '../../apps/game-server/src/projection';
import { army, fixture } from '../../tests/helpers/simulation';

it.each(['idle', 'moving'] as const)('renders every model kind in a legal nine-family formation while %s', (status) => {
 const ctx=fixture();
 const types=['infantry','armored-car','armored-car-l4','medium-tank','heavy-tank','militia','light-tank','artillery','anti-air'];
 ctx.state.armies=Object.fromEntries(types.map((type,i)=>[String(i),army(String(i),1,100,100,0,type,1)]));
 mergeCoLocatedFormations(ctx);
 expect(Object.keys(ctx.state.armies)).toHaveLength(1);
 expect(()=>parseGameState(ctx.state)).not.toThrow();
 const merged=Object.values(ctx.state.armies)[0];
 merged.status=status;
 const state=projectFor(ctx.state,ctx.world,ctx.graph,1);
 const projected=Object.values(state.armies)[0];
 const formation=buildArmyFormation(projected.composition!.groups);
 const setArmyMarkers=vi.fn();
 const renderer={clearGroundPose:()=>true,vehicleGrade:()=>[0,0],sampleHeight:()=>0,manifest:{world:{width:2000,wrapX:false}},camera:{distance:1000},
  setArmyMarkers,expandRoadRoute:()=>[],setOrderRoutes:vi.fn(),setSelectedArmyCenter:vi.fn(),setCampaignVision:vi.fn(),setArtilleryTargets:vi.fn(),
  provinceIdAtWorld:()=>10,provinceCenter:()=>[100,100],unitAnimationTime:0,isWorldPointVisible:()=>true,setFieldworks:vi.fn()};
 const presenter=createArmyPresentation({state,serverNow:()=>0} as any,renderer as any,
  {selectedArmyIds:new Set(),selectedProvinceId:null,targetingMode:null} as any,{} as any,vi.fn());
 expect(formation.length).toBeGreaterThan(8);
 expect(() => presenter.syncArmyMarkers()).not.toThrow();
 const [, , picks, modelRecords, modelCount] = setArmyMarkers.mock.lastCall!;
 expect(picks).toHaveLength(1);
 expect(modelCount).toBe(formation.length);
 expect([...modelRecords.subarray(0, modelCount * 16)].every(Number.isFinite)).toBe(true);
});
