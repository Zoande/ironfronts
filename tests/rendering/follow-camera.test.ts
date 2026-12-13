import { describe, expect, it, vi } from 'vitest';
import { StrategyCamera } from '../../src/rendering/camera';
import { cameraSubject } from '../../src/rendering/follow-camera';
import { SUPPORT } from '../../src/shaders/actor-support';

function makeCamera(flat=false) {
  const view=new StrategyCamera();
  view.configureWorld(1100,588);
  if(flat)view.useOrthographicMap();
  else view.useTerrain(()=>2,70);
  view.resize(960,600);
  view.target[0]=1098;
  view.target[2]=233;
  return view;
}
const point={x:3,z:238,y:19,distance:56,slot:.14};

describe('Army follow camera',()=>{
  it('approaches via the short seam and updates height even without horizontal travel',()=>{
    const view=makeCamera();
    view.follow.start('wing');
    view.follow.observe(point);
    view.update(.04);
    expect(view.target[0]).toBeGreaterThan(1098);
    for(let i=0;i<150;i++)view.update(1/60);
    expect(view.target[0]).toBeCloseTo(point.x,2);
    expect(view.target[1]).toBeCloseTo(point.y);
    expect(view.distance).toBeCloseTo(point.distance,2);
    view.follow.observe({...point,y:5});
    for(let i=0;i<88;i++)view.update(1/60);
    expect(view.target[1]).toBeCloseTo(5);
    view.follow.stop();
    for(let i=0;i<88;i++)view.update(1/60);
    expect(view.target[1]).toBeCloseTo(3.65);
    expect(view.follow.slot).toBeUndefined();
  });

  it.each([false,true])('respects manual zoom and releases on pan in flat mode %s',flat=>{
    const view=makeCamera(flat);
    const released=vi.fn();
    const canvas=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({left:0,top:0,width:960,height:600})});
    const events=new EventTarget();
    vi.stubGlobal('window',events);
    const pointer=(type:string,n:number,x:number,touch=false)=>Object.assign(new Event(type,{cancelable:true}),{
      pointerId:n,pointerType:touch?'touch':'mouse',button:2,clientX:x,clientY:318,
    });
    try {
      view.attach(canvas as unknown as HTMLCanvasElement);
      view.follow.start('army',true,released);
      view.follow.observe(point);
      view.update(0);
      expect(view.target[0]).toBeCloseTo(3);
      expect(view.target[1]).toBeCloseTo(flat?0:19);
      const old=view.distance;
      canvas.dispatchEvent(pointer('pointerdown',1,395,true));
      canvas.dispatchEvent(pointer('pointerdown',2,560,true));
      events.dispatchEvent(pointer('pointermove',2,584,true));
      events.dispatchEvent(pointer('pointerup',2,584,true));
      events.dispatchEvent(pointer('pointerup',1,395,true));
      view.update(.03);
      expect(view.follow.id).toBe('army');
      expect(view.distance).toBeLessThan(old);
      const manual=view.distance;
      view.follow.observe({...point,distance:78});
      view.update(.03);
      expect(view.distance).toBeCloseTo(manual);
      canvas.dispatchEvent(pointer('pointerdown',3,401));
      events.dispatchEvent(pointer('pointermove',3,473));
      events.dispatchEvent(pointer('pointerup',3,473));
      expect(released).toHaveBeenCalledOnce();
      expect(view.follow.id).toBeUndefined();
      view.update(.1);
      expect(view.target[1]).toBeCloseTo(flat?0:3.65);
    } finally { view.detach();vi.unstubAllGlobals(); }
  });

  it('locks onto a live runway leg and ignores stale actors or offscreen hold cargo',()=>{
    const records=new Float32Array(32),poses=new Float32Array(24);
    records.set([50,51,123,14,1,1,130,.4,0,.129,0,.3,60,55,1,0]);
    records.set([70,70,123,3,1,1,0,.4,0,.97,0,.3,79,79,1,0],16);
    poses.set([SUPPORT.flight,1,1,0,4,.1,0,.2,16,.8,0,.1]);
    poses.set([SUPPORT.cargo,0,0,0],12);
    const frame={records,poses,at:400,synced:1};
    const target=cameraSubject(frame,records[25],1.5,point,()=>2,500);
    expect(target.x).toBe(55);
    expect(target.y).toBeCloseTo(11.16);
    expect(target.z).toBe(53);
    expect(target.slot).toBeCloseTo(.129);
    const expired=cameraSubject(frame,records[9],3,{x:2,z:5},()=>2,2400);
    expect(expired.slot).toBeUndefined();
    expect(expired.x).toBe(2);
  });
});
