/** Camera and disclosure fixtures for the motion check. There are no
 * pre-rendered backgrounds or keyframed models. The same presenter stays
 * alive from the opening view to the last frame of each take. */
import { createArmyPresentation } from '/src/app/army-presentation.ts';
import { shorePoint } from '/src/rendering/shore-transfer.ts';
import { march, road } from './column.mjs';
import { crossingSnapshot, projectFlight } from './projection.mjs';

const mix = (a,b,t) => a+(b-a)*t;
const ease = t => Math.max(0, Math.min(1,t))**2 * (3 - 2*Math.max(0, Math.min(1,t)));
const freight = ['heavy-tank-l5'];
const highway = ['armored-car-l3','medium-tank-l4','infantry-l6'];
const flight = ['light-fighter-l8','light-fighter-l6'];

export const takes = {
  bridge: { duration:7.5, point:'bridge', hour:10, types:highway, follow:true, column:true, offset:-5.72,
    view: t => {
      const k=ease((t+.26)/6.1);
      return [1420*Math.pow(29/1420,k),mix(1.34,.51,k),mix(-1.35,-1.92,k)-.045*t];
    } },
  square: { duration:4, point:'urban', hour:9, types:highway, follow:true, column:true, offset:-2.3,
    view: t => [39-2*t, .73-.04*t, 1.94-.092*t] },
  embark: { duration:7.5, lot:[409,'shipyard',5], hour:14.8, port:'embarking', follow:true, offset:.54, types:freight,
    view: t => [45-15*ease(t/5),.805-.398*ease(t/6),1.27-.216*t] },
  crossing: { duration:3.5, point:[4620,2300], hour:16.5, types:freight, sailing:true, follow:true,
    view:t=>[37-.96*t,.386-.035*t,1.81+.178*t] },
  unload: { duration:6, point:'harbour', hour:16.25, port:'disembarking', follow:true, offset:.24, types:freight,
    view: t => [36-.4*t,.49+.046*t,-.55+.133*t] },
  takeoff: { duration:7.5, lot:[198,'airbase',3], hour:15.88, types:flight, flight:'departure', follow:true, offset:-.32,
    view:t=>[42-14*ease(t/7),.68-.28*ease(t/6),.46-.18*t] },
  exchange: { duration:3.5, point:[7423.1819,754.3285], hour:17.2, types:['heavy-bomber-l7'], exchange:true, offset:-.7,
    view: t=>[47-2*t,.52+.03*t,.04+.036*t] },
  retreat: { duration:4, point:'dirtRoad', hour:16.9, types:highway, follow:true, column:true, offset:-1.6, turnAt:0,
    view: t=>[34,.55-.04*t,1.13-.19*t] },
  landing: { duration:5, lot:[198,'airbase',3], hour:17.25, types:flight, flight:'arrival', follow:true, offset:-2.45,
    view:t=>[34-t,.46+.015*t,.15+.17*t] },
  sunset: { duration:3.5, point:[4620,2300], hour:17.42, types:['cruiser-l4'], sailing:true, follow:true,
    view:t=>[41+4*t,.26-.011*t,2.035] },
};

function stack(id,types,domain='land',own=true) {
  const groups=types.map(typeId=>({typeId,count:1,health:1}));
  return { id, ownerCountryId:own?1:2,ownerColor:own?'#397c99':'#c26738',own,contact:'visible',
    status:'idle',moveOrder:null,moveRoute:[],battleFronts:[],composition:{domain,unitCount:groups.length,health:1,groups} };
}

function moving(army,position,destination,seconds,now) {
  Object.assign(army,position,{moveOrder:destination,arrival:{remainingMs:1000*seconds,sampledAtEpochMs:now},
    motion:{targetX:destination.x,targetZ:destination.z,durationMs:1000*seconds,sampledAtEpochMs:now}});
}

function project(session, take, stage, clock, now) {
  const { armies }=session.state;
  const { point,lot,route,site }=stage;
  const a=armies.column, t=clock+(take.offset??0);
  if(take.column) {
    march(a,route,t,5.8,1,take.turnAt);
  } else if(take.port) {
    const length=take.duration+.17;
    const progress=Math.max(0,Math.min(1,t/length));
    const status=progress===1 && take.port==='embarking'?'atSea':take.port;
    armies.column=crossingSnapshot(status,progress,1000*length,4,take.types,now,point,site);
  } else if(take.sailing) {
    // A bend reconstructed from updates to the disclosed next leg.
    const radius=take===takes.sunset?27:33;
    const pose = t => {
      const yaw=4.07+(t-take.duration/2)*6.8/radius;
      return {x:point[0]-radius*Math.cos(yaw),z:point[1]-radius*Math.sin(yaw)};
    };
    if(take===takes.crossing) Object.assign(a,crossingSnapshot('atSea',0,0,4,take.types,now,point,{berth:pose(t)}));
    else { a.status='moving'; a.composition.domain='naval'; }
    moving(a,pose(t),pose(t+.75),.75,now);
  } else if(take.flight) {
    a.air??={homeProvinceId:lot.provinceId,home:{x:lot.rect.x,z:lot.rect.z},radius:185};
    projectFlight(a,lot,t,take.flight,now);
  } else if(take.exchange) {
    const [x,z]=point;
    armies.formation??={...stack('formation',['medium-tank-l5'],'land',false),x,z};
    a.air={mission:t>0?'return':'attack',radius:190};
    a.composition.domain='air';
    a.composition.airMode='airborne';
    a.status='moving';
    const targetX=t>0?x+136:x;
    const position={x:x-12+t*9,z};
    moving(a,position,{x:targetX,z},(targetX-position.x)/9,now);
    if(Math.abs(t)<.00001)session.pendingCombat.push({kind:'bombardment',weapon:'air',attacker:1,defender:2,
      armyId:a.id,targetArmyId:'formation',x,z});
  }
}

