import { mat4, quat, vec3, type ReadonlyVec3 } from 'gl-matrix';
import { afloat, type Design } from '../../unit-art/collection/catalog';
import type { Carving } from '../../unit-art/collection/sculpt';
import { surface } from '../../unit-art/collection/streams';
import { align4 } from './gpu-utils';
import { TROOP_MODEL_SCALE } from '../shaders/land-animation-constants';

const GLB_JSON = 0x4e4f534a;
const GLB_BINARY = 0x004e4942;
const ANIMATION_FPS = 30;
export const LAND_CLIPS = ['Idle', 'Walk', 'Reverse', 'Fire', 'Reload', 'Deploy', 'Death', 'Run'] as const;

type AnimationPath = 'translation' | 'rotation' | 'scale';
interface GltfAccessor { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; }
interface GltfBufferView { byteOffset?: number; byteLength: number; byteStride?: number; }
interface GltfNode {
  name?: string; children?: number[]; mesh?: number; skin?: number;
  translation?: [number, number, number]; rotation?: [number, number, number, number]; scale?: [number, number, number];
}
interface GltfAnimation {
  name?: string;
  samplers: Array<{ input: number; output: number; interpolation?: string }>;
  channels: Array<{ sampler: number; target: { node: number; path: AnimationPath } }>;
}
interface GltfDocument {
  extras?: LandMetadata & { id: string };
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  nodes: GltfNode[];
  meshes: Array<{ primitives: Array<{ attributes: Record<string, number>; indices: number }> }>;
  skins: Array<{ inverseBindMatrices: number; joints: number[] }>;
  animations: GltfAnimation[];
}

interface ParsedGlb { json: GltfDocument; binary: ArrayBuffer; }
interface Track {
  node: number;
  path: AnimationPath;
  times: Float32Array;
  values: Float32Array;
  components: number;
  interpolation: 'LINEAR' | 'STEP';
}
interface Clip { name: string; start: number; duration: number; tracks: Track[]; }

export interface ExtraMount {pivot:number[];point:number[];turret:number;gun:number;restYaw:number}

export interface LandModel {
  dispose(): void;
  readonly lods: readonly LandMesh[];
  readonly bytes: number;
  readonly hullRadius?: number;
  readonly resources: GPUBindGroup;
  readonly metadata: LandMetadata;
  readonly extraMounts:readonly ExtraMount[];
  readonly fireMuzzle: readonly number[];
  readonly turretPivot: readonly number[];
}

export interface LandMetadata { scale: number; stride: number; muzzle: [number, number, number]; sockets?: Record<string, [number,number,number]>; }
export interface LandMesh {
  readonly positions: GPUBuffer;
  readonly normals: GPUBuffer;
  readonly texcoords: GPUBuffer;
  readonly joints: GPUBuffer;
  readonly weights: GPUBuffer;
  readonly shade: GPUBuffer;
  readonly indices: GPUBuffer;
  readonly indexCount: number;
  readonly indexFormat: GPUIndexFormat;
}

function parseGlb(bytes: ArrayBuffer): ParsedGlb {
  const view = new DataView(bytes);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
    throw new Error('Land asset is not a glTF 2.0 binary');
  }
  let json: GltfDocument | undefined;
  let binary: ArrayBuffer | undefined;
  for (let offset = 12; offset < bytes.byteLength;) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (type === GLB_JSON) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, offset + 8, length))) as GltfDocument;
    } else if (type === GLB_BINARY) {
      binary = bytes.slice(offset + 8, offset + 8 + length);
    }
    offset += 8 + length;
  }
  if (!json || !binary) throw new Error('Infantry GLB is missing its JSON or binary data');
  return { json, binary };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

