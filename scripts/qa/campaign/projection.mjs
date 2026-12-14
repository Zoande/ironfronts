/** Exercise the real filtered-army presenter in a deterministic campaign view.
 * Inputs below have the same disclosure boundary as a remote snapshot. */
import { createArmyPresentation } from '/src/app/army-presentation.ts';
import { isAirframe } from '/unit-art/collection/catalog.ts';

export function crossingSnapshot(status, progress, duration, level, types, now, anchor, site) {
  const groups = types.map(typeId => ({ typeId, count: 1, health: 1,
    ...(status === 'embarking' && isAirframe(typeId.replace(/-l[2-8]$/, '')) ? { truck: true } : {}) }));
  const transport = status === 'embarking' ? null : { kind: 'transport', level, shipCount: groups.length, health: 1,
    cargo: groups.map(group => ({ typeId: group.typeId, shipCount: 1, health: group.health })) };
  const underway = status === 'atSea';
  const position = underway ? site.berth : { x: anchor[0], z: anchor[1] };
  const navalPhase = underway ? undefined : { kind: status, durationMs: duration, remainingMs: duration * (1 - progress),
    sampledAtEpochMs: now };
  return { id: 'column', ownerCountryId: 1, ownerColor: '#397c99', own: true, contact: 'visible',
    ...position, status, navalPhase, moveOrder: null, moveRoute: [], battleFronts: [],
    composition: { domain: transport ? 'naval' : 'land', unitCount: groups.length, health: 1, transport, groups } };
}

export function sampleCrossing(renderer, scene, anchor, site) {
  const { status = 'embarking', progress = .5, duration = 18000, level = 4,
    types = ['armored-car-l3'], selected = false } = scene.operation;
  const now = 1748782800000 + progress * duration;
  const army = crossingSnapshot(status, progress, duration, level, types, now, anchor, site);
  const session = { state: { armies: { column: army }, relations: {}, provinceOwners: {}, visionCountryIds: null,
    provinceBuildings: {}, diplomacy: { treaties: [] } }, serverNow: () => now, playerCountryId: 1 };
  const presentation = createArmyPresentation(session, renderer, {
    selectedArmyIds: new Set(selected ? ['column'] : []), selectedProvinceId: null }, {}, () => {});
  presentation.syncArmyMarkers();
  return presentation;
}

export function projectFlight(army, lot, t, flight, now) {
  const { air } = army;
  const returning = flight === 'arrival', holding = flight === 'patrol';
  const point = x => ({ x:lot.rect.x+x*lot.rect.c, z:lot.rect.z+x*lot.rect.s });
  const airborne = holding || (returning ? t<0 : t>=0);
  army.status = airborne && !holding ? 'moving' : 'idle';
  army.composition.airMode = airborne ? 'airborne' : 'grounded';
  army.composition.domain = airborne ? 'air' : 'land';
  Object.assign(army, point(airborne && !holding ? 7*t : 0));
  air.mission = airborne ? returning ? 'return' : 'patrol' : undefined;
  army.moveOrder = airborne && !holding ? point(returning ? 0 : 140) : null;
  const remainingMs = ((returning ? 0 : 20) - t) * 1000;
  army.motion = army.moveOrder ? { targetX:army.moveOrder.x,targetZ:army.moveOrder.z,
    durationMs: remainingMs, sampledAtEpochMs:now } : undefined;
  army.arrival = army.moveOrder ? { remainingMs, sampledAtEpochMs:now } : undefined;
}

/** A deterministic sortie. Sample several actual marker syncs before the
 * requested frame so transitions are exercised as they would be over a wire. */
