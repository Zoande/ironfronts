import { expect, it, vi } from 'vitest';
import { designNumber } from '../../unit-art/collection/catalog';
import { createArmyPresentation } from '../../src/app/army-presentation';
import { POSE_SIZE, SUPPORT } from '../../src/shaders/actor-support';
import type { TransferSite } from '../../src/rendering/shore-transfer';

const site: TransferSite = { stage: { x: 65, z: 62 }, berth: { x: 65, z: 44 },
  height: 1.52, length: 18, heading: 0, quay: true, apron: 9 };
function project(types: string[], durationMs = 18000) {
  let now = 0;
  const armies: Record<string, unknown> = {};
  const session = { state: { armies, relations: {}, provinceOwners: {}, provinceBuildings: {} },
    playerCountryId: 1, serverNow: () => now };
  const setArmyMarkers = vi.fn(), setFieldworks = vi.fn();
  const renderer = { unitAnimationTime: 0, manifest: { world: { width: 180, wrapX: true } }, camera: { distance: 45 },
    setArmyMarkers, setFieldworks, setSelectedArmyCenter: vi.fn(), setCampaignVision: vi.fn(), setOrderRoutes: vi.fn(),
    setArtilleryTargets: vi.fn(), isWorldPointVisible: () => true, sampleHeight: () => 1, vehicleGrade: () => [0,0],
    expandRoadRoute: () => [], provinceIdAtWorld: () => 1, clearGroundPose: () => true, transferSite: () => site,
    placeNavalModel: (_: number, leg: unknown) => leg };
  const presentation = createArmyPresentation(session as never, renderer as never,
    { selectedArmyIds: new Set(), selectedProvinceId: null } as never, {} as never, vi.fn());
  return (status: string, progress: number, visible = true) => {
    now = { embarking: 0, atSea: 1, disembarking: 2, idle: 3 }[status]! * durationMs + progress * durationMs;
    renderer.unitAnimationTime = now / 1000;
    const groups = types.map(typeId => ({ typeId, count: 1, health: 1 }));
    const water = status === 'atSea' || status === 'disembarking';
    const transport = water && { level: 4, shipCount: groups.length, health: 1, cargo: groups };
    armies.ferry = { id: 'ferry', own: true, ownerCountryId: 1, ownerColor: '#789abc', status,
      ...(status === 'atSea' ? site.berth : site.stage), contact: visible ? 'visible' : 'contact',
      navalPhase: !status.endsWith('ing') ? undefined : { kind: status, durationMs, sampledAtEpochMs: now,
        remainingMs: durationMs * (1 - progress) },
      composition: visible ? { domain: water ? 'naval' : 'land', groups, unitCount: groups.length, health: 1,
        transport: transport || null } : undefined };
    presentation.syncArmyMarkers();
    const [markers,, picks, models, count, details, designs, poses] = setArmyMarkers.mock.lastCall!;
    const [,, piers, n] = setFieldworks.mock.lastCall!;
    const actors = Array.from({ length: count }, (_, i) => ({
      id: designNumber(designs[i])!.id, pose: Array.from<number>(poses.slice(i * POSE_SIZE, (i+1) * POSE_SIZE)),
      leg: Array.from<number>(models.slice(i * 16, i * 16 + 16)), alpha: details[i * 2 + 1],
    }));
    return { actors, picks, strength: markers[4], pier: Array.from<number>(piers.slice(0, n * 16)) };
  };
}

it('carries the same lead design from quay to sea to landing, without extra strategic strength', () => {
  const snapshot = project(['infantry', 'medium-tank-l5', 'militia']);
  const loaded = snapshot('embarking', 1);
  expect(loaded.actors.map(a=>a.id)).toEqual(['medium-tank-l5', 'transport-unknown']);
  const sailing = snapshot('atSea', .4);
  expect(sailing.strength).toBe(3);
  expect(sailing.pier).toHaveLength(0);
  expect(sailing.actors.map(a=>a.id)).toEqual(['transport-l4', 'medium-tank-l5']);
  const [ship, crew] = sailing.actors;
  expect(crew.pose[0]).toBe(SUPPORT.cargo);
  for(const field of [0,1,7,11,12,13,14]) expect(crew.leg[field]).toEqual(ship.leg[field]);
  const arrival = snapshot('disembarking', 0);
  expect(arrival.actors[0].id).toBe('medium-tank-l5');
  expect(arrival.actors[0].alpha).toBe(1);
  expect(arrival.actors[0].pose[0]).toBe(SUPPORT.ramp);
  expect(arrival.actors[0].pose[4]).toBeCloseTo(.35+crew.pose[2]);
  expect(snapshot('disembarking', .5).pier).toHaveLength(16);
  const landed = snapshot('idle', 0);
  expect(landed.actors).toHaveLength(3);
  for(const a of landed.actors) expect(a.pose[0]).toBe(a.id==='medium-tank-l5'?SUPPORT.chassis:SUPPORT.ground);
  expect(landed.pier).toHaveLength(0);
});

it('packs a disclosed airframe and immediately removes the ferry and ramp on loss of contact', () => {
  const snapshot=project(['heavy-bomber-l7']);
  expect(snapshot('atSea', .4).actors[1].id).toBe('packed-heavy-bomber-l7');
  const shore=snapshot('disembarking', .32);
  expect(shore.actors[0].id).toBe('packed-heavy-bomber-l7');
  expect(shore.picks.every((p:{id:string})=>p.id==='ferry')).toBe(true);
  const fog=snapshot('disembarking', .33, false);
  expect(fog.actors).toHaveLength(0);
  expect(fog.strength).toBe(0);
  expect(fog.pier).toHaveLength(0);
});