function readAccessor(glb: ParsedGlb, index: number): Float32Array {
  const accessor = glb.json.accessors[index];
  const bufferView = glb.json.bufferViews[accessor.bufferView];
  const components = COMPONENTS[accessor.type];
  const componentBytes = COMPONENT_BYTES[accessor.componentType];
  if (!components || !componentBytes) throw new Error(`Unsupported land accessor ${accessor.type}/${accessor.componentType}`);
  const stride = bufferView.byteStride ?? components * componentBytes;
  const start = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  if (accessor.componentType === 5126 && stride === components * 4 && start % 4 === 0)
    return new Float32Array(glb.binary, start, accessor.count * components);
  const source = new DataView(glb.binary);
  const result = new Float32Array(accessor.count * components);
  const read = accessor.componentType === 5126 ? (offset: number) => source.getFloat32(offset, true)
    : accessor.componentType === 5125 ? (offset: number) => source.getUint32(offset, true)
      : accessor.componentType === 5123 ? (offset: number) => source.getUint16(offset, true)
        : accessor.componentType === 5122 ? (offset: number) => source.getInt16(offset, true)
          : accessor.componentType === 5121 ? (offset: number) => source.getUint8(offset)
            : (offset: number) => source.getInt8(offset);
  for (let item = 0; item < accessor.count; item += 1) {
    for (let component = 0; component < components; component += 1) {
      result[item * components + component] = read(start + item * stride + component * componentBytes);
    }
  }
  return result;
}

function readUint8Accessor(glb: ParsedGlb, index: number): Uint8Array {
  const values = readAccessor(glb, index);
  return Uint8Array.from(values);
}

function readIndices(glb: ParsedGlb, index: number): Uint16Array | Uint32Array {
  return glb.json.accessors[index].componentType === 5125
    ? Uint32Array.from(readAccessor(glb, index)) : Uint16Array.from(readAccessor(glb, index));
}

