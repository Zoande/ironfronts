import type { SunPipelines } from './sun-shadows';
import { foliageCasterWgsl } from '../shaders/foliage';
import { landShadowShader } from '../shaders/land-shadows';
import { artilleryTargetShader } from '../shaders/artillery-targets';
import { mapReferenceMarkerShader } from '../shaders/map-reference-markers';
import {
  armyMarkerShader, armyModelShader, cityLightShader, combatEffectShader, countryLabelShader, landModelShader, infrastructureShader,
  lineShader, mapMarkerShader, meadowShader, polarCapShader, propShader, rainShader, townLifeShader, skyShader, terrainShader, waterShader, waterwayShader,
} from '../shaders';

export interface RendererLayouts {
  common: GPUBindGroupLayout;
  instances: GPUBindGroupLayout;
  lines: GPUBindGroupLayout;
  countryLabels: GPUBindGroupLayout;
  landModel: GPUBindGroupLayout;
  combatMaterial: GPUBindGroupLayout;
}

export interface RendererPipelines {
  sun: SunPipelines;
  terrain: GPURenderPipeline;
  sky: GPURenderPipeline;
  meadow: GPURenderPipeline;
  polarCaps: GPURenderPipeline;
  water: GPURenderPipeline;
  waterways: GPURenderPipeline;
  infrastructure: GPURenderPipeline;
  props: GPURenderPipeline;
  cityLights: GPURenderPipeline;
  rain: GPURenderPipeline;
  townLife: GPURenderPipeline;
  lines: GPURenderPipeline;
  artilleryTargets: GPURenderPipeline;
  mapMarkers: GPURenderPipeline;
  mapReferences: GPURenderPipeline;
  armyMarkers: GPURenderPipeline;
  armyComposition: GPURenderPipeline;
  armyModels: GPURenderPipeline;
  landModels: GPURenderPipeline;
  landShadows: GPURenderPipeline;
  armyKindCounts: GPURenderPipeline;
  combatEffects: GPURenderPipeline;
  countryLabels: GPURenderPipeline;
}