export function sampleFlight(renderer, scene, lot) {
  const { flight, step = 0, selected = false, types = ['light-fighter-l7'] } = scene.operation;
  const groups = types.map(typeId => ({ typeId, count: 1, health: 1 }));
  const air = { homeProvinceId: lot.provinceId, home: { x:lot.rect.x,z:lot.rect.z }, radius: 185 };
  const army = { id: 'flotilla', ownerCountryId: 1, ownerColor: '#4382ac', own: true, contact: 'visible',
    status:'idle', air, moveOrder: null, moveRoute: [], battleFronts: [],
    composition: { domain: 'land', unitCount: groups.length, health: 1, groups } };
  const origin = renderer.elapsed;
  let now;
  const session = { state: { armies: { flotilla: army }, relations: {}, provinceOwners: {}, visionCountryIds: null,
    provinceBuildings: {}, diplomacy: { treaties: [] } }, serverNow: () => now, playerCountryId: 1 };
  const presentation = createArmyPresentation(session, renderer, {
    selectedArmyIds: new Set(selected ? ['flotilla'] : []), selectedProvinceId: null }, {}, () => {});
  const start = flight === 'arrival' ? -6 : -.4;
  for (let k=0;k<=Math.ceil((step-start)*5-1e-6);k++) {
    const t = Math.min(step, start + k / 5);
    renderer.elapsed = origin - step + t;
    now = 1748782800000 + 1000*t;
    projectFlight(army,lot,t,flight,now);
    presentation.syncArmyMarkers();
  }
  renderer.elapsed = origin;
  return presentation;
}

/** Feed a projected exchange through the same event drain, timing and
 * camera filters as the client. Never import or mutate simulation state. */
export function sampleExchange(r, scene, center) {
  const { exchange, step = 0, plane = 'heavy-bomber-l7', angle = 1.57, enemy = 'medium-tank-l5' } = scene.operation;
  const [x,z] = center;
  const stack = (id, typeId, own, domain) => ({ id, ownerCountryId: own ? 1 : 2, ownerColor: own?'#3e82ac':'#c26738',
    own, x,z,contact:'visible',status:'idle',moveOrder:null,moveRoute:[],battleFronts:[],
    composition:{domain,unitCount:1,health:1,groups:[{typeId,count:1,health:1}]} });
  const a=stack('wing',plane,true,'air');
  a.composition.airMode='airborne'; a.status='moving';
  const sea=exchange==='sea', gun=exchange==='flak';
  const b=stack('formation',gun?'anti-air-l5':sea?'destroyer-l5':enemy,false,sea?'naval':'land');
  if (gun) b.x=x-14;
  const armies={wing:a,formation:b};
  const session={state:{armies,relations:{'1:2':'war'},provinceOwners:{},visionCountryIds:null,
    provinceBuildings:{},diplomacy:{treaties:[]}},pendingShortages:[],pendingCaptures:[],pendingBuildings:[],
    pendingCompletions:[],pendingCombat:[],serverNow:()=>Date.now(),playerCountryId:1};
  const presentation=createArmyPresentation(session,r,{
    selectedArmyIds:new Set(),selectedProvinceId:null },{playCombatAlert:()=>{}},()=>{});
  const time=r.elapsed,now=Date.now;
  const dt=.05;
  const point=d=>({x:x+d*Math.sin(angle),z:z-d*Math.cos(angle)});
  try {
    for(let k=-24;k<=Math.ceil(step/dt-1e-6);k++) {
      const t=Math.min(step,k*dt);
      r.elapsed=time-step+t;
      Date.now=()=>1748782800000+1000*t;
      if(k%4===0){
        Object.assign(a,point(-12+t*9));
        a.moveOrder=point(t>0?136:0);
        const durationMs=(t>0?148-t*9:12-t*9)*1000/9;
        a.air={mission:t>0?'return':'attack',radius:190};
        a.motion={targetX:a.moveOrder.x,targetZ:a.moveOrder.z,durationMs,sampledAtEpochMs:Date.now()};
        a.arrival={remainingMs:durationMs,sampledAtEpochMs:Date.now()};
        presentation.syncArmyMarkers();
      }
      if(k===0){
        session.pendingCombat.push(exchange==='loss'
          ? {kind:'destroyed',armyId:a.id,x:a.x,z:a.z,attacker:2,defender:1}
          : {kind:'bombardment',weapon:gun?'antiAir':'air',attacker:gun?2:1,defender:gun?1:2,
            armyId:gun?b.id:a.id,targetArmyId:gun?a.id:b.id,x:gun?a.x:x,z:gun?a.z:z});
        presentation.drainSessionEvents();
        if(exchange==='loss') { delete armies.wing; presentation.syncArmyMarkers(); }
      }
      presentation.renderFrame();
    }
  } finally { r.elapsed=time; Date.now=now; }
}
