import { expect, it } from 'vitest';
import { designFor } from '../../unit-art/collection/catalog';
import { counterHit, displayedHit, perspectivePointer, type HitFrame } from '../../src/rendering/army-hits';
import type { ArmyPickEntry } from '../../src/rendering/army-motion';
import { ArmyPicker } from '../../src/client/army-picker';
import { StrategyCamera } from '../../src/rendering/camera';
import { MapView } from '../../src/rendering/canvas2d/map-view';
import { UnitMap } from '../../src/rendering/canvas2d/units';
import { SUPPORT } from '../../src/shaders/actor-support';
import { selectedLift } from '../../src/shaders/army-marker-visibility';

const counter={selected:true,contact:false,rows:6,firstModel:0,modelCount:1};
const world={width:1200,height:800,wrapX:true,overlapX:0};
const entry:ArmyPickEntry={id:'first',x:10,z:270,targetX:10,targetZ:270,remainingMs:0,counter};
const rect={width:1270,height:723,left:0,top:0} as DOMRect;

function setup(zoom:number, flat=false){
  const c=new StrategyCamera();
  c.configureWorld(world.width,world.height);
  if(flat)c.useOrthographicMap();
  c.resize(rect.width,rect.height);
  c.distance=zoom;
  c.target[0]=10;
  c.target[2]=270;
  c.pitch=1.1;
  c.yaw=.378;
  c.update(0);
  return c;
}

it('picks the full painted card for known and unidentified armies at the current lift',()=>{
  const zoom=645,lift=selectedLift(zoom);
  expect(counterHit(counter,0,-lift,zoom)).toBe(0);
  expect(counterHit(counter,0,0,zoom)).toBe(Infinity);
  expect(counterHit({...counter,contact:true},37,-lift,zoom)).toBeLessThan(1);
  expect(counterHit(counter,46,-lift,zoom)).toBe(Infinity);
  expect(counterHit(counter,0,-selectedLift(100),100)).toBe(Infinity);
});

it('picks only visible rows below the compact Canvas card',()=>{
  expect(counterHit(counter,0,0,620,true)).toBe(0);
  expect(counterHit(counter,15,99,620,true)).toBeLessThan(1);
  expect(counterHit({...counter,rows:3},15,99,620,true)).toBe(Infinity);
  expect(counterHit(counter,15,99,1900,true)).toBe(Infinity);
  expect(counterHit(counter,58,-42,620,true)).toBe(Infinity);
});

it('projects the full side plaque from its own elevation for three to six categories',()=>{
  const camera=setup(335);
  const height=()=>23;
  const [dx,dy]=perspectivePointer(camera,rect,0,0,0,0,height).relative(10,40,270)!;
  const pointer=perspectivePointer(camera,rect,-dx+72,-dy-selectedLift(335)-35,0,0,height);
  const hit=(rows:number)=>displayedHit({...entry,counter:{...counter,rows}},0,pointer);
  expect(hit(3)).toBeLessThan(1);
  expect(hit(6)).toBeLessThan(1);
  expect(hit(2)).toBe(Infinity);
  pointer.zoom=1800;
  expect(hit(6)).toBe(Infinity);
});

it('uses the screen projection at a rotated camera angle and returns both co-located armies',()=>{
  const camera=setup(335);
  const height=()=>23;
  const [dx,dy]=perspectivePointer(camera,rect,0,0,1200,0,height).relative(10,27,270)!;
  const pointer=perspectivePointer(camera,rect,-dx+72,-dy-selectedLift(335)+27,1200,0,height);
  const picker=new ArmyPicker();
  picker.update([entry,{...entry,id:'second',counter:{...counter,selected:false}}],0);
  expect(picker.pick(600,600,28,1200,0,pointer.ray,pointer)).toBe('first');
  expect(picker.pickAll(600,600,28,1200,0,pointer.ray,pointer)).toEqual(['first','second']);
});

function frame():HitFrame {
  const turn=Math.PI/2;
  const records=new Float32Array([1195,270,0,9,1,1,2,turn,0,0,0,turn,1201,270,.6,0]);
  return {records,designs:new Float32Array([designFor('battleship-l6')!.index]),at:0,synced:0};
}

it('selects the moving bow through the world seam and misses open water beside the same ship',()=>{
  const camera=setup(58);
  const picker=new ArmyPicker(), f=frame();
  picker.update([entry],0,f);
  const pick=(x:number,z:number,width:number)=>{
    const [dx,dy]=perspectivePointer(camera,rect,0,0,width,.3,()=>0).relative(x,.8,z)!;
    const screen=perspectivePointer(camera,rect,-dx,-dy,width,.3,()=>0);
    return picker.pick(x,z,28,width,.3,screen.ray,screen);
  };
  expect(pick(11,270,1200)).toBe('first');
  expect(pick(11,270,0)).toBeNull();
  expect(pick(11,281,1200)).toBeNull();
  picker.update([{...entry,counter:{...counter,contact:true}}],0,f);
  expect(pick(11,270,1200)).toBeNull();
});

it('picks the ground track in flat mode and excludes models below the deck or after reset',()=>{
  const camera=setup(58,true);
  const map=new MapView(camera,rect.width,rect.height,world);
  const units=new UnitMap(world);
  const f=frame();
  const [x,y]=map.point(11,270);
  const [u,v]=map.ground(x,y);
  expect(u).toBeCloseTo(11);
  expect(v).toBeCloseTo(270);
  units.setMarkers(new Float32Array(),0,[entry],0,f.records,1,undefined,f.designs);
  expect(units.pick(map,x,y,.3)).toEqual(['first']);
  const pose=new Float32Array([SUPPORT.ramp,1,0,0,0,0,.8,0,0,0,.9,0]);
  units.setMarkers(new Float32Array(),0,[entry],0,f.records,1,undefined,f.designs,pose);
  expect(units.pick(map,x,y,.3)).toEqual([]);
  units.resetActors();
  expect(units.pick(map,x,y,.3)).toEqual([]);
});

it('uses the elevated bridge under a crossing actor while the marker follows the underlying relief',()=>{
  const camera=setup(45);
  const picker=new ArmyPicker(), f=frame();
  f.records[0]=f.records[12]=10;
  f.records[3]=0;
  f.designs![0]=designFor('infantry-l4')!.index;
  picker.update([entry],0,f);
  const [dx,dy]=perspectivePointer(camera,rect,0,0,0,0,()=>0).relative(10,9,270)!;
  const view=perspectivePointer(camera,rect,-dx,-dy,0,0,()=>0,()=>8);
  expect(picker.pick(10,270,28,0,0,view.ray,view)).toBe('first');
  expect(picker.pick(10,270,28,0,0,view.ray,{...view,actorGround:undefined})).toBeNull();
});