function aim(r,take,stage,t) {
  const [zoom,pitch,yaw]=take.view(t);
  const { site,point,orientation }=stage;
  const k=ease(t/take.duration);
  const f=take===takes.unload ? .79-.8*k : .04+.9*k;
  const center=site?shorePoint(site,site.length*f,0):{x:point[0],z:point[1]};
  if(take.exchange){center.x+=-6+3*t;center.z-=6;}
  if(t===0) r.focus(center.x,center.z,zoom,yaw-orientation,pitch);
  else {
    if(!take.follow) {
      r.camera.target[0]=center.x;
      r.camera.target[2]=center.z;
    }
    r.camera.distance=zoom;
    r.camera.pitch=pitch;
    r.camera.yaw=yaw-orientation;
  }
}

async function warm(r) {
  r.updateVisibleTerrainChunks();
  const start=performance.now();
  for(;;) {
    r.armyOverlays.updateVisibleUnitModels(r.armyVisibility,r.armyModelDrawDistance);
    const {decoding,upload}=r.armyOverlays.modelStatistics;
    if(!decoding && !upload)return;
    if(performance.now()-start>30000)throw Error('Timed out waiting for model detail');
    await new Promise(resolve=>requestAnimationFrame(resolve));
  }
}

export function startTake(r,name,fps) {
  const take=takes[name];
  const [province,type,tier]=take.lot??[];
  const buildings=take.lot?{[province]:{[type]:tier}}:{};
  r.camera.follow.clear();
  r.resetActors();
  r.setArmyMarkers(new Float32Array(),0,[],new Float32Array(),0);
  r.setFieldworks(new Float32Array(),0);
  r.setCombatEffects(new Float32Array(),0);
  r.setProvinceBuildings(buildings,{});
  r.setTimeOfDay(take.hour);
  r.setRainEnabled(false);
  r.environment.update(0,2);
  r.setBordersVisible(false);
  r.setCountryOverlayVisible(false);
  r.setMapMode('clear');
  r.setHiddenConnectionsVisible(false);
  r.configureScene({motion:'full',effects:'full'},false);
  const lot=take.lot && r.facilityLot(province,type);
  const point=lot?[lot.rect.x,lot.rect.z]:typeof take.point==='string'?r.manifest.showcases[take.point]:take.point;
  const site=take.port && r.transferSite(...point,[]);
  if(take.port && !site)throw Error('Missing berth for '+name);
  const route=take.column && road(r,point);
  const orientation=route?route(0,1).heading:site?site.heading-Math.PI:lot?.yaw??0;
  const stage={point,lot,route,orientation,site};
  const session={state:{armies:{column:stack('column',take.types)},relations:{'1:2':'war'},provinceOwners:{},
    visionCountryIds:null,provinceBuildings:buildings,diplomacy:{treaties:[]}},pendingShortages:[],pendingCaptures:[],
    pendingBuildings:[],pendingCompletions:[],pendingCombat:[],serverNow:()=>Date.now(),playerCountryId:1};
  const presenter=createArmyPresentation(session,r,{
    selectedArmyIds:new Set(take.follow?['column']:[]),selectedProvinceId:null},{playCombatAlert:()=>{}},()=>{});
  const base=1748782800000;
  let next=0, sync=take.port?0:take.sailing?-58:take.flight==='arrival'?-38:take.column?-46:-7;
  function advance(i) {
    const t=i/fps, saved=Date.now;
    try {
      aim(r,take,stage,t);
      for(;sync<=Math.floor(10*t+.00001);sync++) {
        r.elapsed=14+sync/10;
        Date.now=()=>base+100*sync;
        project(session,take,stage,sync/10,Date.now());
        presenter.syncArmyMarkers();
        if(session.pendingCombat.length) presenter.drainSessionEvents();
      }
      r.elapsed=14+t;
      Date.now=()=>base+t*1000;
      if(take.follow && !i) {
        const follow=r.camera.follow;
        follow.start('column',true);
        follow.zoom();
        follow.orbit();
        presenter.renderFrame();
        r.camera.update(0);
        follow.setReduced(false);
      }
      presenter.renderFrame();
      if(take.follow && !r.camera.follow.id)throw Error('Follow lost in '+name+' frame '+i);
      r.camera.update(1/fps);
    } finally { Date.now=saved; }
  }
  return async frame=>{
    if(frame < next)throw Error('Time cannot go backwards in a take');
    for(;next<=frame;next++) advance(next);
    await warm(r);
    const begin=performance.now();
    r.running=true;
    r.previousTime=1000;
    r.framePacer.reset();
    // Camera and presentation have already advanced above.
    r.frame(1000);
    cancelAnimationFrame(r.frameHandle);
    r.running=false;
    await r.device.queue.onSubmittedWorkDone();
    const camera=Array.from(r.camera.target);
    if(!camera.every(Number.isFinite))throw Error('Invalid camera in '+name);
    return {camera,ms:performance.now()-begin,models:r.armyOverlays.landUnits
      .filter(u=>u.layer.count).map(u=>u.family),triangles:r.frameWorkload.triangles};
  };
}
