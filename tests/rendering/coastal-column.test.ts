import {expect,it} from 'vitest';
import { ColumnRoute } from '../../src/rendering/column-route';
import { GroundClearance, GroundMotion, nearestClearSlot } from '../../src/rendering/ground-clearance';

it('turns the lead first and recovers a crossed vertex for the rear across the seam',()=>{
  const road=new ColumnRoute(),start={x:97,z:50},corner={x:3,z:50},end={x:3,z:25};
  road.update(start,[start,corner,end],Math.PI/2,100);
  expect(road.sample(10)).toMatchObject({x:103,z:46,heading:0});
  expect(road.sample(2).heading).toBeCloseTo(Math.PI/2);
  road.update({x:3,z:46},[end],0,100);
  expect(road.sample(-6)).toMatchObject({x:101,z:50});
  expect(road.sample(-6).heading).toBeCloseTo(Math.PI/2);
  road.update({x:3,z:46},[corner,start],Math.PI,100);
  expect(road.sample(7)).toMatchObject({x:100,z:50});
});

function surface(dry:(x:number,z:number)=>boolean,tree?:[number,number]){
  const coast=new Uint8Array(100*80*2);
  for(let z=0;z<80;z++)for(let x=0;x<100;x++)coast[2*(z*100+x)]=dry(x,z)?255:0;
  return new GroundClearance({width:100,height:80,wrapX:true},{width:100,height:80},coast,
    new Float32Array(tree?[...tree,10,0,0,0,0,0]:[]),new Float32Array());
}

it('folds a tank onto the dry crossing and opens its shoulder beyond the exit',()=>{
  const field=surface((x,z)=>z<20||z>60||(x>=45&&x<55));
  const clear=(x:number,z:number,heading:number,pad:number)=>field.clear(x,z,heading,2,pad);
  const desired={x:53,z:42,heading:0},spine={...desired,x:50};
  expect(nearestClearSlot(desired,spine,clear)).toEqual(spine);
  expect(nearestClearSlot({...desired,z:10},{...spine,z:10},clear)?.x).toBe(53);
  expect(clear(50,42,Math.PI/2,0)).toBe(false);
});

it('checks the tire sweep during a turn, even when both endpoint footprints fit',()=>{
  const field=surface(()=>true,[55,44]);
  const clear=(x:number,z:number,h:number,pad:number)=>field.clear(x,z,h,2,pad);
  const start={x:50,z:40,heading:0},goal={...start,heading:Math.PI};
  expect(clear(50,40,0,0)).toBe(true);
  expect(clear(50,40,Math.PI,0)).toBe(true);
  const m=new GroundMotion();
  for(let i=0;i<10;i++){
    const leg=m.follow('tank',start,goal,i*.23,100,10,2,clear)!;
    for(let n=0;n<=32;n++){
      const t=n/32,h=Math.min(1,t*.46/.42);
      const yaw=leg.start.heading+(leg.end.heading-leg.start.heading)*h*h*(3-2*h);
      expect(clear(50,40,yaw,0)).toBe(true);
    }
  }
});

it('keeps a carriage on its shore between safe endpoints and retains it on a blocked order',()=>{
  const field=surface((x)=>x<48||x>51),m=new GroundMotion();
  const clear=(x:number,z:number,h:number,pad:number)=>field.clear(x,z,h,3,pad);
  const start={x:35,z:40,heading:Math.PI/2},target={...start,x:68};
  const leg=m.follow('gun',start,target,0,100,100,3,clear)!;
  expect(leg.end.x).toBeLessThan(48);
  const hold=m.follow('gun',start,undefined,.23,100,100,3,clear)!;
  expect(hold.start.x).toBeCloseTo((start.x+leg.end.x)/2);
  expect(hold.end).toEqual(hold.start);
  expect(field.clear(.5,40,0,3)).toBe(true);
});

it('indexes a building footprint across a wrap with a partial final spatial bucket',()=>{
  const field=surface(()=>true);
  field.addObstacles(new Float32Array([98,40,25,5,25,0,0,4]),false);
  expect(field.clear(7,40,0,0)).toBe(false);
  expect(field.clear(20,40,0,0)).toBe(true);
});

it('backs a tank clear of a trunk and resumes its march without crossing it',()=>{
  const field=surface(()=>true,[46,42]),motion=new GroundMotion();
  const start={x:40,z:42,heading:Math.PI/2};
  const clear=(x:number,z:number,h:number,pad:number)=>field.clear(x,z,h,2,pad);
  let progress=start.x;
  for(let i=0;i<90;i++){
    motion.beginSync();
    const leg=motion.follow('tank',start,{...start,x:75},i*.2,100,9,2,clear)!;
    expect(clear(leg.start.x,leg.start.z,leg.start.heading,0)).toBe(true);
    progress=leg.start.x;
  }
  expect(progress).toBeGreaterThan(69);
});

it('samples all four track corners on a slope in the chassis coordinate frame',async()=>{
  const {WorldRenderer}=await import('../../src/rendering/renderer');
  const field={width:64,height:64},world={width:64,height:64,wrapX:true};
  const heightData=Float32Array.from({length:64*64},(_,i)=>(i%64)*.12+Math.floor(i/64)*.25);
  const renderer=Object.assign(Object.create(WorldRenderer.prototype),{manifest:{world,fields:{height:field}},heightData});
  const [roll,pitch]=renderer.vehicleGrade(32.4,32.7,0,2);
  expect(Math.tan(roll)).toBeCloseTo(.12);
  expect(Math.tan(pitch)).toBeCloseTo(.25);
  const [side,back]=renderer.vehicleGrade(32.4,32.7,Math.PI/2,2);
  expect(Math.tan(side)).toBeCloseTo(.25);
  expect(Math.tan(back)).toBeCloseTo(-.12);
});

it('reconstructs from the current projection after a long gap instead of racing from the old spot',()=>{
  const motion=new GroundMotion();
  const a={x:22,z:80,heading:Math.PI};
  const b={x:64,z:36,heading:0};
  motion.rebase('car',a,1,{...a,z:84});
  expect(motion.current('car',1.23)?.z).toBeCloseTo(82);
  const resumed=motion.follow('car',b,{...b,z:6},70,100,6,1,()=>true)!;
  expect(resumed.start).toEqual(b);
});
