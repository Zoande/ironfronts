import { silhouettes } from '../../src/rendering/counter-ink';
import { describe, expect, it } from 'vitest';
import { BASE_UNIT_IDS } from '../../src/game/units/unit-catalog';
import counterIcons from '../../material/metadata/army-counter-icons.json';
import { drawOrderRoute, orderRoutePoints } from '../../src/rendering/order-route';
import { battleLineSlot, stoppedColumnOffset } from '../../src/rendering/land-contact-formation';
import {
  buildArmyCompositionRows, buildArmyFormation, visualKindForUnit, canPresentArtilleryFire, CAMPAIGN_MODELS, isAircraftKind,
} from '../../src/rendering/army-map-presentation';

describe('army map presentation LOD data', () => {
  it('uses the four-engine flying boat for every naval bomber tier',()=>{
    for(const typeId of ['naval-bomber','naval-bomber-l3']){
      const [group]=buildArmyFormation([{typeId,count:1,health:1}]);
      expect(CAMPAIGN_MODELS[group.kind]).toBe('naval-bomber');
      expect(isAircraftKind(group.kind)).toBe(true);
    }
  });

  it('halts the leading model at contact while the column still closes up behind it', () => {
    const contact = { x: 5, z: 0 };
    const position = (x: number, offset: number, index: number) =>
      (x + stoppedColumnOffset({ x, z: 0 }, contact, 1, 0, offset, index, 0, 1000)) % 1000;
    expect(position(992, 13.5, 0)).toBe(3);
    expect(position(999, 13.5, 0)).toBe(3);
    expect(position(992, -4.5, 2)).toBe(985);
    expect(position(999, -4.5, 2)).toBe(985);
    expect(position(970, -13.5, 3)).toBe(956.5);
    expect(position(975, -13.5, 3)).toBe(961.5);
    expect(battleLineSlot(0, 2)[1]).toBeLessThan(-8);
    expect(battleLineSlot(4, 2)[1]).toBeLessThan(battleLineSlot(0, 2)[1]);
  });
  it('draws the planned crossing across the seam', () => {
    const start = { x: 990, z: 10 };
    const end = { x: 25, z: 10 };
    const route = orderRoutePoints(start, [start, end], 1_000);
    const records: number[][] = [];
    drawOrderRoute(route, 1_000, false, (...record) => records.push(record));
    expect(records[0].slice(0, 4)).toEqual([990, 10, 1025, 10]);
    expect(records.slice(1).map(record => record.slice(2, 5))).toEqual([[25, 10, 1], [25, 10, 1]]);
  });
  it('keeps bends and points the final arrow along the last remaining leg', () => {
    const from = { x: 0, z: 15 };
    const route = orderRoutePoints(from, [{ x: 0, z: 0 }, { x: 0, z: 100 }, { x: 50, z: 100 }], 1_000);
    const records: number[][] = [];
    drawOrderRoute(route, 1_000, false, (...record) => records.push(record));
    expect(records.filter(record => record[4] === 0).map(record => record.slice(0, 4)))
      .toEqual([[0, 15, 0, 100], [0, 100, 50, 100]]);
    expect(records.filter(record => record[4] === 1).map(record => record.slice(2, 4)))
      .toEqual([[50, 100], [50, 100]]);
    expect(orderRoutePoints(from, undefined, 1_000)).toEqual([]);
  });
  it('anchors animation to the remaining distance through bends, seam and shortening paths', () => {
    function draw(x: number) {
      const records: number[][] = [];
      drawOrderRoute([{x,z:10},{x:30,z:10},{x:30,z:350}],1000,true,(...r) => records.push(r));
      return records;
    }
    const a=draw(990), b=draw(998);
    expect(a[0][5]).toBe(380);
    expect(b[0][5]).toBe(372);
    expect(a.slice(1)).toEqual(b.slice(1));
    expect(a.filter(r=>r[4]===1)).toHaveLength(2);
    for(let i=0;i<a.length-2;i++){
      const [x,z,u,v,,remaining]=a[i];
      expect(remaining-Math.hypot(u-x,v-z)).toBeCloseTo(a[i+1][5]);
    }
  });
  it('stops presenting bombardment when its source moves or its target leaves range/domain', () => {
    const source={x:990,z:0,status:'idle',artillery:{range:140}};
    const target={x:10,z:0,status:'idle',composition:{domain:'land'}};
    expect(canPresentArtilleryFire(source,target,1000)).toBe(true);
    expect(canPresentArtilleryFire(source,{...target,x:200},1000)).toBe(false);
    expect(canPresentArtilleryFire({...source,status:'moving'},target,1000)).toBe(false);
    expect(canPresentArtilleryFire(source,{...target,status:'atSea'},1000)).toBe(true);
    expect(canPresentArtilleryFire(source,{...target,composition:{domain:'naval'}},1000)).toBe(true);
  });
  it('assigns distinct family silhouettes at every level', () => {
    const families = [...BASE_UNIT_IDS, 'transport'];
    expect(visualKindForUnit('heavy-tank-l8')).not.toBe(visualKindForUnit('medium-tank'));
    const kinds = families.map(visualKindForUnit);
    expect(new Set(families.map(id => silhouettes[id])).size).toBe(families.length);
    for (const id of counterIcons.units) expect(silhouettes[id]).toMatch(/^M/);
    expect(new Set(kinds).size).toBe(families.length);
    for (const id of families) {
      expect(counterIcons.units[visualKindForUnit(id)]).toBe(id);
      expect(visualKindForUnit(`${id}-l8`)).toBe(visualKindForUnit(id));
    }
  });

  it('preserves model types, counts and health in mixed formations', () => {
    const formation = buildArmyFormation([
      { typeId: 'infantry', count: 3, health: 1 },
      { typeId: 'militia', count: 1, health: 0.5 },
      { typeId: 'light-tank', count: 2, health: 0.75 },
      { typeId: 'medium-tank', count: 1, health: 0.5 },
      { typeId: 'armored-car', count: 5, health: 0.8 },
    ]);
    expect(formation.map(row=>row.design.id)).toEqual(['infantry','armored-car','medium-tank','militia','light-tank']);
    expect(formation.map(({kind,count,health})=>({kind,count,health}))).toEqual([
      { kind: 0, count: 3, health: 1 },
      { kind: 1, count: 5, health: .8 },
      { kind: 2, count: 1, health: .5 },
      { kind: 7, count: 1, health: .5 },
      { kind: 8, count: 2, health: .75 },
    ]);
  });

  it('preserves adjacent designs before adding repeats and never copies a singleton',()=>{
    const mixed=buildArmyFormation([
      {typeId:'infantry-l7',count:160,health:.8},
      {typeId:'infantry',count:1,health:.4},
      {typeId:'medium-tank-l5',count:1,health:1},
      {typeId:'infantry-l2',count:2,health:.95},
    ]);
    expect(mixed.map(m=>m.design.id).sort()).toEqual(['infantry','infantry-l2','infantry-l7','medium-tank-l5']);
    expect(mixed.find(m=>m.design.id==='infantry')?.health).toBe(.4);
    const pair=buildArmyFormation([{typeId:'heavy-tank',count:1,health:.95},{typeId:'militia',count:2,health:.67}]);
    expect(pair.map(m=>m.design.id)).toEqual(['heavy-tank','militia','militia']);
  });

  it('retains the packed aircraft identity and distinguishes a convoy from hidden technology',()=>{
    const mixed=buildArmyFormation([
      {typeId:'light-fighter-l8',count:1,health:1,truck:true},
      {typeId:'medium-bomber-l3',count:1,health:1,truck:true},
    ]);
    expect(mixed.map(m=>m.kind)).toEqual([17,17]);
    expect(mixed.map(m=>m.design.id)).toEqual(['packed-light-fighter-l8','packed-medium-bomber-l3']);
    const convoy=buildArmyFormation([{typeId:'transport-l5',count:1,health:1}]);
    expect(convoy[0]).toMatchObject({kind:5,design:{family:'transport',level:5}});
    expect(buildArmyFormation([{typeId:'transport-unknown',count:1,health:1}])[0].design.level).toBe(0);
    expect(buildArmyFormation([{typeId:'unidentified',count:2,health:1}])).toEqual([]);
  });

  it('represents every distinct family and respects tiny armies', () => {
    expect(buildArmyFormation([
      { typeId: 'infantry', count: 1, health: 1 },
      { typeId: 'artillery', count: 1, health: 1 },
    ])).toHaveLength(2);
    const mixed = buildArmyFormation([
      { typeId: 'infantry', count: 7, health: 1 },
      { typeId: 'armored-car', count: 2, health: 1 },
      { typeId: 'medium-tank', count: 1, health: 1 },
      { typeId: 'light-tank-l3', count: 3, health: 0.7 },
      { typeId: 'militia', count: 2, health: 1 },
      { typeId: 'artillery', count: 1, health: 1 },
    ]);
    expect(mixed).toHaveLength(6);
    expect(new Set(mixed.map((slot) => slot.kind))).toEqual(new Set([0, 1, 2, 3, 7, 8]));
  });

  it('uses distinct models for the full land and naval rosters', () => {
    const groups = (ids:string[]) => ids.map(typeId=>({typeId,count:1,health:1}));
    expect(new Set(buildArmyFormation(groups(['infantry','militia','armored-car','light-tank','medium-tank','heavy-tank','artillery'])).map(model=>model.kind)).size).toBe(7);
    expect(buildArmyFormation(groups(['battleship','destroyer','submarine'])).map(model=>model.kind)).toEqual(expect.arrayContaining([9,10,11]));
  });

  it('distinguishes road cargo from a flying unit without disclosing the level', () => {
    const rows = buildArmyCompositionRows([
      { typeId: 'heavy-bomber-l7', truck: true, count: 4, health: 1 },
      { typeId: 'light-fighter', truck: true, count: 3, health: 1 },
      { typeId: 'light-fighter-l3', count: 2, health: 1 },
    ]);
    expect(rows.map(r => [counterIcons.units[r.kind], r.count])).toEqual([['airplane-truck',7],['light-fighter',2]]);
  });
  it('combines levels in each family and sorts the counter rows by troop count', () => {
    expect(buildArmyCompositionRows([
      { typeId: 'battleship', count: 3, health: 1 },
      { typeId: 'battleship-l2', count: 2, health: 0.5 },
      { typeId: 'destroyer', count: 4, health: 0.75 },
      { typeId: 'submarine', count: 6, health: 0.5 },
    ])).toEqual([
      { kind: visualKindForUnit('submarine'), count: 6, health: 0.5 },
      { kind: visualKindForUnit('battleship'), count: 5, health: 0.8 },
      { kind: visualKindForUnit('destroyer'), count: 4, health: 0.75 },
    ]);
  });
});
