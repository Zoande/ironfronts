import { mat4 } from 'gl-matrix';
import type { Design } from './catalog';
import { animate } from './motion';
import { sub, type Carving, type V } from './sculpt';
import { surface } from './streams';
import { ambient } from './occlusion';

interface Node {
  name: string;
  children?: number[];
  translation?: V;
  mesh?: number;
  skin?: number;
}

const float = 5126, u8 = 5121, u16 = 5123, u32 = 5125;
const vertex = 34962, element = 34963;
type Channel = 'SCALAR'|'VEC2'|'VEC3'|'VEC4'|'MAT4';
const components = { SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16 };
const padded = (n: number) => (n+3)&~3;

class Binary {
  parts: Uint8Array[] = [];
  length=0;
  views: {buffer:number;byteOffset:number;byteLength:number;target?:number}[]=[];
  accessors: {bufferView:number;componentType:number;type:string;normalized?:boolean;min?:number[];max?:number[];count:number}[]=[];
  add(type:Channel, data: Float32Array|Uint8Array|Uint16Array|Uint32Array, target?: number, normalized?:boolean,
    min?: number[], max?:number[]) {
    const componentType = data instanceof Float32Array ? float : data instanceof Uint16Array ? u16 :
      data instanceof Uint32Array ? u32 : u8;
    const bufferView = this.views.length;
    this.views.push({buffer:0,byteOffset:this.length,byteLength:data.byteLength,target});
    this.parts.push(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
    this.length+=padded(data.byteLength);
    this.accessors.push({bufferView,componentType,type,normalized,min,max,count:data.length/components[type]});
    return this.accessors.length-1;
  }
  write(json:unknown): Uint8Array {
    const header = new TextEncoder().encode(JSON.stringify(json));
    const offset=20+padded(header.length);
    const bytes=new Uint8Array(offset+8+this.length);
    const view=new DataView(bytes.buffer);
    for(const [i,n] of [0x46546c67,2,bytes.length,padded(header.length),0x4e4f534a].entries())
      view.setUint32(i*4,n,true);
    bytes.set(header,20);
    bytes.fill(32,20+header.length,offset);
    view.setUint32(offset,this.length,true);
    view.setUint32(offset+4,0x004e4942,true);
    this.parts.forEach((value,i)=>bytes.set(value,offset+8+this.views[i].byteOffset));
    return bytes;
  }
}

/** Each of the three named scenes contains one independently editable
 * mesh. All scenes share one armature, actions and a PBR material. */
export function glb(design: Design, lods: Carving[]) {
  const binary=new Binary();
  const body=lods[0];
  const {bones}=body;
  const nodes: Node[]=bones.map(({name,at,parent},i)=>{
    const children=bones.flatMap((b,j)=>b.parent===i?[j]:[]);
    return {name,translation:parent===-1?at:sub(at,bones[parent].at),children:children.length?children:undefined};
  });
  const bind = new Float32Array(bones.length*16);
  bones.forEach(({at},i)=>bind.set(mat4.fromTranslation(mat4.create(),[-at[0],-at[1],-at[2]]),16*i));
  const skins=[{name:design.id+' rig',skeleton:0,joints:bones.map((_,i)=>i),inverseBindMatrices:binary.add('MAT4',bind)}];
  const meshes=lods.map((model,lod)=>{
    const s=surface(model,ambient(model,lod===0?24:12,lod===0?412:224));
    const attributes={
      POSITION:binary.add('VEC3',s.pos,vertex,undefined,s.min,s.max),
      NORMAL:binary.add('VEC3',s.norm,vertex),
      TEXCOORD_0:binary.add('VEC2',s.uv,vertex,true),
      COLOR_0:binary.add('VEC4',s.shade,vertex,true),
      JOINTS_0:binary.add('VEC4',s.joints,vertex),
      WEIGHTS_0:binary.add('VEC4',s.weights,vertex,true),
    };
    const name=design.id+' · LOD '+lod;
    nodes.push({name,mesh:lod,skin:0});
    return {name,primitives:[{attributes,indices:binary.add('SCALAR',s.indices,element),material:0}]};
  });
  const inputs=new Map<string,number>();
  const animations=animate(body,design).map(take=>{
    const samplers=take.tracks.map(({times,values,path})=>{
      const key=times.join(',');
      let input=inputs.get(key);
      if(input===undefined) {
        const f=Float32Array.from(times);
        input=binary.add('SCALAR',f,undefined,undefined,[f[0]],[f[f.length-1]]);
        inputs.set(key,input);
      }
      return { input,output:binary.add(path==='rotation'?'VEC4':'VEC3',Float32Array.from(values)) };
    });
    const channels=take.tracks.map(({node,path},sampler)=>({sampler,target:{node,path}}));
    return {name:take.name,samplers,channels};
  });
  return binary.write({
    asset:{version:'2.0',generator:'Ironfronts campaign miniature workshop'},
    scene:0,scenes:lods.map((_,i)=>({name:meshes[i].name,nodes:[0,bones.length+i]})),
    buffers:[{byteLength:binary.length}],bufferViews:binary.views,accessors:binary.accessors,
    images:[{uri:'enamel.png'},{uri:'finish.png'}], textures:[{source:0},{source:1}],
    materials:[{name:'Campaign enamels',pbrMetallicRoughness:{
      baseColorTexture:{index:0},metallicRoughnessTexture:{index:1}}}],
    nodes,skins,meshes,animations,
    extras:{id:design.id,stride:body.stride,scale:1,sockets:body.sockets,
      muzzle:bones.find(b=>b.name==='Muzzle')?.at ?? [0,1,1]},
  });
}
