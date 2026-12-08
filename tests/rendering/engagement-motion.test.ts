import { describe,expect,it } from 'vitest';
import { approachAmount, Fieldworks, fieldSlot, fitShoulder, isFoot } from '../../src/rendering/engagement-motion';
import { GroundMotion } from '../../src/rendering/ground-clearance';
import { buildArmyFormation } from '../../src/rendering/army-map-presentation';

describe('continuous campaign engagement',()=>{
  it('lets foot troops build while every vehicle family stays mobile',()=>{
    for(const id of ['infantry','militia','armored-car','armored-car-l4','medium-tank','light-tank','artillery']){
      const [unit]=buildArmyFormation([{typeId:id,count:1,health:1}]);
      expect(isFoot(unit.kind)).toBe(['infantry','militia'].includes(id));
      if(id==='armored-car-l4')expect(unit.kind).toBe(4);
    }
    expect(approachAmount(46)).toBe(0);
    expect(approachAmount(25)).toBeGreaterThan(approachAmount(33));
    expect(approachAmount(2)).toBe(1);
  });
  it('fans out in depth and folds a coastal slot back onto land',()=>{
    const slots=[0,1,2,3].map(i=>fieldSlot(i,0,.2));
    expect(new Set(slots.map(s=>s[1])).size).toBeGreaterThan(1);
    const p=fitShoulder({x:0,z:0},{x:12,z:0},1,x=>x<9?2:-1);
    expect(p.x+1).toBeLessThan(9);
  });
  it('continues from the interpolated position across a retreat and the map seam',()=>{
    const motion=new GroundMotion();
    const a=motion.follow('a',{x:98,z:0,heading:0},{x:3,z:0,heading:0},0,100,5,0,()=>true)!;
    const b=motion.follow('a',{x:0,z:0,heading:0},{x:85,z:0,heading:0},.23,100,5,0,()=>true)!;
    expect(b.start.x).toBeCloseTo((98+a.end.x)/2);
    expect(b.end.x).toBeLessThan(b.start.x);
  });
  it('plants cover in world space and drops it on loss of visibility',()=>{
    const works=new Fieldworks();
    const first=works.place('slot','army',{x:1,z:2},0,1);
    expect(works.place('slot','army',{x:8,z:12},2,2)).toBe(first);
    expect(first?.x).toBe(1);
    expect(works.collect(4,new Set(['army']),()=>true).count).toBe(1);
    expect(works.collect(4,new Set(),()=>true).count).toBe(0);
  });
});
