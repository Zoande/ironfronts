/** Deterministic army projections through the live campaign presenter and GPU. */
import {chromium} from 'playwright-core';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const [scenario,out,mode='film',quality='high',layoutFile]=process.argv.slice(2);
if(!['combat','quay'].includes(scenario)||!out)throw Error('combat|quay output-dir [film|stills|bench|canvas] [high|low] [layout.json]');
await mkdir(out,{recursive:true});
const fallback=mode==='canvas';
const browser=await chromium.launch({executablePath:process.env.IRONFRONTS_BROWSER??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage',...(fallback?['--disable-gpu']:['--enable-unsafe-webgpu','--enable-features=Vulkan',
    '--use-vulkan=swiftshader','--use-angle=swiftshader','--enable-unsafe-swiftshader'])]});
const origin=process.env.IRONFRONTS_ORIGIN??'http://127.0.0.1:5173';
const layout=layoutFile?JSON.parse(await readFile(layoutFile,'utf8')):null;
try{
  const page=await browser.newPage({viewport:{width:720,height:405},deviceScaleFactor:1});
  page.on('pageerror',e=>console.error(e));page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
  const reviewUrl=origin+'/__coastal_review'+(fallback?'?renderer=canvas2d':'');
  await page.route(reviewUrl,r=>r.fulfill({contentType:'text/html',body:'<style>*{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas>'}));
  await page.goto(reviewUrl);
  const chosen=await page.evaluate(async({scenario,quality,layout,fallback,mode})=>{
    const {WorldRenderer}=await import('/src/rendering/renderer.ts');
    const {createArmyPresentation}=await import('/src/app/army-presentation.ts');
    const r=new WorldRenderer(document.querySelector('canvas'),undefined,quality);
    await r.initialize(()=>{});
    if(fallback?r.backend!=='canvas2d':!r.deviceReady||r.armyOverlays.landUnits.some(u=>!u.model))throw Error('Campaign renderer or model unavailable');
    r.setTimeOfDay(13.5);r.setTimeMultiplier(0);r.setRainEnabled(false);r.setCountryOverlayVisible(false);r.setBordersVisible(false);r.setHiddenConnectionsVisible(false);
    const anchor={x:5504.79,z:3190.14};
    const first=layout?.first??r.transferSite(anchor.x,anchor.z,[]);
    const point=(s,along,side=0)=>({x:s.stage.x+Math.sin(s.heading)*along+Math.cos(s.heading)*side,
      z:s.stage.z-Math.cos(s.heading)*along+Math.sin(s.heading)*side});
    const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});
    let destination=layout?.destination,second=layout?.second,waypoints=layout?.waypoints;
    if(!first)throw Error('No dry staging area at pilot port');
    if(!second){
      const water=p=>r.navalModelWater.fitsHull(p.x,p.z,r.armyOverlays.navalHullRadius(5));
      const clear=(a,b)=>{
        const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/2));
        for(let i=0;i<=n;i++)if(!water(mix(a,b,i/n)))return false;
        return true;
      };
      // Search the coast using the same full-hull mask as normal gameplay.
      const sailTo=goal=>{
        const start=first.berth,queue=[start],came=new Map([[start,null]]),seen=new Set(['0,0']);
        for(let i=0;i<queue.length && i<5500;i++){
          const a=queue[i];
          if(clear(a,goal)){
            const path=[goal];for(let q=a;q;q=came.get(q))path.push(q);
            path.reverse();
            for(let k=0;k<path.length-2;k++)while(path[k+2]&&clear(path[k],path[k+2]))path.splice(k+1,1);
            return path;
          }
          for(const [dx,dz] of [[0,8],[0,-8],[8,0],[-8,0],[8,8],[-8,-8],[8,-8],[-8,8]]){
            const b={x:a.x+dx,z:a.z+dz},key=[Math.round(b.x-start.x),Math.round(b.z-start.z)].join(',');
            if(seen.has(key)||Math.hypot(b.x-start.x,b.z-start.z)>240||!clear(a,b))continue;
            seen.add(key);came.set(b,a);queue.push(b);
          }
        }
      };
      const ports=r.mapReferences.ports.map(p=>({p,d:Math.hypot(p.x-anchor.x,p.z-anchor.z)}))
        .filter(p=>p.d>32&&p.d<240).sort((a,b)=>a.d-b.d).map(v=>v.p);
      for(const p of [...ports,...[60,-60,92,-92,115,-115].map(side=>point(first,2,side))]){
        const site=r.transferSite(p.x,p.z,[]);if(!site)continue;
        if(Math.hypot(site.berth.x-first.berth.x,site.berth.z-first.berth.z)<40)continue;
        const path=sailTo(site.berth);
        if(path){second=site;destination=p;waypoints=path;break;}
      }
    }
    if(!second)throw Error('No continuous water leg');
    const lengths=waypoints.slice(1).map((b,i)=>Math.hypot(b.x-waypoints[i].x,b.z-waypoints[i].z));
    const total=lengths.reduce((a,b)=>a+b,0);
    const sailed=t=>{let d=Math.min(1,Math.max(0,t))*total;
      for(let i=0;i<lengths.length;i++){if(d<=lengths[i]||i===lengths.length-1)return mix(waypoints[i],waypoints[i+1],d/lengths[i]);d-=lengths[i];}};
    let time=0;Date.now=()=>1748782800000+time*1000;
    const armies={},session={state:{armies,relations:{'1:2':'war'},provinceOwners:{},visionCountryIds:null,provinceBuildings:{},diplomacy:{treaties:[]}},
      serverNow:()=>Date.now(),playerCountryId:1,pendingShortages:[],pendingCompletions:[],pendingBuildings:[],pendingCombat:[],pendingCaptures:[]};
    const newPresenter=()=>createArmyPresentation(session,r,{selectedArmyIds:new Set(),selectedProvinceId:null},{playEffectCue:()=>{},playCombatAlert:()=>{}},()=>{});
    const presentation=newPresenter();
    let records=[],details=[],props=[],effects=[],picks=[],checks=[];
    const sync=r.setArmyMarkers.bind(r);r.setArmyMarkers=(a,n,p,m,k,d)=>{picks=p;records=Array.from({length:k},(_,i)=>Array.from(m.slice(16*i,16*i+16)));details=d?Array.from(d.slice(0,k*2)):[];sync(a,n,p,m,k,d);};
    const fw=r.setFieldworks.bind(r);r.setFieldworks=(a,n)=>{props=Array.from({length:n},(_,i)=>a[i*16+2]);fw(a,n);};
    const fx=r.setCombatEffects.bind(r);r.setCombatEffects=(a,n)=>{effects=Array.from({length:n},(_,i)=>a[i*12+2]);fx(a,n);};
    const actor=(id,side,p,families,status='idle',domain='land')=>({id,ownerCountryId:side,ownerColor:side===1?'#8f9c72':'#829aa5',own:false,contact:'visible',
      ...p,status,moveOrder:null,moveRoute:[],battleFronts:[],composition:{domain,unitCount:families.length,health:1,groups:families.map(typeId=>({typeId,count:1,health:1}))}});
    const fit=(along,side,kind)=>{for(const back of [0,5,12,22,32])for(const offset of [0,-5,5,-12,12]){
      const p=point(first,along-back,side+offset);if(r.provinceIdAtWorld(p.x,p.z)>=0&&(!r.clearGroundPose||r.clearGroundPose(p.x,p.z,first.heading,kind)))return p;}return first.stage;};
    const positions=layout?.positions??{tank:fit(-18,-16,2),near:fit(-12,10,0),far:fit(-26,12,0),aa:fit(-4,0,13)};
    const front={id:'road',friendlyHp:1,enemyHp:1,friendlyBaselineHp:1,enemyBaselineHp:1};
    const emit=(source,target,weapon)=>session.pendingCombat.push({kind:'bombardment',attacker:1,defender:2,armyId:source.id,targetArmyId:target.id,x:target.x,z:target.z,...(weapon?{weapon}:{})});
    const fps=12;
    window.frame=(async(i,draw)=>{
      const start=performance.now();
      time=i/fps;r.elapsed=time;const syncTick=i%3===0;
      let focus,yaw=first.heading+1.92,distance=75,pitch=.65;
      if(scenario==='quay'){
        const loading=time<6,travel=time>=6&&time<12,active=loading||travel?first:second;
        const p=loading?anchor:travel?sailed((time-6)/6):destination;
        const status=loading?'embarking':travel?'atSea':'disembarking';
        const a=actor('cargo',1,p,['infantry','medium-tank','airplane-truck'],status,loading?'land':'naval');
        a.composition.transport={kind:'transport',shipCount:3,health:1,cargo:a.composition.groups.map(g=>({typeId:g.typeId,shipCount:g.count,health:g.health}))};
        if(!travel)a.navalPhase={kind:status,durationMs:6000,remainingMs:Math.max(0,(loading?6-time:18-time)*1000),sampledAtEpochMs:Date.now()};
        else{a.moveOrder=second.berth;a.moveRoute=[p,...waypoints.slice(1)];const next=sailed((time-6+.25)/6);a.motion={targetX:next.x,targetZ:next.z,durationMs:250,sampledAtEpochMs:Date.now()};}
        armies.cargo=a;
        const center=s=>point(s,s.length*.32);
        focus=loading?center(first):travel?mix(mix(center(first),p,Math.min(1,(time-6)*2)),center(second),Math.max(0,(time-11)*1)):center(second);
        distance=travel?89:78; yaw=first.heading+1.58;
      }else if(time<(mode==='film'?8.55:8)){
        const switched=time>=3.0;
        const tank=actor('tank',1,positions.tank,['medium-tank'],'engaged');
        const target=actor(switched?'far':'near',2,switched?positions.far:positions.near,['infantry'],'engaged');
        tank.battleFronts=target.battleFronts=[front];delete armies.near;delete armies.far;armies.tank=tank;armies[target.id]=target;
        focus=mix(positions.tank,positions.near,.5);distance=mode==='film'?130-68*Math.min(1,Math.max(0,(time-.7)/1.1)):time<1.4?130:62;
      }else if(time<14){
        delete armies.tank;delete armies.near;delete armies.far;
        const d=(time-8)*1.5-4;
        const p=point(first,first.length+15,d),dest=point(first,first.length+15,22);
        const ship=actor('escort',1,p,['cruiser'],'atSea','naval');ship.moveRoute=[p,dest];ship.moveOrder=dest;
        const next=point(first,first.length+15,d+.38);ship.motion={targetX:next.x,targetZ:next.z,durationMs:250,sampledAtEpochMs:Date.now()};
        const target=actor('shore',2,positions.aa,['infantry']);armies.escort=ship;armies.shore=target;
        if(i%12===0)emit(ship,target);
        focus=mix(first.berth,positions.aa,.53);distance=110;
      }else if(time<20){
        delete armies.escort;delete armies.shore;
        const battery=actor('aa',1,positions.aa,['anti-air']);
        const p=point(first,first.length+4-(time-14)*3,2+(time-14)*2.5);
        const plane=actor('plane',2,p,['light-fighter'],'moving','air');plane.composition.airMode='airborne';plane.moveOrder=positions.aa;
        const next=point(first,first.length+4-(time-14+.25)*3,2+(time-14+.25)*2.5);plane.motion={targetX:next.x,targetZ:next.z,durationMs:250,sampledAtEpochMs:Date.now()};
        armies.aa=battery;armies.plane=plane;if(i%18===6)emit(battery,plane,'antiAir');
        focus=mix(positions.aa,p,.45);distance=95;pitch=.62;
      }else{
        delete armies.aa;delete armies.plane;
        const seconds=time-20,shipAt=point(first,first.length+5,-6+seconds*.85);
        const ship=actor('target-ship',2,shipAt,['destroyer'],'atSea','naval');
        const shipNext=point(first,first.length+5,-6+(seconds+.25)*.85);
        ship.moveRoute=[shipAt,shipNext];ship.moveOrder=shipNext;
        ship.motion={targetX:shipNext.x,targetZ:shipNext.z,durationMs:250,sampledAtEpochMs:Date.now()};
        const sortie=t=>point(first,first.length-18+t*6.4,-12+t*2.7);
        const p=sortie(seconds),next=sortie(seconds+.25);
        const bomber=actor('bomber',1,p,['naval-bomber'],'moving','air');
        bomber.composition.airMode='airborne';bomber.moveOrder=next;
        bomber.motion={targetX:next.x,targetZ:next.z,durationMs:250,sampledAtEpochMs:Date.now()};
        armies.bomber=bomber;armies[ship.id]=ship;
        if(i===261||i===285)emit(bomber,ship,'air');
        focus=mix(shipAt,p,.36);distance=82;pitch=.62;
      }
      r.camera.minDistance=10;r.camera.minimumAltitude=2;
      r.focus(focus.x,focus.z,distance,yaw,pitch);r.camera.target[1]=Math.max(.5,r.sampleHeight(focus.x,focus.z))+2;r.camera.update(0);
      if(syncTick){presentation.syncArmyMarkers();presentation.drainSessionEvents();}
      presentation.spawnOngoingBattleFx();presentation.renderFrame();
      if(mode==='canvas' && scenario==='quay' && i===180){
        const copy=()=>records.filter(m=>m[3]!==5).map((m,index)=>[m[3],m[0],m[1],m[12],m[13],details[2*index+1]]);
        const before=JSON.stringify(copy()),rejoined=newPresenter();rejoined.syncArmyMarkers();
        if(JSON.stringify(copy())!==before)throw Error('Cargo moved on reconnect');
        if(!picks.some(p=>p.id==='cargo'))throw Error('Missing cargo pick on reconnect');
        const other={...armies.cargo,id:'other'};armies.other=other;
        rejoined.syncArmyMarkers();
        const ships=records.filter(m=>m[3]===5);
        if(ships.length!==2||Math.hypot(ships[0][0]-ships[1][0],ships[0][1]-ships[1][1])<31)throw Error('Shared occupied berth');
        delete armies.other;
        const saved=armies.cargo;armies.cargo={...saved,navalPhase:undefined,status:'idle',composition:{...saved.composition,domain:'land',transport:undefined}};
        rejoined.syncArmyMarkers();
        if(records.some(m=>m[3]===5)||!picks.some(p=>p.id==='cargo'))throw Error('Interrupted transfer retained ship or lost selection');
        armies.cargo=saved;presentation.syncArmyMarkers();checks.push('rejoin','occupied quay','interrupted transfer');
      }
      if(!draw)return;
      r.environment.update(1/fps,1/fps);if(!fallback){r.updateVisibleTerrainChunks();r.armyOverlays.updateVisibleUnitModels(r.armyVisibility);r.updateUniforms();}r.render(0,0);
      if(!fallback)await r.device.queue.onSubmittedWorkDone();
      return {ms:performance.now()-start,triangles:r.frameWorkload.triangles,draws:r.frameWorkload.drawCalls,checks,effects,props,kinds:records.map(m=>m[3]),details};
    });
    return {first,second,waypoints,destination,positions};
  },{scenario,quality,layout,fallback,mode});
  await writeFile(out+'/layout.json',JSON.stringify(chosen));
  const stats=[],end=scenario==='combat'?(mode==='film'?300:240):216;
  for(let i=0;i<end;i++){
    const draw=mode==='film'||(fallback?[0,72,180,215].includes(i):mode==='bench'?i%6===0:i%18===0);
    const f=await page.evaluate(([i,d])=>window.frame(i,d),[i,draw]);
    if(!draw)continue;stats.push({i,...f});
    const path=out+'/'+String(i).padStart(4,'0')+'.jpg';
    if(fallback){
      const jpeg=await page.evaluate(()=>document.querySelector('canvas').toDataURL('image/jpeg',.88).split(',')[1]);
      await writeFile(path,Buffer.from(jpeg,'base64'));
    }else if(mode!=='bench')await page.screenshot({path,quality:90});
  }
  await writeFile(out+'/samples.json',JSON.stringify(stats));
}finally{await browser.close();}