it('reconstructs the lift, hull and ramp from a landing snapshot after reconnection', () => {
  const types = ['infantry-l4', 'armored-car-l3'];
  const snapshot = project(types);
  snapshot('disembarking', .46);
  const during = snapshot('disembarking', .48);
  const rejoin = project(types)('disembarking', .48);
  expect(rejoin.actors.map(a=>a.pose)).toEqual(during.actors.map(a=>a.pose));
  expect(rejoin.pier).toEqual(during.pier);
  expect(rejoin.actors.every(a=>a.alpha===1)).toBe(true);
});

it('continues a road leg at the exact displayed point while the ship is docking',async()=>{
  const {GroundMotion}=await import('../../src/rendering/ground-clearance');
  const {passengerLeg}=await import('../../src/rendering/shore-convoy');
  const {buildArmyFormation}=await import('../../src/rendering/army-map-presentation');
  const [group]=buildArmyFormation([{typeId:'armored-car-l3',count:1,health:1}]);
  const motion=new GroundMotion();
  const approach={motion,group,width:180,key:'car',clear:()=>true};
  motion.rebase('car',{x:80,z:94,heading:-.9},21,{x:78,z:92,heading:-.2});
  const crossing={site,level:0,duration:18000,progress:0,unloading:false,now:21.23};
  const queue={x:62,z:77,heading:.4};
  const first=passengerLeg(crossing,queue,0,1,false,.3,()=>1,approach);
  expect(first.start.x).toBeCloseTo(79);
  expect(first.start.z).toBeCloseTo(93);
  expect(first.start.heading).toBeCloseTo(motion.current('car',21.23)!.heading);
  const next=passengerLeg({...crossing,now:21.46,progress:.23/18},queue,0,1,false,.3,()=>1,approach);
  expect(next.start.x).toBeCloseTo((first.start.x+first.end.x)/2);
  expect(next.start.z).toBeCloseTo((first.start.z+first.end.z)/2);
});

it('carries deck cargo on the fitted incoming vessel until the quay takes the load',async()=>{
  const {fittedDock,mooredCargo}=await import('../../src/rendering/shore-convoy');
  const crossing={site,level:3,duration:18000,progress:0,unloading:true,now:56};
  const approach={x:45,z:36,heading:.971};
  const vessel=fittedDock(crossing,approach,180,leg=>({start:{x:46,z:35},end:leg.end}));
  expect(vessel.start.x).toBe(46);
  expect(vessel.start.heading).toBeCloseTo(approach.heading);
  expect(mooredCargo(crossing,vessel)).toBe(true);
  expect(mooredCargo({...crossing,progress:.8},vessel)).toBe(false);
  const resumed=fittedDock(crossing,undefined,180,leg=>leg);
  expect(mooredCargo(crossing,resumed)).toBe(false);
});

it('runs stores only in a clear interval and yields the gangway before each passenger',async()=>{
  const {dockShift}=await import('../../src/rendering/shore-convoy');
  const {buildArmyFormation}=await import('../../src/rendering/army-map-presentation');
  const {crossingClock,passageWindow,boardingLane}=await import('../../src/rendering/shore-transfer');
  const groups=buildArmyFormation(['infantry','light-tank','medium-tank'].map(typeId=>({typeId,count:1,health:1})));
  for(const duration of [1200,12_200,24_000,1_800_000]){
    for(const unloading of [false,true]){
      const {ramp}=boardingLane(site,3);
      let carts=0;
      const windows=groups.map((g,i)=>passageWindow(i,groups.length,g.kind===0,duration,unloading,ramp));
      for(let elapsed=0;elapsed<=duration;elapsed+=137){
        const c={site,level:3,progress:elapsed/duration,unloading,duration,now:elapsed/1000};
        const cart=dockShift(c,groups);
        if(!cart)continue;
        carts++;
        if(carts%50===1)expect(cart).toEqual(dockShift(c,groups));
        if(crossingClock(c.progress,duration,unloading).open!==1)throw Error('cart on raised leaf');
        if(cart.length!==16 || cart[2]!==4 || cart[11]<0 || cart[11]>=1)throw Error('invalid cart');
        for(const {begin,duration:cycle} of windows){
          if(elapsed+460>=begin && elapsed<=begin+cycle)throw Error('cart crossed loading party');
        }
      }
      if(duration>100000)expect(carts).toBeGreaterThan(9000);
      else expect(carts).toBe(0);
    }
  }
});

it('does not swing a moored transport or drift off the end of a confined berth',async()=>{
  const {fittedDock}=await import('../../src/rendering/shore-convoy');
  const fit=vi.fn();
  const c={site:{...site,sheltered:true},level:4,duration:20_000,unloading:true,now:1};
  for(const progress of [0,.03,.24,.92,1]) {
    const {start,end}=fittedDock({...c,progress},{x:52,z:43,heading:1.2},180,fit);
    expect(start).toEqual({...site.berth,heading:Math.PI*.5});
    expect(end).toEqual(start);
  }
  expect(fit).not.toHaveBeenCalled();
});
