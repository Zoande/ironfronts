import {expect,it,vi} from 'vitest';
import type {ProjectedArmy} from '@ironfronts/protocol';
import {createArmyPresentation} from '../../src/app/army-presentation';
import type {RemoteGameSession} from '../../src/client/remote-session';
import type {WorldRenderer} from '../../src/renderer';
import type {Selection} from '../../src/app/selection';
import type {AudioManager} from '../../src/audio/audio-manager';

function encounter(family:string){
  let t=0, works=0;
  let models:number[][]=[];
  const point=(x:number)=>({x,z:100});
  const armies=Object.fromEntries([1,2].map(n=>[n,{
    id:String(n),ownerCountryId:n,ownerColor:'#889977',own:false,contact:'visible',status:'moving',
    ...point(n===1?65:135),moveOrder:point(n===1?160:40),moveRoute:[],composition:{domain:'land',unitCount:5,health:1,
      groups:[{typeId:family,count:5,health:1}]}
  }])) as unknown as Record<string,ProjectedArmy>;
  const session={state:{armies,provinceBuildings:{},relations:{'1:2':'war'},provinceOwners:{1:1}},serverNow:()=>t*1000};
  const renderer={manifest:{world:{width:2000}},camera:{distance:100,target:[100,0,100]},
    get unitAnimationTime(){return t;},clearGroundPose:()=>true,vehicleGrade:()=>[0,0],provinceIdAtWorld:()=>1,provinceCenter:()=>[112,100],
    isWorldPointVisible:()=>true,expandRoadRoute:()=>[],setFieldworks:(_:unknown,n:number)=>{works=n;},
    setArmyMarkers:(_:unknown,_n:number,_p:unknown,records:Float32Array,n:number)=>{
      models=Array.from({length:n},(_,i)=>Array.from(records.slice(i*16,i*16+16)));
    }, setSelectedArmyCenter:vi.fn(),setCampaignVision:vi.fn(),setOrderRoutes:vi.fn(),setArtilleryTargets:vi.fn()};
  const presenter=createArmyPresentation(session as unknown as RemoteGameSession,renderer as unknown as WorldRenderer,
    {selectedArmyIds:new Set(),selectedProvinceId:null} as unknown as Selection,{} as AudioManager,vi.fn());
  function tick(step:number,separation:number,status:'moving'|'engaged'|'retreating'|'idle'){
    t=step;
    for(const n of [1,2]){
      const a=armies[n];
      a.x=100+(n===1?-1:1)*separation/2;
      a.status=status;
      a.moveOrder=status==='engaged'||status==='idle'?null:point(status==='retreating'?(n===1?40:160):(n===1?160:40));
      const modifiers={frontageUsed:1,frontageLimit:1,coordination:1,stanceOutput:1,supply:1,protection:1,terrain:1,devastation:0,fortification:1};
      a.battleFronts=status==='engaged'?[{id:'a',directionNodeId:0,role:'attack',friendlyBaselineHp:1,
        enemyBaselineHp:1,friendlyHp:.8,enemyHp:.75,reinforcementCount:0,outgoingDamagePerGameHour:0,
        incomingDamagePerGameHour:0,friendlyCasualties:0,enemyCasualties:0,estimatedGameHours:null,
        estimatedRealSeconds:null,friendlyModifiers:modifiers,enemyModifiers:modifiers}]:[];
    }
    presenter.syncArmyMarkers();return {works,models};
  }
  return {tick,armies};
}
it('can abort infantry setup without starting fire or replacing the representatives',()=>{
  const {tick}=encounter('infantry');
  const first=tick(0,66,'moving').models.map(m=>m[9]);
  let built=false;
  for(let i=1;i<=30;i++){
    const {works,models}=tick(i*.2,66-i*2.1,'moving');
    built||=works>0;expect(models.every(m=>(m[6]&8)===0)).toBe(true);
    expect(models.map(m=>m[9])).toEqual(first);
  }
  expect(built).toBe(true);
  for(let i=1;i<30;i++){
    const {works,models}=tick(6+i*.2,3+i*2,'retreating');
    expect(models.every(m=>(m[6]&32)===0)).toBe(true);
    if(i>22)expect(works).toBe(0);
  }
});
it('brings vehicle columns into contact without early fire or infantry scenery',()=>{
  const {tick}=encounter('armored-car');
  const far=tick(0,66,'moving').models[0][0];
  let final=far;
  for(let i=1;i<=34;i++){
    const sep=Math.max(2,66-i*2);
    const {works,models}=tick(i*.2,sep,sep===2?'engaged':'moving');
    expect(works).toBe(0);
    if(sep>2)expect(models.every(m=>(m[6]&8)===0)).toBe(true);
    final=models[0][0];
  }
  expect(far-(100-33)).toBeGreaterThan(7);
  expect(final-99).toBeLessThan(3);
});

