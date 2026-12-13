import { levelCounts } from '../../../unit-art/collection/catalog.ts';

/** Calibrate tiny marks against real terrain. Deliberately include a hidden
 * contact alongside mixed, clustered, delayed and selected stacks. */
export function sampleCounters(renderer, visualKindForUnit, [cx,cz], spacing=101) {
  const designs = [...Object.keys(levelCounts),'airplane-truck'];
  const records = new Float32Array(24*28);
  const picks=[];
  const counts = [1,8,98,76,45,11,101,236,4,0,9,65,112,3,7,9,31,42];
  const colors = [0x318bd8,0xda4541,0x259c6a,0xd78c36,0x868c97,0x398aa6];
  for(let i=0;i<24;i++) {
    const row = Math.floor(i/6), col = i%6;
    const x = cx+(col-2.5)*spacing*1.25, z = cz+(row-1.5)*spacing;
    const hidden = i===19;
    const flags = [0,16,16,16,16,0][col]
      | (i===17 || i===20 ? 8 : i===21 ? 4 : i===7 ? 2 : i>=22 ? 1 : 0);
    const list = hidden ? [] : i<18 ? [i] : i===22 ? [2,0,12] : i===23 ? [5,3,0,1,7,2] : [i-17,5];
    const values = list.map((k,j) => i<18 ? counts[k]||10 : [212,55,43,30,7,1][j]);
    records.set([x,z,colors[col],hidden?2:1,values.reduce((n,v)=>n+v,0),hidden?0:1-.148*col,flags,list.length],28*i);
    records.set(values,28*i+8);
    records.set(list.map(k=>visualKindForUnit(designs[k])),28*i+16);
    records.set([x,z,0,0],28*i+24);
    picks.push({id:'counter-'+i,x,z,targetX:x,targetZ:z,remainingMs:0,
      counter:{selected:!!(flags&1),contact:hidden,rows:list.length,firstModel:0,modelCount:0}});
  }
  renderer.setArmyMarkers(records,24,picks,new Float32Array(),0);
}
