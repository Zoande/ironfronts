import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { vec3 } from 'gl-matrix';
import { foot, hand, sideName, ankleHeight } from '../../unit-art/collection/anatomy';
import { sides, plus, type V } from '../../unit-art/collection/sculpt';
import { collection, available, isAirframe } from '../../unit-art/collection/catalog';
import { carve } from '../../unit-art/collection/workshop';
import { decodeCampaignModel, proxySource } from '../../src/rendering/land-model';

const read = (id: string) => Uint8Array.from(readFileSync('public/models/campaign/'+id+'.glb.gz')).buffer;

describe('campaign delivery format',()=>{
  const roster=collection.filter(available);
  it('accepts raw or transparently decompressed responses and rejects a different design',async()=>{
    const bytes=read('armored-car');
    const decoded=Uint8Array.from(gunzipSync(new Uint8Array(bytes))).buffer;
    await expect(decodeCampaignModel(decoded,'armored-car-l3')).rejects.toThrow('Incorrect campaign asset');
    const car=await decodeCampaignModel(decoded,'armored-car');
    expect(car.joints).toContain('Axle.2');
  });
  for (const design of roster) it(design.id+' has matching local and streamed geometry, animation and sockets',async()=>{
    const streamed=await decodeCampaignModel(read(design.id),design.id);
    const simplified=carve(design,2);
    const proxy=proxySource(simplified);
    expect(streamed.metadata.sockets).toEqual(proxy.metadata.sockets);
    expect(streamed.metadata.stride).toEqual(proxy.metadata.stride);
    expect(streamed.joints).toEqual(proxy.joints);
    expect(streamed.lods).toHaveLength(3);
    const far=streamed.lods[2],low=proxy.lods[0];
    expect(Buffer.compare(Buffer.from(far.pos.buffer,far.pos.byteOffset,far.pos.byteLength),
      Buffer.from(low.pos.buffer,low.pos.byteOffset,low.pos.byteLength))).toBe(0);
    expect(far.indices.length).toBe(low.indices.length);
    for(const mesh of streamed.lods){
      expect(mesh.shade.some(n=>n<200)).toBe(true);
      expect(mesh.joints.every(j=>j<streamed.joints.length)).toBe(true);
      expect(mesh.indices.every(n=>n*3<mesh.pos.length)).toBe(true);
      expect(mesh.weights.every((n,i)=>n===(i%4===0?255:0))).toBe(true);
    }
    const { matrices, metadata }=streamed.palettes;
    expect(matrices.every(Number.isFinite)).toBe(true);
    expect(metadata[32]).toBe(streamed.joints.length);
    for(let i=0;i<32;i+=4) {
      expect(metadata[i+1]).toBeGreaterThan(0);
      expect((metadata[i]+metadata[i+1]+metadata[i+3])*16*metadata[32]).toBeLessThanOrEqual(matrices.length);
    }
    if(design.family==='infantry'||design.family==='militia') {
      let slip=0,dist=0,contact=0;
      for(let clip=0;clip<8;clip++) {
        const [start,frames]=metadata.subarray(clip*4,clip*4+2);
        for(let i=0;i<frames;i++) {
          const at=(joint:string,pt:V) => {
            const offset=((start+i)*metadata[32]+streamed.joints.indexOf(joint))*16;
            return vec3.transformMat4(vec3.create(),pt,matrices.subarray(offset,offset+16));
          };
          let floor=Infinity;
          for(const s of sides) {
            const side=sideName(s);
            const palm=hand(s);
            dist=Math.max(dist,vec3.distance(at('Forearm'+side,palm),at('Grip',palm)));
            if(clip!==1 && clip!==2) continue;
            const bottom=(z:number)=>at('Boot'+side,plus(foot(s),[0,-ankleHeight,z]));
            floor=Math.min(floor,bottom(.211)[1],bottom(-.083)[1]);
            const phase=((clip===2?1-i/frames:i/frames)+(s<0?.5:0))%1;
            if(phase>.14 && phase<.38) slip=Math.max(slip,
              Math.abs(bottom(0)[2]-(.263-phase)*streamed.metadata.stride));
          }
          if(Number.isFinite(floor)) contact=Math.max(contact,Math.abs(floor));
        }
      }
      expect(dist,design.id+' wrist separation').toBeLessThan(.0001);
      expect(contact,design.id+' floor contact').toBeLessThan(.0001);
      expect(slip,design.id+' planted stance').toBeLessThan(.0001);
    }
    const {family}=design;
    if(isAirframe(family)&&!design.packed) {
      const joints=streamed.joints;
      const frame=(clip:number,node:number,f=0)=>{
        const offset=((metadata[clip*4]+f)*metadata[32]+node)*16;
        return matrices.subarray(offset,offset+16);
      };
      const pilot=joints.indexOf('Airframe');
      const engines=joints.filter(name=>name?.startsWith('Propeller'));
      expect(engines.length).toBeGreaterThan(0);
      expect(frame(1,pilot)[1]).toBeGreaterThan(.45);
      expect(frame(2,pilot)[1]).toBeLessThan(-.45);
      for(const prop of engines) {
        const node=joints.indexOf(prop);
        const hub=simplified.bones[node].at;
        // A rotating prop must stay attached to the nacelle even when the
        // engine axis on the flight line is different from the one aloft.
        for(const clip of [0,1,2,4])for(let f=0;f<metadata[clip*4+1];f++) {
          const at=(joint:number)=>vec3.transformMat4(vec3.create(),hub,frame(clip,joint,f));
          expect(vec3.distance(at(pilot),at(node))).toBeLessThan(.0001);
        }
      }
      const gear=joints.filter(name=>name?.startsWith('Gear.'));
      expect(metadata[35]-metadata[34]).toBe(gear.length);
      expect(metadata[23]).toBe(1);
      const points=simplified.sockets;
      for(const wheel of ['Wheel.L','Wheel.R','Wheel.Tail']) {
        expect(points[wheel][1]).toBeCloseTo(0,5);
      }
      for(const joint of gear) {
        const node=joints.indexOf(joint);
        const pivot=simplified.bones[node].at;
        const p=points['Wheel.'+joint!.split('.').at(-1)];
        const at=vec3.transformMat4(vec3.create(),p,frame(5,node,metadata[21]));
        expect(vec3.distance(pivot,at)).toBeLessThan(.034);
      }
    }
    if(family==='destroyer'||family==='cruiser'||family==='battleship') {
      const mounts=streamed.palettes.extraMounts;
      expect(mounts.length).toBe({destroyer:1,cruiser:2,battleship:3}[family]);
      const points=[streamed.palettes.fireMuzzle,...mounts.map(m=>m.point)];
      const frame=metadata[12]+Math.round(metadata[13]*.14);
      for(const [i,point] of points.entries()) {
        const node=streamed.joints.indexOf('Muzzle'+(i||''));
        const rest=simplified.bones[node].at;
        const offset=(frame*metadata[32]+node)*16;
        const tip=vec3.transformMat4(vec3.create(),rest,matrices.subarray(offset,offset+16));
        expect(vec3.distance(tip,point as V)).toBeLessThan(.0001);
        expect(Math.abs(rest[2])-Math.abs(tip[2])).toBeGreaterThan(.012);
        if(i>0) expect(mounts[i-1].restYaw).toBe(rest[2]<0?Math.PI:0);
      }
    }
    if(simplified.sockets.Drawbar) {
      // Check the physical hitch in the baked animation, not just the two
      // coordinates advertised in the metadata.
      const id=(part:string)=>streamed.joints.indexOf(part);
      const center=(part:string)=>simplified.bones[id(part)].at;
      const at=(part:string,p:V,frame:number)=>{
        const offset=(frame*metadata[32]+id(part))*16;
        return vec3.transformMat4(vec3.create(),p,matrices.subarray(offset,offset+16));
      };
      for(const clip of [1,2,7]) for(let i=0;i<metadata[clip*4+1];i++) {
        const frame=metadata[clip*4]+i;
        const eye=at('Drawbar',plus(center('Carriage'),[0,.542,1.769]),frame);
        const pin=at('Hauler',plus(center('Hauler'),[0,.542,-1.746]),frame);
        expect(vec3.distance(eye,pin)).toBeLessThan(.0001);
      }
      for(let i=0;i<metadata[21];i++) {
        const cab=at('Hauler',center('Hauler'),metadata[20]+i);
        const rig=at('Carriage',center('Carriage'),metadata[20]+i);
        // Let the front clear by at least the two half lengths until the
        // centres are separated by a full cab and platform half width.
        expect(Math.abs(cab[0]-rig[0])>2.33 || cab[2]-rig[2]>3.22).toBe(true);
      }
    }
    const belt=simplified.belt;
    if(belt) {
      expect(metadata[35]-metadata[34]).toBe(belt.links);
      for(const clip of [1,2,7]) {
        const [start,frames,,extra]=metadata.subarray(clip*4,clip*4+4);
        const delta=belt.advance*(clip===2?-1:1);
        expect(extra).toBe(1);
        let err=0;
        for(let i=0;i<belt.links;i++){
          const joint=metadata[34]+i;
          const bind=belt.sample(i);
          expect(streamed.joints[joint]).toBe('Link.'+i);
          for(let frame=0;frame<=frames;frame++){
            const offset=((start+frame)*metadata[32]+joint)*16;
            const matrix=matrices.subarray(offset,offset+16);
            const actual=vec3.transformMat4(vec3.create(),bind.point,matrix);
            const goal=belt.sample(i+delta*frame/frames);
            err=Math.max(err,vec3.distance(actual,goal.point),
              Math.abs(matrix[5]-Math.cos(goal.pitch-bind.pitch)),Math.abs(matrix[6]-Math.sin(goal.pitch-bind.pitch)));
          }
        }
        expect(err,design.id+' link motion').toBeLessThan(.0001);
      }
    }
  });
});