function uploadBuffer(device: GPUDevice, label: string, data: ArrayBufferView, usage: GPUBufferUsageFlags): GPUBuffer {
  const paddedLength = align4(data.byteLength);
  const buffer = device.createBuffer({ label, size: paddedLength, usage: usage | GPUBufferUsage.COPY_DST });
  if (paddedLength === data.byteLength) {
    device.queue.writeBuffer(buffer, 0, data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
  } else {
    // WebGPU queue writes must be 4-byte sized even when a valid uint16 index
    // stream naturally ends on a 2-byte boundary.
    const padded = new Uint8Array(paddedLength);
    padded.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    device.queue.writeBuffer(buffer, 0, padded);
  }
  return buffer;
}

function animationClip(glb: ParsedGlb, name: string): Clip {
  const animation = glb.json.animations.find((candidate) => candidate.name === name);
  if (!animation) throw new Error(`Land asset is missing ${name}`);
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  const tracks = animation.channels.map((channel): Track => {
    const sampler = animation.samplers[channel.sampler];
    const interpolation = sampler.interpolation ?? 'LINEAR';
    if (interpolation !== 'LINEAR' && interpolation !== 'STEP') {
      throw new Error(`${name} uses unsupported ${interpolation} interpolation`);
    }
    const times = readAccessor(glb, sampler.input);
    const values = readAccessor(glb, sampler.output);
    start = Math.min(start, times[0]);
    end = Math.max(end, times[times.length - 1]);
    return {
      node: channel.target.node,
      path: channel.target.path,
      times,
      values,
      components: channel.target.path === 'rotation' ? 4 : 3,
      interpolation,
    };
  });
  return { name, start, duration: Math.max(1 / ANIMATION_FPS, end - start), tracks };
}

function sampleTrack(track: Track, time: number, target: vec3 | quat): void {
  let upper = 1;
  while (upper < track.times.length && track.times[upper] <= time) upper += 1;
  const right = Math.min(track.times.length - 1, upper);
  const left = Math.max(0, right - 1);
  const span = track.times[right] - track.times[left];
  const blend = track.interpolation === 'STEP' ? 0
    : span > 0 ? Math.max(0, Math.min(1, (time - track.times[left]) / span)) : 0;
  const a = left * track.components;
  const b = right * track.components;
  if (track.path === 'rotation') {
    quat.slerp(target as quat, track.values.subarray(a,a+4), track.values.subarray(b,b+4), blend);
  } else {
    for (let component = 0; component < track.components; component += 1) {
      target[component] = track.values[a + component] * (1 - blend) + track.values[b + component] * blend;
    }
  }
}

function bakePalettes(glb: ParsedGlb, authoredMuzzle: readonly number[]): { matrices: Float32Array; metadata: Uint32Array; fireMuzzle: number[]; turretPivot: number[];extraMounts:ExtraMount[] } {
  const skin = glb.json.skins[0];
  const jointCount = skin.joints.length;
  const inverseBindValues = readAccessor(glb, skin.inverseBindMatrices);
  const inverseBind = Array.from({ length: jointCount }, (_, index) => {
    const result = mat4.create();
    for (let component = 0; component < 16; component += 1) {
      result[component] = inverseBindValues[index * 16 + component];
    }
    return result;
  });
  const parent = new Int32Array(glb.json.nodes.length).fill(-1);
  glb.json.nodes.forEach((node, nodeIndex) => node.children?.forEach((child) => { parent[child] = nodeIndex; }));
  const meshNode = glb.json.nodes.findIndex((node) => node.mesh !== undefined && node.skin !== undefined);
  if (meshNode < 0) throw new Error('Land asset has no skinned mesh node');
  const flight = glb.json.animations.some(action => action.name === 'Cruise');
  const wheels = glb.json.animations.some(action => action.name === 'Retract');
  const clips = flight ? ['Cruise','BankLeft','BankRight','Cruise',wheels?'Taxi':'Cruise',
    wheels?'Retract':'Cruise','Cruise','Cruise'] : LAND_CLIPS;
  // Only moving track shoes or retractable wheels need a separate blend.
  const part=flight?'Gear.':'Link.';
  const firstLink=skin.joints.findIndex(id=>glb.json.nodes[id].name?.startsWith(part));
  const firstOther=firstLink<0?-1:skin.joints.findIndex((id,i)=>i>firstLink&&!glb.json.nodes[id].name?.startsWith(part));
  const states = clips.map((name) => {
    const candidates = name === 'Reverse' ? ['Retreat','Reverse'] : name === 'Run' ? ['Run','HurriedWalk'] : [name];
    const available = candidates.find(n => glb.json.animations.some(a => a.name === n));
    const clip = animationClip(glb, available ?? 'Idle');
    // One animation cycle advances an integer number of shoes. The final
    // geometry repeats but a given shoe now occupies a different place.
    // Preserve the terminal sample for interpolation across that last step.
    const extra = name==='Retract'||(firstLink>=0 && ['Walk','Reverse','Run'].includes(name)) ? 1 : 0;
    return { clip, frames: Math.max(1, Math.ceil(clip.duration * ANIMATION_FPS)), extra };
  });
  // Fallback states share their sampled clip on the GPU, including the static airfield.
  const unique = new Map(states.map(state => [state.clip.name, state.frames + state.extra]));
  const totalFrames = [...unique.values()].reduce((sum, frames) => sum + frames, 0);
  const clipOffsets = new Map<string,number>();
  const matrices = new Float32Array(totalFrames * jointCount * 16);
  const metadata = new Uint32Array(36);
  const translations = glb.json.nodes.map((node) => vec3.fromValues(...(node.translation ?? [0, 0, 0])));
  const rotations = glb.json.nodes.map((node) => quat.fromValues(...(node.rotation ?? [0, 0, 0, 1])));
  const scales = glb.json.nodes.map((node) => vec3.fromValues(...(node.scale ?? [1, 1, 1])));
  const baseTranslations = translations.map((value) => vec3.clone(value));
  const baseRotations = rotations.map((value) => quat.clone(value));
  const baseScales = scales.map((value) => vec3.clone(value));
  const local = glb.json.nodes.map(() => mat4.create());
  const global = glb.json.nodes.map(() => mat4.create());
  const resolved = new Uint8Array(glb.json.nodes.length);
  const paletteMatrix = mat4.create();
  let frameOffset = 0;
  const muzzleNode = glb.json.nodes.findIndex((node) => node.name === 'Muzzle');
  const fireMuzzle = [...authoredMuzzle];
  const turretPivot=[0,0,0];
  const turretNode=glb.json.nodes.findIndex(node=>node.name==='Turret');
  const mountNodes=[1,2,3].map(n=>['Turret','Gun','Muzzle'].map(b=>glb.json.nodes.findIndex(node=>node.name===b+n)))
    .filter(nodes=>nodes.every(id=>id>=0));
  const extraMounts:ExtraMount[]=mountNodes.map(([t,g])=>({pivot:[],point:[],turret:skin.joints.indexOf(t),gun:skin.joints.indexOf(g),restYaw:0}));


  const resolveGlobal = (node: number): mat4 => {
    if (resolved[node]) return global[node];
    const ancestor = parent[node];
    if (ancestor >= 0) mat4.multiply(global[node], resolveGlobal(ancestor), local[node]);
    else mat4.copy(global[node], local[node]);
    resolved[node] = 1;
    return global[node];
  };

  for (let stateIndex = 0; stateIndex < states.length; stateIndex += 1) {
    const state = states[stateIndex];
    const cached = clipOffsets.get(state.clip.name);
    metadata[stateIndex * 4] = cached ?? frameOffset;
    metadata[stateIndex * 4 + 1] = state.frames;
    metadata[stateIndex * 4 + 2] = ANIMATION_FPS;
    metadata[stateIndex * 4 + 3] = state.extra;
    if (cached !== undefined) continue;
    clipOffsets.set(state.clip.name, frameOffset);
    for (let frame = 0; frame < state.frames+state.extra; frame += 1) {
      translations.forEach((value, index) => vec3.copy(value, baseTranslations[index] as ReadonlyVec3));
      rotations.forEach((value, index) => quat.copy(value, baseRotations[index]));
      scales.forEach((value, index) => vec3.copy(value, baseScales[index] as ReadonlyVec3));
      const time = state.clip.start + (state.frames === 1 ? 0 : frame / ANIMATION_FPS);
      for (const track of state.clip.tracks) {
        const target = track.path === 'translation' ? translations[track.node]
          : track.path === 'rotation' ? rotations[track.node] : scales[track.node];
        sampleTrack(track, time, target);
        // The map owns horizontal movement; rigs retain only vertical root motion.
        if (track.node === skin.joints[0] && track.path === 'translation') {
          target[0] = track.values[0];
          target[2] = track.values[2];
        }
      }
      glb.json.nodes.forEach((_, index) => mat4.fromRotationTranslationScale(local[index], rotations[index], translations[index], scales[index]));
      resolved.fill(0);
      glb.json.nodes.forEach((_, index) => resolveGlobal(index));
      for (let joint = 0; joint < jointCount; joint += 1) {
        // glTF inverse binds and exported mesh positions share global armature space.
        mat4.multiply(paletteMatrix, global[skin.joints[joint]], inverseBind[joint]);
        matrices.set(paletteMatrix, (frameOffset * jointCount + joint) * 16);
      }
      if(stateIndex===0 && frame===0){
        mountNodes.forEach(([t,,m],index)=>{
          const mount=extraMounts[index],base=global[t],tip=global[m];
          mount.pivot=[base[12],base[13],base[14]];
          mount.restYaw=tip[14]<base[14]?Math.PI:0;
        });
      }
      if(stateIndex===0 && frame===0 && turretNode>=0){const pivot=global[turretNode];turretPivot.splice(0,3,pivot[12],pivot[13],pivot[14]);}
      if (stateIndex === 3 && frame === Math.round(state.frames * .14) && muzzleNode >= 0) {
        mountNodes.forEach(([,,m],index)=>{
          const tip=global[m];
          extraMounts[index].point=[tip[12],tip[13],tip[14]];
        });
        const socket = global[muzzleNode];
        fireMuzzle.splice(0, 3, socket[12], socket[13], socket[14]);
      }
      frameOffset += 1;
    }
  }
  metadata[32] = jointCount;
  if(firstLink>=0) {
    metadata[34] = firstLink;
    metadata[35] = firstOther<0?jointCount:firstOther;
  }
  return { matrices, metadata, fireMuzzle, turretPivot, extraMounts };
}

/** One resident atlas set per GPU device, shared by every family and LOD. */
const atlasCache = new WeakMap<GPUDevice, Map<string,Promise<GPUTexture[]>>>();
async function sharedAtlas(device: GPUDevice, family:string): Promise<GPUTexture[]> {
  const palette=family==='campaign'||family==='infantry'||family==='militia'||family==='naval-bomber'?family:'land';
  let cache=atlasCache.get(device);
  if(!cache){cache=new Map();atlasCache.set(device,cache);}
  let pending=cache.get(palette);
  if (!pending) {
    pending = (async () => {
      const names=palette==='campaign'?['enamel','finish','grain']:palette==='land'?['land-basecolor','land-orm','land-normal']:[palette+'-color'];
      const bitmaps = await Promise.all(names.map(async (name) => {
        const response = await fetch(`/models/${palette==='campaign'?'campaign':'land'}/${name}.png`);
        if (!response.ok) throw new Error(`Land ${name} atlas: ${response.status}`);
        return createImageBitmap(await response.blob(),{colorSpaceConversion:'none'});
      }));
      const {width,height}=bitmaps[0];
      const levels=palette==='campaign'?4:1+Math.floor(Math.log2(Math.max(width,height)));
      // One sampled-texture binding, including on adapters with the baseline limit of 16.
      const texture=device.createTexture({label:'shared land material array',size:[width,height,bitmaps.length],
        mipLevelCount:levels,format:'rgba8unorm',
        usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
      for(let layer=0;layer<bitmaps.length;layer++) {
        const bitmap=bitmaps[layer];
        for(let level=0;level<levels;level++) {
          const w=Math.max(1,width>>level),h=Math.max(1,height>>level);
          const mip=level===0 && bitmap.width===w && bitmap.height===h?bitmap:await createImageBitmap(bitmap,{resizeWidth:w,resizeHeight:h,resizeQuality:'high',colorSpaceConversion:'none'});
          device.queue.copyExternalImageToTexture({source:mip},{texture,mipLevel:level,origin:[0,0,layer]},[w,h]);
          if(mip!==bitmap)mip.close();
        }
        bitmap.close();
      }
      return [texture];
    })();
    cache.set(palette,pending);
    pending.catch(() => cache.delete(palette));
  }
  return pending;
}


type MeshSource = Pick<ReturnType<typeof surface>, 'pos'|'norm'|'indices'|'uv'|'joints'|'weights'|'shade'>;
export interface ActorSource {
  joints: (string|undefined)[];
  lods: MeshSource[];
  palettes: ReturnType<typeof bakePalettes>;
  metadata: LandMetadata;
}
export async function loadLandModel(
  device: GPUDevice, layout: GPUBindGroupLayout, family: string, meshDirectory = '/models/land',
): Promise<LandModel> {
  const [glbs, textures, authoredMetadata] = await Promise.all([
    Promise.all([0, 1, 2].map(async (lod) => {
      const response = await fetch(`${meshDirectory}/${family}-lod${lod}.glb`);
      if (!response.ok) throw new Error(`Land ${family} LOD ${lod}: ${response.status}`);
      return parseGlb(await response.arrayBuffer());
    })),
    sharedAtlas(device,family),
    fetch(`/models/land/${family}.json`).then(async (response): Promise<LandMetadata> => {
      if (!response.ok) throw new Error(`Missing ${family} metadata`);
      return response.json();
    }),
  ]);
  const naval = ['transport', 'battleship', 'destroyer', 'submarine', 'cruiser'].includes(family);
  const metadata = { ...authoredMetadata, scale: authoredMetadata.scale * (naval ? 1 : TROOP_MODEL_SCALE) };
  const palettes = bakePalettes(glbs[0], metadata.muzzle);
  const joints=glbs[0].json.skins[0].joints.map(index=>glbs[0].json.nodes[index].name);
  const lods = glbs.map((glb): MeshSource => {
    const primitive = glb.json.meshes[0]?.primitives[0];
    if (!primitive) throw new Error(`${family} contains no mesh`);
    const indices = readIndices(glb, primitive.indices);
    const positions = readAccessor(glb, primitive.attributes.POSITION);
    const vertexJoints=readUint8Accessor(glb,primitive.attributes.JOINTS_0);
    const remap=glb.json.skins[0].joints.map(node=>joints.indexOf(glb.json.nodes[node].name));
    for(let i=0;i<vertexJoints.length;i++){
      const index=remap[vertexJoints[i]];
      if(index<0)throw new Error(family+' has a vertex with no near palette joint');
      vertexJoints[i]=index;
    }

    return { pos:positions,norm:readAccessor(glb,primitive.attributes.NORMAL),indices,
      uv:Uint16Array.from(readAccessor(glb,primitive.attributes.TEXCOORD_0),u=>Math.round(Math.min(1,Math.max(0,u))*65535)),
      joints:vertexJoints,weights:Uint8Array.from(readAccessor(glb, primitive.attributes.WEIGHTS_0),w=>Math.round(w*255)),
      shade:new Uint8Array(vertexJoints.length).fill(255) };
  });
  return uploadModel(device,layout,textures[0],family,naval,false,{joints,lods,palettes,metadata});
}


function uploadModel(device: GPUDevice, layout: GPUBindGroupLayout, texture: GPUTexture,
  family: string, naval: boolean, campaign: boolean, source: ActorSource): LandModel {
  const { palettes,metadata,joints }=source;
  const params = new ArrayBuffer(272);
  new Uint32Array(params).set(palettes.metadata);
  new Uint32Array(params)[33] = campaign ? 1 : 0;
  new Float32Array(params).set([metadata.scale,metadata.stride,joints.indexOf('Turret'),joints.indexOf('Gun')],36);
  new Float32Array(params).set([...palettes.turretPivot,Math.max(joints.indexOf('Hauler'),joints.indexOf('Undercarriage'))],40);
  const mountParams=new Float32Array(params,176);
  mountParams.fill(-1);
  palettes.extraMounts.forEach((mount,i)=>mountParams.set([...mount.pivot,mount.restYaw,mount.turret,mount.gun,i+1,0],i*8));
  const animation = uploadBuffer(device, family + ' animation', palettes.matrices, GPUBufferUsage.STORAGE);
  const parameters = uploadBuffer(device, family + ' parameters', new Uint8Array(params), GPUBufferUsage.UNIFORM);
  const resources = device.createBindGroup({ label: `${family} shared resources`, layout, entries: [
    { binding: 0, resource: { buffer: animation } },
    { binding: 1, resource: { buffer: parameters } },
    { binding: 2, resource: texture.createView({ dimension: '2d-array' }) },
    { binding: 3, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 4 }) },
  ] });

  let hullRadiusSquared=0;
  const lods = source.lods.map((mesh):LandMesh=>{
    const { indices,pos }=mesh;
    if(naval) for(let i=0;i<pos.length;i+=3) {
      hullRadiusSquared = Math.max(hullRadiusSquared,pos[i]**2+pos[i+2]**2);
    }
    const vertex=(name:string,data:ArrayBufferView)=>uploadBuffer(device,family+' '+name,data,GPUBufferUsage.VERTEX);
    return {
      positions:vertex('positions',pos),normals:vertex('normals',mesh.norm),texcoords:vertex('UV',mesh.uv),
      joints:vertex('joints',mesh.joints),weights:vertex('weights',mesh.weights),shade:vertex('skylight',mesh.shade),
      indices:uploadBuffer(device,family+' indices',indices,GPUBufferUsage.INDEX),
      indexCount:indices.length,indexFormat:indices instanceof Uint32Array ? 'uint32':'uint16',
    };
  });
  // Allow for turret movement and the slight roll and pitch at sea.
  const hullRadius = naval ? Math.sqrt(hullRadiusSquared) * metadata.scale + 1 : undefined;
  const dispose = () => {
    for (const mesh of lods) {
      for (const buffer of [mesh.positions, mesh.normals, mesh.texcoords, mesh.joints, mesh.weights, mesh.shade, mesh.indices]) buffer.destroy();
    }
    animation.destroy();
    parameters.destroy();
  };
  const bytes = animation.size + parameters.size + lods.reduce((sum,m) => sum + m.positions.size + m.normals.size
    + m.texcoords.size + m.joints.size + m.weights.size + m.shade.size + m.indices.size,0);
  return { dispose, bytes, lods, resources, metadata, hullRadius, extraMounts:palettes.extraMounts, fireMuzzle: palettes.fireMuzzle, turretPivot: palettes.turretPivot };
}

export async function loadLandEffects(device: GPUDevice, layout: GPUBindGroupLayout): Promise<GPUBindGroup> {
  const response = await fetch('/models/land/land-effects.png');
  if (!response.ok) throw new Error(`Land effect atlas: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const texture = device.createTexture({ label: 'original land effects flipbook', size: [bitmap.width, bitmap.height],
    format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
  device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [bitmap.width, bitmap.height]);
  bitmap.close();
  return device.createBindGroup({ layout, entries: [
    { binding: 0, resource: texture.createView() },
    { binding: 1, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) },
  ] });
}

/** Accept the bare GLB as well as a raw gzip object. Some static hosts
 * transparently apply Content-Encoding to files with a .gz suffix. */
export async function decodeCampaignModel(bytes: ArrayBuffer, id: string): Promise<ActorSource> {
  const magic = new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
  if (magic[0]===31 && magic[1]===139) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = await new Response(stream).arrayBuffer();
  }
  const glb=parseGlb(bytes);
  const {json,binary}=glb;
  const metadata=json.extras;
  if (!metadata || metadata.id!==id || json.meshes.length!==3 || !metadata.scale || !metadata.stride)
    throw Error('Incorrect campaign asset for '+id);
  const joints=json.skins[0].joints.map(index=>json.nodes[index].name);
  if (!joints.length || joints.length>255) throw Error('Invalid skeleton for '+id);
  function packed<T extends Uint8Array|Uint16Array|Uint32Array|Float32Array>(accessor: number,
    make: new(data:ArrayBuffer,offset:number,length:number)=>T, componentType:number, type:string): T {
    const record=json.accessors[accessor];
    const view=json.bufferViews[record.bufferView];
    if (record.componentType!==componentType || record.type!==type || view.byteStride ||
      record.count*COMPONENTS[type]*COMPONENT_BYTES[componentType]>view.byteLength)
      throw Error('Invalid campaign vertex stream for '+id);
    return new make(binary,(view.byteOffset??0)+(record.byteOffset??0),record.count*COMPONENTS[type]);
  }
  const lods=json.meshes.map((mesh):MeshSource=>{
    const {attributes:a,indices}=mesh.primitives[0];
    const source={
      pos:packed(a.POSITION,Float32Array,5126,'VEC3'),norm:packed(a.NORMAL,Float32Array,5126,'VEC3'),
      uv:packed(a.TEXCOORD_0,Uint16Array,5123,'VEC2'),shade:packed(a.COLOR_0,Uint8Array,5121,'VEC4'),
      joints:packed(a.JOINTS_0,Uint8Array,5121,'VEC4'),weights:packed(a.WEIGHTS_0,Uint8Array,5121,'VEC4'),
      indices:json.accessors[indices].componentType===5125 ? packed(indices,Uint32Array,5125,'SCALAR')
        : packed(indices,Uint16Array,5123,'SCALAR'),
    };
    const n=source.pos.length/3;
    if(source.norm.length!==n*3 || source.uv.length!==n*2 || source.shade.length!==n*4 ||
      source.joints.length!==n*4 || source.weights.length!==n*4 || !n) throw Error('Incomplete geometry for '+id);
    return source;
  });
  return {lods,metadata,joints,palettes:bakePalettes(glb,metadata.muzzle)};
}

export async function campaignAtlas(device: GPUDevice): Promise<GPUTexture> {
  return (await sharedAtlas(device,'campaign'))[0];
}

export async function fetchCampaignModel(design: Design, signal: AbortSignal) {
  const response=await fetch('/models/campaign/'+design.id+'.glb.gz',{signal});
  if (!response.ok) throw Error('Missing campaign design '+design.id+' ('+response.status+')');
  const bytes=await response.arrayBuffer();
  signal.throwIfAborted();
  return decodeCampaignModel(bytes,design.id);
}

export function uploadCampaignModel(device: GPUDevice, layout: GPUBindGroupLayout, texture: GPUTexture,
  design: Design, model: ActorSource) {
  return uploadModel(device,layout,texture,design.id,afloat(design.family),true,model);
}

/** A local far mesh covers the stream, offline use and failed fetches.
 * Preserve all socket positions and the exact vehicle footprint. */
export function proxySource(model: Carving): ActorSource {
  const joints=model.bones.map(b=>b.name);
  const at=(name:string)=>model.bones[joints.indexOf(name)]?.at ?? [0,0,0];
  const matrices=new Float32Array(joints.length*16);
  const identity=mat4.create();
  for(let i=0;i<joints.length;i++) matrices.set(identity,i*16);
  const metadata=new Uint32Array(36);
  for(let i=0;i<8;i++) metadata.set([0,1,1,0],i*4);
  metadata[32]=joints.length;
  const extraMounts:ExtraMount[]=[];
  for(let i=1;i<=3 && joints.includes('Muzzle'+i);i++){
    const pivot=at('Turret'+i),point=at('Muzzle'+i);
    extraMounts.push({pivot,point,turret:joints.indexOf('Turret'+i),gun:joints.indexOf('Gun'+i),restYaw:point[2]<pivot[2]?Math.PI:0});
  }
  return {joints,lods:[surface(model)],metadata:{scale:1,stride:model.stride,muzzle:at('Muzzle'),sockets:model.sockets},
    palettes:{matrices,metadata,fireMuzzle:at('Muzzle'),turretPivot:at('Turret'),extraMounts}};
}
