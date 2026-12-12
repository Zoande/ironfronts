import { describe, expect, it } from 'vitest';
import { WgslReflect } from 'wgsl_reflect/wgsl_reflect.module.js';
import { create, globals } from 'webgpu';
import { artilleryTargetShader } from '../../src/shaders/artillery-targets';
import {
  armyMarkerShader, armyModelShader, cityLightShader, combatEffectShader, countryLabelShader, landModelShader, landShadowShader, infrastructureShader, lineShader, mapMarkerShader, polarCapShader, propShader,
  rainShader, terrainShader, waterShader, waterwayShader,
} from '../../src/shaders';

describe('WGSL programs', () => {
  it('crossfades army models into dominant-type counters and hides the far LOD', () => {
    expect(armyModelShader).toContain('smoothstep(1500.0, 1900.0, uniforms.interaction.y)');
    expect(armyModelShader).toContain('fn armyKindCountVertex');
    expect(armyModelShader).toContain('mix(model.a.xy, model.d.xy, travel)');
    expect(armyMarkerShader).toContain('fn unitKindIcon');
    expect(armyMarkerShader).toContain('armyUnitSilhouettes');
    expect(armyMarkerShader).toContain('armyRosterPlate');
    expect(armyMarkerShader).toContain('fn glyphCoveragePx');
    expect(armyMarkerShader).toContain('fn squareLocal');
    expect(armyMarkerShader).toContain('for (var index = 0u; index < 6u');
    expect(armyMarkerShader).toContain('fn armyCompositionVertex');
    expect(armyMarkerShader).toContain('fn armyCompositionFragment');
    expect(armyMarkerShader).toContain('identified && needsManifest && selected');
    expect(armyMarkerShader).toContain('smoothstep(7600.0, 9200.0, zoom)');
  });

  it('grounds the single authored family per unit and drives its gait from travel', () => {
    expect(landModelShader).toContain('let scale = animationParams.sizing.x');
    expect(landModelShader).toContain('ground=SEA_LEVEL+oceanWaveHeight');
    expect(landModelShader).toContain('skinnedPosition.y, -skinnedPosition.z');
    expect(landModelShader).toContain('clock = travelled /');
    expect(armyModelShader).toContain('return fieldworkVertex(vertexIndex,model,copyOffset)');
  });

  it('holds marker plaques and count badges at a constant CSS size across graphics presets', () => {
    expect(armyMarkerShader).toContain('* uniforms.viewport.z');
    expect(armyModelShader).toContain('* 2.0 * uniforms.viewport.z / uniforms.viewport.xy');
  });

  it('samples and blends authored smoke/fire frames in world-scaled billboards', () => {
    expect(combatEffectShader).toContain('textureSampleLevel(effectAtlas');
    expect(combatEffectShader).toContain('fract(frame)');
    expect(combatEffectShader).toContain('effect.c.w');
    expect(combatEffectShader).toContain('vec2f(rotated.x,-rotated.y)');
  });

  it('pulls towns and forests down to a strategic map scale', () => {
    const footprint = Number(/BUILDING_FOOTPRINT_SCALE = ([\d.]+)/.exec(propShader)?.[1]);
    const tree = Number(/TREE_MAP_SCALE = ([\d.]+)/.exec(propShader)?.[1]);
    expect(footprint).toBeGreaterThan(0);
    expect(footprint).toBeLessThanOrEqual(0.45);
    expect(tree).toBeLessThanOrEqual(0.75);
    // landmark buildings keep more of their bulk so a capital still reads
    expect(propShader).toContain('archetype == 4u');
  });

  it('draws order routes as a terrain-draped line mode with move / attack / rally / retreat colours and an end chevron', () => {
    expect(lineShader).toContain('lineParams.mode == 3u');
    // draped along terrain, not floating at a fixed height
    expect(lineShader).toContain('height0 = roadSurfaceAt(uv0)');
    expect(lineShader).toContain('height1 = roadSurfaceAt(uv1)');
    // move (default) vs attack vs rally, plus a retreat override branch
    expect(lineShader).toContain('if (line.b.x > 1.5)');
    expect(lineShader).toMatch(/line\.b\.x > 0\.5/);
    expect(lineShader).toContain('if (line.b.z > 0.5)');
    // destination chevron segments are drawn bolder
    expect(lineShader).toContain('if ((flags & 1u) != 0u)');
    expect(lineShader).toContain('1.0, lineParams.mode == 3u');
  });

  it('limits beach material to the actual shoreline mask', () => {
    expect(terrainShader).toContain('let bankField = bankFieldAt(input.mapUv)');
    expect(terrainShader).toContain('let strand = smoothstep');
    expect(terrainShader).toContain('bankField.g + (roughness.r');
    expect(terrainShader).toContain('strand * 0.91');
    expect(terrainShader).not.toContain('if (elevation < 12.0)');
  });

  it('extends the shoreline into the seabed for depth-tested water', () => {
    expect(terrainShader).toContain('let coastalBed = mix(-1.6, SEA_LEVEL - 0.20');
    expect(terrainShader).toContain('let dryBank = ');
    expect(waterShader).toContain('uniforms.interaction.y > 910.0 && bank.r >= 0.5');
    expect(terrainShader).toContain('max(ground, SEA_LEVEL + 0.12)');
  });

  it('keeps terrain under river surfaces when a waterway is culled or hidden', () => {
    const terrainFragment = terrainShader.slice(terrainShader.indexOf('@fragment\nfn terrainFragment'));
    expect(terrainFragment.match(/discard/g)).toHaveLength(1);
    expect(terrainFragment).toContain('bankField.r < max(0.001, 0.5 * explicitBank)');
    expect(waterShader).toContain('mapWaterSurfaceColor(input.worldPosition, depth, bank.g, 0.0');
  });

  it('tightens the shallow shelf and shoreline foam at every zoom and collapses them at overview', () => {
    expect(waterShader).toContain('let overview = smoothstep(1700.0, 5900.0, uniforms.interaction.y)');
    expect(waterShader).toContain('mix(0.34, 0.12, overview), depth');
    expect(waterShader).toContain('foam + breaker');
    expect(waterShader).toContain('* (1.0 - overview)');
    expect(waterShader).toContain('contour * mask');
    expect(waterShader).toContain('reflect(-v, n)');
  });

  it('renders suppressed-road geometry as floating dotted connectors', () => {
    expect(infrastructureShader).toContain('let dotted = input.kind > 0.5 && input.kind < 1.5');
    expect(infrastructureShader).toContain('fract(input.roadUv.x');
    expect(infrastructureShader).toContain('if (dotDistance > 1.0) { discard; }');
    expect(infrastructureShader).not.toContain('infrastructureLevel');
    expect(infrastructureShader).not.toContain('corridorId');
  });

  it('renders supplied waterways with subtle flow-aligned motion and gives canals the ocean palette', () => {
    const fragment = waterwayShader.slice(waterwayShader.indexOf('@fragment\nfn waterwayFragment'));
    expect(fragment).toContain('flow * time * input.speed');
    expect(fragment).toContain('mapWaterSurfaceColor(input.worldPosition, depth, shoreline, riverInfluence, flowRipples)');
    expect(fragment).toContain('let riseAboveReceivingWater = input.worldPosition.y - SEA_LEVEL');
    expect(fragment).toContain('smoothstep(0.0, 0.90, riseAboveReceivingWater)');
    expect(waterwayShader).toContain('let flow = normalize(input.flow');
    expect(waterwayShader).toContain('let visualRiver = input.kind > 0.1 && input.kind < 0.5');
    expect(waterwayShader).toContain('visualRiverAt(mapUv)');
    expect(waterwayShader).toContain('fwidth(visualSignal)');
    expect(waterwayShader).toContain('if (visualSignal < 0.24) { discard; }');
    expect(waterwayShader).toContain('smoothstep(0.24, 0.52, visualSignal + visualAntialias * 0.5)');
    expect(waterwayShader).toContain('let canal = input.kind > 0.5');
    expect(waterwayShader).toContain('!canal && uniforms.interaction.w > 0.5');
    expect(waterwayShader).toContain('leftCountry.a > 0.0 && rightCountry.a > 0.0');
    expect(waterwayShader).toContain('let dashVisible = fract(input.waterUv.x) < 0.54');
    expect(terrainShader).toContain('debugMode == 6u');
    expect(terrainShader).toContain('debugMode == 9u');
    expect(lineShader).toContain('lineParams.mode == 2u');
  });

  it('morphs five tree silhouettes and samples compact bark and foliage materials', () => {
    expect(propShader).toContain('fn treePartCenter(variant: u32, part: u32)');
    expect(propShader).toContain('min(u32(record.a.w + 0.5), 4u)');
    expect(propShader).toContain('treePartVisible(variant, part)');
    expect(propShader).toContain('textureSampleLevel(materialTexture');
    expect(propShader).toContain('clamp(record.b.w, 0.0, 1.0)');
    expect(propShader).not.toContain('input.materialPart > 8.5');
  });

  it('thins and flattens city buildings at regional zoom while keeping the landmark archetype', () => {
    expect(propShader).toContain('var buildingLod = 1.0;');
    expect(propShader).toContain('let regionalLod = smoothstep(1400.0, 2800.0, uniforms.interaction.y)');
    expect(propShader).toContain('if (archetype != 4u) {');
    expect(propShader).toContain('local.y *= mix(1.0, 0.5, regionalLod)');
    expect(propShader).toContain('let lodHash = noiseHash(vec2f(f32(visibleInstance % count), 7.31))');
    expect(propShader).toContain('buildingLod = 1.0 - smoothstep(lodStart, lodStart + 0.25, regionalLod) * 0.6');
    expect(propShader).toContain(') * buildingLod * treeCluster;');
  });

  it('clumps forests via a low-frequency noise field without a world rebuild', () => {
    expect(propShader).toContain('var treeCluster = 1.0;');
    expect(propShader).toContain('let clusterNoise = valueNoise(record.a.xy / 520.0)');
    expect(propShader).toContain('treeCluster = smoothstep(0.50, 0.76, clusterNoise);');
  });

  it('floors the night canopy shade so forests do not crush to black specks', () => {
    expect(propShader).toContain('let nightAmount = 1.0 - uniforms.lighting.x;');
    expect(propShader).toContain('shade = max(litShade, mix(vec3f(0.0), vec3f(0.34, 0.40, 0.47), nightAmount));');
  });

  it('uses precomputed terrain normals, faithful mipmapped albedo, prop AO, and packed navigation', () => {
    expect(terrainShader).toContain('let navigation = navigationAt(input.mapUv)');
    expect(terrainShader).toContain('let bakedSurface = textureSampleLevel(terrainAlbedoTexture');
    expect(terrainShader).toContain('let normal = terrainNormal(input.mapUv)');
    expect(terrainShader).toContain('let coverage = coverAt');
    expect(terrainShader).toContain('coverage.x');
    expect(terrainShader).toContain('bakedSurface.a');
    expect(terrainShader).toContain('let fields = detailMap');
  });

  it('samples the same filtered sun map on buildings, land, sea, bridges and actors', () => {
    for (const program of [terrainShader, propShader, infrastructureShader, landModelShader, waterShader]) {
      expect(program).toContain('var sunDepth: texture_depth_2d');
      expect(program).toContain('textureSampleCompareLevel(sunDepth, sunCompare');
      expect(program).toContain('if (sunMap.sampling.x < 0.001) { return 1.0; }');
    }
    expect(terrainShader).toContain('lightAt(shadeNormal, p)');
    expect(landModelShader).toContain('lightAt(normal, input.worldPosition)');
    expect(waterShader).toContain('sunVisibility(worldPosition');
  });

  it('derives political tint and country borders from mutable province ownership', () => {
    expect(terrainShader).toContain('let politicalColor = politicalColorAt(uv)');
    expect(terrainShader).toContain('diplomacyColor.rgb, diplomacyMode || isPlayer || hasRelationship');
    expect(terrainShader).toContain('let isPlayer = diplomacyColor.a > 0.25 && diplomacyColor.a < 0.75');
    expect(terrainShader).toContain('if (hasRelationship)');
    expect(terrainShader).toContain('strength = mix(strength, 0.82, overview)');
    expect(terrainShader).toContain('if (politicalMode || diplomacyMode) { strength = 0.85; }');
    expect(terrainShader).toContain('nightMapCompensation = night * legibility');
    expect(lineShader).toContain('let countryBoundary = line.b.z < 0.0 && (line.b.y > 0.5 || coreBorders)');
    expect(lineShader).toContain('(lineParams.enabled & 4u) != 0u');
    expect(lineShader).toContain('(lineParams.enabled & 2u) != 0u');
    expect(lineShader).toContain('if (riverSignal >= 0.15) { discard; }');
    expect(lineShader).toContain('if (sideAIsPlayer || sideBIsPlayer)');
  });

  it('fades province seams at overview, preserving active borders and pixel aspect', () => {
    expect(lineShader).toContain('if (lineParams.mode == 0u && !hovered && !selected)');
    expect(lineShader).toContain('color.a *= 1.0 - overviewFade');
    expect(lineShader).toContain('(ndc1 - ndc0) * uniforms.viewport.xy');
    expect(lineShader).toContain('fwidth(input.lineSide)');
  });

  it('builds purely visual periodic polar shelves with water gaps and an outer fog', () => {
    expect(polarCapShader).toContain('const POLAR_CAP_DEPTH');
    expect(polarCapShader).toContain('let angle = mapX / uniforms.map.x * TAU');
    expect(polarCapShader).toContain('channelCut');
    expect(polarCapShader).toContain('let polarFog = smoothstep');
    expect(polarCapShader).toContain('valueNoise(input.worldPosition.xz / 150.0)');
    expect(polarCapShader).not.toContain('valueNoise(input.worldPosition.xz / 16.0)');
    expect(polarCapShader).not.toContain('provinceAt(input');
    expect(polarCapShader).not.toContain('navigationAt(input');
  });

  it('generates bounded world-space rain and terrain impacts without particle buffers or CPU state', () => {
    expect(rainShader).toContain('@builtin(instance_index) instanceIndex: u32');
    expect(rainShader).toContain('uniforms.sunTime.w * speed');
    expect(rainShader).toContain('uniforms.weather.x * strategicReadability');
    expect(rainShader).toContain('let ground = heightAt(mapUv)');
    expect(rainShader).toContain('uniforms.viewProjection * vec4f(topWorld');
    expect(rainShader).toContain('let impact = instanceIndex % 9u == 0u');
    expect(rainShader).toContain('output.landSurface = landAt(mapUv)');
    expect(rainShader).toContain('let ringRadius = mix(0.18, 0.78, input.impactAge)');
    expect(rainShader).toContain('let strategicLengthScale = clamp(uniforms.camera.y / 275.0, 1.0, 12.0)');
    expect(rainShader).toContain('let columnHeight = clamp(uniforms.camera.y * 0.90, 125.0, 6000.0)');
    expect(rainShader).not.toContain('@group(1)');
  });

  it.each([
    ['terrain', terrainShader, ['terrainVertex'], ['terrainFragment']],
    ['polar caps', polarCapShader, ['polarCapVertex'], ['polarCapFragment']],
    ['water', waterShader, ['waterVertex'], ['waterFragment']],
    ['waterways', waterwayShader, ['waterwayVertex'], ['waterwayFragment']],
    ['infrastructure', infrastructureShader, ['infrastructureVertex'], ['infrastructureFragment']],
    ['props', propShader, ['propVertex'], ['propFragment']],
    ['city lights', cityLightShader, ['cityLightVertex'], ['cityLightFragment']],
    ['rain', rainShader, ['rainVertex'], ['rainFragment']],
    ['lines', lineShader, ['lineVertex'], ['lineFragment']],
    ['army markers', armyMarkerShader,
      ['armyMarkerVertex', 'armyCompositionVertex'], ['armyCompositionFragment', 'armyMarkerFragment']],
    ['army models', armyModelShader, ['armyModelVertex', 'armyKindCountVertex'], ['armyModelFragment', 'armyKindCountFragment']],
    ['land model', landModelShader, ['landModelVertex'], ['landModelFragment']],
    ['land shadows and ship wake', landShadowShader, ['landShadowVertex'], ['landShadowFragment']],
    ['combat effects', combatEffectShader, ['combatEffectVertex'], ['combatEffectFragment']],
    ['country labels', countryLabelShader, ['countryLabelVertex'], ['countryLabelFragment']],
  ])('parses the %s shader and exposes its render entry points', (_name, source, vertexNames, fragmentNames) => {
    const reflection = new WgslReflect(source);
    expect(reflection.entry.vertex.map((entry) => entry.name)).toEqual(vertexNames);
    expect(reflection.entry.fragment.map((entry) => entry.name)).toEqual(fragmentNames);
    expect(reflection.getBindGroups().length).toBeGreaterThan(0);
  });

  it('passes Dawn WebGPU semantic compilation', async () => {
    Object.assign(globalThis, globals);
    const gpu = create([]);
    const adapter = await gpu.requestAdapter();
    if (!adapter && process.env.CI) {
      console.warn('Skipping Dawn semantic compilation: CI runner has no compatible Vulkan/Dawn adapter.');
      return;
    }
    expect(adapter).not.toBeNull();
    if (!adapter) return;
    const device = await adapter.requestDevice();
    const modules = new Map<string, GPUShaderModule>();
    for (const [label, source] of [
      ['terrain', terrainShader], ['polar caps', polarCapShader], ['water', waterShader], ['waterways', waterwayShader], ['infrastructure', infrastructureShader], ['props', propShader], ['city lights', cityLightShader], ['rain', rainShader], ['lines', lineShader], ['artillery targets', artilleryTargetShader], ['map markers', mapMarkerShader], ['army markers', armyMarkerShader], ['army models', armyModelShader], ['land model', landModelShader], ['land shadows',landShadowShader], ['combat effects', combatEffectShader], ['country labels', countryLabelShader],
    ] as const) {
      const module = device.createShaderModule({ label, code: source });
      modules.set(label, module);
      const compilation = await module.getCompilationInfo();
      const errors = compilation.messages.filter((message) => message.type === 'error');
      expect(errors.map((message) => `${message.lineNum}:${message.linePos} ${message.message}`)).toEqual([]);
    }

    const common = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'uint' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'uint' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 5, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 6, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 7, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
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
    ] });
    const layer = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ] });
    const labelLayer = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
    ] });
    const depthStencil: GPUDepthStencilState = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' };
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common] }),
      vertex: { module: modules.get('infrastructure')!, entryPoint: 'infrastructureVertex', buffers: [{ arrayStride: 36, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32' },
      ] }] },
      fragment: { module: modules.get('infrastructure')!, entryPoint: 'infrastructureFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common] }),
      vertex: { module: modules.get('terrain')!, entryPoint: 'terrainVertex', buffers: [{ arrayStride: 12, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' },
      ] }] },
      fragment: { module: modules.get('terrain')!, entryPoint: 'terrainFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' }, depthStencil,
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common] }),
      vertex: { module: modules.get('polar caps')!, entryPoint: 'polarCapVertex', buffers: [{ arrayStride: 12, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' },
      ] }] },
      fragment: { module: modules.get('polar caps')!, entryPoint: 'polarCapFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common] }),
      vertex: { module: modules.get('water')!, entryPoint: 'waterVertex', buffers: [{ arrayStride: 12, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' },
      ] }] },
      fragment: { module: modules.get('water')!, entryPoint: 'waterFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' }, depthStencil,
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common] }),
      vertex: { module: modules.get('waterways')!, entryPoint: 'waterwayVertex', buffers: [{ arrayStride: 40, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x2' },
        { shaderLocation: 2, offset: 20, format: 'float32' }, { shaderLocation: 3, offset: 24, format: 'float32' },
        { shaderLocation: 4, offset: 28, format: 'float32x2' }, { shaderLocation: 5, offset: 36, format: 'float32' },
      ] }] },
      fragment: { module: modules.get('waterways')!, entryPoint: 'waterwayFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil,
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common, layer] }),
      vertex: { module: modules.get('props')!, entryPoint: 'propVertex', buffers: [{ arrayStride: 28, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32' },
      ] }] },
      fragment: { module: modules.get('props')!, entryPoint: 'propFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' }, depthStencil,
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common, layer] }),
      vertex: { module: modules.get('city lights')!, entryPoint: 'cityLightVertex' },
      fragment: { module: modules.get('city lights')!, entryPoint: 'cityLightFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { ...depthStencil, depthWriteEnabled: false, depthCompare: 'less-equal' },
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common] }),
      vertex: { module: modules.get('rain')!, entryPoint: 'rainVertex' },
      fragment: { module: modules.get('rain')!, entryPoint: 'rainFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { ...depthStencil, depthWriteEnabled: false, depthCompare: 'less-equal' },
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common, layer] }),
      vertex: { module: modules.get('lines')!, entryPoint: 'lineVertex' },
      fragment: { module: modules.get('lines')!, entryPoint: 'lineFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' }, depthStencil: { ...depthStencil, depthWriteEnabled: false, depthCompare: 'less-equal' },
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common, layer] }),
      vertex: { module: modules.get('artillery targets')!, entryPoint: 'artilleryTargetVertex' },
      fragment: { module: modules.get('artillery targets')!, entryPoint: 'artilleryTargetFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' }, depthStencil: { ...depthStencil, depthWriteEnabled: false, depthCompare: 'less-equal' },
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common, layer] }),
      vertex: { module: modules.get('map markers')!, entryPoint: 'mapMarkerVertex' },
      fragment: { module: modules.get('map markers')!, entryPoint: 'mapMarkerFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { ...depthStencil, depthWriteEnabled: false, depthCompare: 'always' },
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common, layer, device.createBindGroupLayout({entries:[
        {binding:0,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
        {binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering'}},
      ]})] }),
      vertex: { module: modules.get('combat effects')!, entryPoint: 'combatEffectVertex' },
      fragment: { module: modules.get('combat effects')!, entryPoint: 'combatEffectFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { ...depthStencil, depthWriteEnabled: false, depthCompare: 'always' },
    })).resolves.toBeDefined();
    await expect(device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [common, labelLayer] }),
      vertex: { module: modules.get('country labels')!, entryPoint: 'countryLabelVertex' },
      fragment: { module: modules.get('country labels')!, entryPoint: 'countryLabelFragment', targets: [{ format: 'bgra8unorm' }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { ...depthStencil, depthWriteEnabled: false, depthCompare: 'always' },
    })).resolves.toBeDefined();
    device.destroy();
  }, 20_000);
});