export function createRendererLayouts(device: GPUDevice): RendererLayouts {
  const common = device.createBindGroupLayout({
    label: 'common world layout',
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'uint' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'uint' } },
      { binding: 4, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 5, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 6, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 7, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 8, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 9, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
      { binding: 19, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      { binding: 20, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 10, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 11, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 12, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 13, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 14, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 15, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 16, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 17, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 18, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ],
  });
  const instances = device.createBindGroupLayout({
    label: 'instance layer layout',
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ],
  });
  const lines = device.createBindGroupLayout({
    label: 'line layer layout',
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
    ],
  });
  const countryLabels = device.createBindGroupLayout({
    label: 'country label layout',
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
    ],
  });
  const landModel = device.createBindGroupLayout({
    label: 'land model resource layout',
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
    ],
  });
  const combatMaterial=device.createBindGroupLayout({label:'land effects material',entries:[
    {binding:0,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
    {binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering'}},
  ]});
  return { common, instances, lines, countryLabels, landModel, combatMaterial };
}

export function createRendererPipelines(
  device: GPUDevice,
  format: GPUTextureFormat,
  layouts: RendererLayouts,
): RendererPipelines {
  const depthStencil: GPUDepthStencilState = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' };
  const terrainModule = device.createShaderModule({ label: 'terrain shader', code: terrainShader });
  const polarCapModule = device.createShaderModule({ label: 'polar cap shader', code: polarCapShader });
  const waterModule = device.createShaderModule({ label: 'water shader', code: waterShader });
  const waterwayModule = device.createShaderModule({ label: 'river water shader', code: waterwayShader });
  const infrastructureModule = device.createShaderModule({ label: 'terrain-draped road shader', code: infrastructureShader });
  const propModule = device.createShaderModule({ label: 'prop shader', code: propShader });
  const cityLightModule = device.createShaderModule({ label: 'strategic city light shader', code: cityLightShader });
  const rainModule = device.createShaderModule({ label: 'procedural rain shader', code: rainShader });
  const lineModule = device.createShaderModule({ label: 'line shader', code: lineShader });
  const mapMarkerModule = device.createShaderModule({ label: 'strategic map marker shader', code: mapMarkerShader });
  const countryLabelModule = device.createShaderModule({ label: 'country label shader', code: countryLabelShader });
  const commonLayout = device.createPipelineLayout({ bindGroupLayouts: [layouts.common] });

  // The two passes share vertex descriptors. A change to a skin, pose,
  // footprint or LOD can never leave a mismatched proxy in the sun map.
  const casters = {} as SunPipelines;
  const withSun = (kind: keyof SunPipelines, desc: GPURenderPipelineDescriptor, cutout?: string) => {
    const module = cutout ? device.createShaderModule({ label: kind + ' caster mask', code: cutout }) : undefined;
    casters[kind] = device.createRenderPipeline({
      label: kind + ' sun depth', layout: desc.layout, vertex: desc.vertex,
      primitive: desc.primitive,
      depthStencil: { ...depthStencil, depthBias: 2, depthBiasSlopeScale: 1.6 },
      fragment: module ? { module, entryPoint: 'shadow', targets: [] } : undefined,
    });
    return device.createRenderPipeline(desc);
  };

  const terrain = withSun('terrain', {
    label: 'terrain pipeline', layout: commonLayout,
    vertex: { module: terrainModule, entryPoint: 'terrainVertex', buffers: [{ arrayStride: 12, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' },
    ] }] },
    fragment: { module: terrainModule, entryPoint: 'terrainFragment', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
  });
  const polarCaps = device.createRenderPipeline({
    label: 'visual polar caps pipeline', layout: commonLayout,
    vertex: { module: polarCapModule, entryPoint: 'polarCapVertex', buffers: [{ arrayStride: 12, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' },
    ] }] },
    fragment: { module: polarCapModule, entryPoint: 'polarCapFragment', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
  });
  const water = device.createRenderPipeline({
    label: 'water pipeline', layout: commonLayout,
    vertex: { module: waterModule, entryPoint: 'waterVertex', buffers: [{ arrayStride: 12, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' },
    ] }] },
    fragment: { module: waterModule, entryPoint: 'waterFragment', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
  });
  const waterways = device.createRenderPipeline({
    label: 'river water pipeline', layout: commonLayout,
    vertex: { module: waterwayModule, entryPoint: 'waterwayVertex', buffers: [{ arrayStride: 40, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x2' },
      { shaderLocation: 2, offset: 20, format: 'float32' }, { shaderLocation: 3, offset: 24, format: 'float32' },
      { shaderLocation: 4, offset: 28, format: 'float32x2' }, { shaderLocation: 5, offset: 36, format: 'float32' },
    ] }] },
    fragment: { module: waterwayModule, entryPoint: 'waterwayFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
  });
  const infrastructure = withSun('infrastructure', {
    label: 'terrain-draped roads pipeline', layout: commonLayout,
    vertex: { module: infrastructureModule, entryPoint: 'infrastructureVertex', buffers: [{ arrayStride: 36, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32' },
    ] }] },
    fragment: { module: infrastructureModule, entryPoint: 'infrastructureFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
  }, `@fragment fn shadow(@location(3) @interpolate(flat) kind: f32) { if (kind < 1.5) { discard; } }`);
  const skyModule=device.createShaderModule({label:'cloud deck shader',code:skyShader});
  const sky=device.createRenderPipeline({
    label:'sky behind campaign',layout:commonLayout,
    vertex:{module:skyModule,entryPoint:'skyVertex'},
    fragment:{module:skyModule,entryPoint:'skyFragment',targets:[{format}]},
    primitive:{topology:'triangle-list',cullMode:'none'},
    depthStencil:{format:'depth24plus',depthWriteEnabled:false,depthCompare:'less-equal'},
  });
  const grass = device.createShaderModule({ label:'meadow shader', code:meadowShader });
  const meadow = device.createRenderPipeline({
    label: 'grass, crops and field edges', layout:commonLayout,
    vertex:{module:grass,entryPoint:'growth',buffers:[{arrayStride:16,stepMode:'instance',
      attributes:[{shaderLocation:0,offset:0,format:'float32x4'}]}]},
    fragment:{module:grass,entryPoint:'blade',targets:[{format, blend:alphaBlend}]},
    primitive:{topology:'triangle-list',cullMode:'none'},depthStencil,
  });
  const props = withSun('props', {
    label: 'world props pipeline', layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.instances] }),
    vertex: { module: propModule, entryPoint: 'propVertex', buffers: [{ arrayStride: 28, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32' },
    ] }] },
    fragment: { module: propModule, entryPoint: 'propFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'back' }, depthStencil,
  }, foliageCasterWgsl);
  const cityLights = device.createRenderPipeline({
    label: 'strategic city lights pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.instances] }),
    vertex: { module: cityLightModule, entryPoint: 'cityLightVertex' },
    fragment: { module: cityLightModule, entryPoint: 'cityLightFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const life = device.createShaderModule({ label: 'town life', code: townLifeShader });
  const townLife = device.createRenderPipeline({
    label: 'chimneys and seabirds', layout: commonLayout,
    vertex: { module: life, entryPoint: 'lifeVertex', buffers: [{ arrayStride: 32, stepMode: 'instance', attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' },
    ] }] },
    fragment: { module: life, entryPoint: 'lifeFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const rain = device.createRenderPipeline({
    label: 'procedural rain pipeline', layout: commonLayout,
    vertex: { module: rainModule, entryPoint: 'rainVertex' },
    fragment: { module: rainModule, entryPoint: 'rainFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const lines = device.createRenderPipeline({
    label: 'map lines pipeline', layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: lineModule, entryPoint: 'lineVertex' },
    fragment: { module: lineModule, entryPoint: 'lineFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
  });
  const artilleryTargetModule = device.createShaderModule({ label: 'artillery target arrows', code: artilleryTargetShader });
  const artilleryTargets = device.createRenderPipeline({
    label: 'artillery target arrows', layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: artilleryTargetModule, entryPoint: 'artilleryTargetVertex' },
    fragment: { module: artilleryTargetModule, entryPoint: 'artilleryTargetFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const mapMarkers = device.createRenderPipeline({
    label: 'strategic map markers pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: mapMarkerModule, entryPoint: 'mapMarkerVertex' },
    fragment: { module: mapMarkerModule, entryPoint: 'mapMarkerFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
  });
  const mapReferenceModule = device.createShaderModule({ label: 'map reference markers', code: mapReferenceMarkerShader });
  const mapReferences = device.createRenderPipeline({
    label: '3D map reference markers', layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: mapReferenceModule, entryPoint: 'mapReferenceVertex' },
    fragment: { module: mapReferenceModule, entryPoint: 'mapReferenceFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
  });
  const armyMarkerModule = device.createShaderModule({ label: 'army marker shader', code: armyMarkerShader });
  const armyMarkers = device.createRenderPipeline({
    label: 'army stack markers pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: armyMarkerModule, entryPoint: 'armyMarkerVertex' },
    fragment: { module: armyMarkerModule, entryPoint: 'armyMarkerFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
  });
  const armyModelModule = device.createShaderModule({ label: 'procedural army model shader', code: armyModelShader });
  const armyModels = withSun('armyModels', {
    label: 'close-range army models pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: armyModelModule, entryPoint: 'armyModelVertex' },
    fragment: { module: armyModelModule, entryPoint: 'armyModelFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
  }, `@fragment fn shadow(@location(2) alpha: f32) { if (alpha < 0.25) { discard; } }`);
  const landShadowModule=device.createShaderModule({label:'land contact shadows',code:landShadowShader});
  const landShadows=device.createRenderPipeline({label:'land contact shadow pipeline',
    layout:device.createPipelineLayout({bindGroupLayouts:[layouts.common,layouts.lines]}),
    vertex:{module:landShadowModule,entryPoint:'landShadowVertex'},
    fragment:{module:landShadowModule,entryPoint:'landShadowFragment',targets:[{format,blend:alphaBlend}]},
    primitive:{topology:'triangle-list',cullMode:'none'},
    depthStencil:{format:'depth24plus',depthWriteEnabled:false,depthCompare:'less-equal'},
  });
  const landModelModule = device.createShaderModule({ label: 'skinned land model shader', code: landModelShader });
  const landModels = withSun('landModels', {
    label: 'skinned land models pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines, layouts.landModel] }),
    vertex: {
      module: landModelModule,
      entryPoint: 'landModelVertex',
      buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
        { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
        { arrayStride: 4, attributes: [{ shaderLocation: 2, offset: 0, format: 'unorm16x2' }] },
        { arrayStride: 4, attributes: [{ shaderLocation: 3, offset: 0, format: 'uint8x4' }] },
        { arrayStride: 4, attributes: [{ shaderLocation: 4, offset: 0, format: 'unorm8x4' }] },
        { arrayStride: 4, attributes: [{ shaderLocation: 5, offset: 0, format: 'unorm8x4' }] },
      ],
    },
    fragment: { module: landModelModule, entryPoint: 'landModelFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
  }, `@fragment fn shadow(@location(3) alpha: f32, @location(8) hatch: f32) { if (alpha < 0.25 || hatch < 0.) { discard; } }`);
  const armyKindCounts = device.createRenderPipeline({
    label: 'close-range army kind count pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: armyModelModule, entryPoint: 'armyKindCountVertex' },
    fragment: { module: armyModelModule, entryPoint: 'armyKindCountFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
  });
  const armyComposition = device.createRenderPipeline({
    label: 'close-range army composition marker pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines] }),
    vertex: { module: armyMarkerModule, entryPoint: 'armyCompositionVertex' },
    fragment: { module: armyMarkerModule, entryPoint: 'armyCompositionFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
  });
  const combatEffectModule = device.createShaderModule({ label: 'combat effect shader', code: combatEffectShader });
  const combatEffects = device.createRenderPipeline({
    label: 'world-space combat effects pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.lines, layouts.combatMaterial] }),
    vertex: { module: combatEffectModule, entryPoint: 'combatEffectVertex' },
    fragment: { module: combatEffectModule, entryPoint: 'combatEffectFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const countryLabels = device.createRenderPipeline({
    label: 'country label pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.common, layouts.countryLabels] }),
    vertex: { module: countryLabelModule, entryPoint: 'countryLabelVertex' },
    fragment: { module: countryLabelModule, entryPoint: 'countryLabelFragment', targets: [{ format, blend: alphaBlend }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
  });
  return {
    sun: casters, terrain, sky, meadow, polarCaps, water, waterways, infrastructure, props, cityLights, rain, townLife, lines, artilleryTargets, mapMarkers, mapReferences, armyMarkers,
    armyComposition, armyModels, landModels, landShadows, armyKindCounts, combatEffects,
    countryLabels,
  };
}

const alphaBlend: GPUBlendState = {
  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
};