it('keeps grounded planes, airborne patrol and the truck representation distinct',()=>{
  const {tick,armies}=encounter('light-fighter');
  Object.assign(armies[2].composition!,{groups:[{typeId:'infantry',count:5,health:1}]});
  const aircraft=armies[1];
  function mode(airMode:'grounded'|'airborne'|'truck'){
    Object.assign(aircraft.composition!,{
      airMode, domain:airMode==='airborne'?'air':'land',
      groups:[{typeId:'light-fighter',count:5,health:1,...(airMode==='truck'?{truck:true}:{})}],
    });
  }
  mode('grounded');
  const parked=tick(0,20,'moving').models.filter(model=>model[3]===14);
  expect(parked.length).toBeGreaterThan(0);
  expect(parked.every(model=>(model[6] & (32|128|64))===0)).toBe(true);
  mode('airborne');
  const flying=tick(.4,12,'moving').models.filter(model=>model[6]&128);
  expect(flying).toHaveLength(4);
  expect(flying.every(model=>model[3]===14 && !(model[6]&32))).toBe(true);
  expect(flying.map(model=>model[9])).toEqual(parked.map(model=>model[9]));
  const patrol=tick(.6,12,'idle').models.filter(model=>model[3]===14);
  expect(patrol.every(model=>(model[6] & (128|64))===(128|64))).toBe(true);
  mode('truck');
  const trucks=tick(.8,8,'moving').models.filter(model=>model[3]===17);
  expect(trucks).toHaveLength(4);
  expect(trucks.every(model=>!(model[6]&128))).toBe(true);
  Object.assign(aircraft.composition!,{airMode:undefined,groups:[
    {typeId:'light-fighter',count:2,health:1,truck:true},
    {typeId:'militia',count:3,health:1},
  ]});
  const mixed=tick(1,2,'engaged').models;
  expect(mixed.some(model=>model[3]===7)).toBe(true);
  expect(mixed.some(model=>model[3]===17)).toBe(true);
  expect(mixed.filter(model=>model[3]===17).every(model=>(model[6] & (8|32|128))===0)).toBe(true);
});

it('keeps surviving actors at their interpolated poses when reinforcements join and a retreat stops',()=>{
  const {tick,armies}=encounter('infantry');
  armies[1].composition!.groups=[{typeId:'infantry',count:2,health:1},{typeId:'artillery',count:1,health:1}];
  const before=tick(0,68,'moving').models.slice(0,3);
  armies[1].composition!.groups=[...armies[1].composition!.groups,{typeId:'medium-tank',count:1,health:1}];
  const retreat=tick(.2,66,'retreating').models.slice(0,4);
  const stopped=tick(.4,64,'idle').models.slice(0,4);
  for(const [old,next] of [[before,retreat],[retreat,stopped]]){
    for(const actor of old){
      const survivor=next.find(item=>item[9]===actor[9]);
      expect(survivor).toBeDefined();
      const f=.2/actor[14];
      expect(survivor![0]).toBeCloseTo(actor[0]+(actor[12]-actor[0])*f,4);
      expect(survivor![1]).toBeCloseTo(actor[1]+(actor[13]-actor[1])*f,4);
    }
  }
});

it('drops hidden representatives and starts a fresh column at the observed position on reacquisition',()=>{
  const {tick,armies}=encounter('infantry');
  const first=tick(0,68,'moving').models.slice(0,4);
  const phases=new Set(first.map(m=>m[9]));
  armies[1].contact='contact';
  expect(tick(.2,72,'moving').models.every(m=>!phases.has(m[9]))).toBe(true);
  armies[1].contact='visible';
  const visible=tick(8,150,'moving').models.filter(m=>phases.has(m[9]));
  expect(visible).toHaveLength(4);
  expect(visible.every(m=>Math.abs(m[0]-armies[1].x)<20)).toBe(true);
});

it('rallies the winning infantry toward its province center after the front closes',()=>{
  const {tick,armies}=encounter('infantry');
  armies[1].composition!.groups=[{typeId:'infantry',count:1,health:1}];
  const soldier=tick(0,2,'engaged').models[0];
  let survivor=soldier;
  for(let i=1;i<=35;i++){
    survivor=tick(i*.2,2,'idle').models.find(m=>m[9]===soldier[9])!;
  }
  expect(survivor[0]).toBeGreaterThan(108);
  expect(Math.hypot(survivor[0]-112,survivor[1]-100)).toBeLessThan(3);
  expect(survivor[6]&8).toBe(0);
});

it('turns the column around in place with the old rear leading the return',()=>{
  const {tick,armies}=encounter('armored-car');
  const units=['infantry-l6','armored-car-l3','medium-tank-l4'];
  armies[1].composition!.groups=units.map(typeId=>({typeId,count:1,health:1}));
  const march=tick(0,70,'moving').models.slice(0,3);
  const tail=march.reduce((a,b)=>a[0]<b[0]?a:b);
  const head=march.reduce((a,b)=>a[0]>b[0]?a:b);
  expect(tail[3]).toBe(2);
  expect(head[3]).toBe(1);
  // A new order points back down the road. No one should drive through
  // a neighbour while the long chassis is pivoting.
  let seen=0;
  let gap=Infinity;
  for(let i=1;i<=38;i++){
    const withdrawing=i>=7;
    const t=i*.2;
    const separation=70-(withdrawing?2.8-t:t)*6;
    const actors=tick(t,separation,withdrawing?'retreating':'moving').models
      .filter(m=>march.some(v=>v[9]===m[9]));
    expect(actors).toHaveLength(3);
    const x=(key:number)=>actors.find(m=>m[9]===key)![0];
    gap=Math.min(gap,x(head[9])-x(tail[9]));
    if(withdrawing && actors.every(m=>(m[6]&4)!==0))seen++;
  }
  expect(seen).toBe(32);
  expect(gap).toBeGreaterThan(7.7);
});
