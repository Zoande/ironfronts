import { commonWgsl } from './common';

export const waterwayShader = commonWgsl + /* wgsl */ `
struct WaterwayInput {
  @location(0) position: vec3f,
  @location(1) waterUv: vec2f,
  @location(2) edgeFactor: f32,
  @location(3) kind: f32,
  @location(4) flow: vec2f,
  @location(5) speed: f32,
};

struct WaterwayOutput {
  @builtin(position) position: vec4f,
  @location(0) worldPosition: vec3f,
  @location(1) waterUv: vec2f,
  @location(2) edgeFactor: f32,
  @location(3) @interpolate(flat) kind: f32,
  @location(4) visibility: f32,
  @location(5) flow: vec2f,
  @location(6) speed: f32,
};

@vertex
fn waterwayVertex(input: WaterwayInput, @builtin(instance_index) instanceIndex: u32) -> WaterwayOutput {
  let copyOffset = f32(i32(instanceIndex) - 1) * uniforms.map.x;
  let worldPosition = input.position + vec3f(copyOffset, 0.0, 0.0);
  var output: WaterwayOutput;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.worldPosition = worldPosition;
  output.waterUv = input.waterUv;
  output.edgeFactor = input.edgeFactor;
  output.kind = input.kind;
  output.flow = input.flow;
  output.speed = input.speed;
  output.visibility = 1.0 - smoothstep(7600.0, 9200.0, distance(uniforms.camera.xyz, worldPosition));
  return output;
}

@fragment
fn waterwayFragment(input: WaterwayOutput) -> @location(0) vec4f {
  let longitudinalVariation = fwidth(input.waterUv.x);
  let crossPixel = length(vec2f(dpdx(input.waterUv.y), dpdy(input.waterUv.y))) * uniforms.viewport.z;
  if (input.visibility < 0.02) { discard; }
  let mapUv = input.worldPosition.xz / uniforms.map.xy;
  let bank = bankFieldAt(mapUv);
  let visualRiver = input.kind > 0.1 && input.kind < 0.5;
  let visualSignal = visualRiverAt(mapUv);
  let visualAntialias = clamp(fwidth(visualSignal) * 0.6, 0.008, 0.05);
  var visualCoverage = 1.0;
  if (visualRiver) {
    // The filtered contour joins adjacent visual mesh cells at the banks.
    if (visualSignal < 0.24) { discard; }
    visualCoverage = smoothstep(0.24, 0.52, visualSignal + visualAntialias * 0.5);
  }
  let canal = input.kind > 0.5;
  let debugMode = u32(uniforms.map.w + 0.5);
  if (debugMode == 6u) {
    let worldFog = mapFog(input.worldPosition.xz);
    return select(vec4f(0.02, 0.94, 1.0, 1.0 - worldFog), vec4f(0.98, 0.72, 0.10, 1.0 - worldFog), canal);
  }
  if (debugMode == 9u) {
    let worldFog = mapFog(input.worldPosition.xz);
    return select(vec4f(0.02, 0.78, 0.98, 1.0 - worldFog), vec4f(0.77, 0.42, 0.96, 1.0 - worldFog), canal);
  }
  // At the receiving level the flat-water pass owns the surface. Both use
  // the same material as the river approaches this elevation.
  let riseAboveReceivingWater = input.worldPosition.y - SEA_LEVEL;
  if (riseAboveReceivingWater < 0.003) { discard; }
  let riverInfluence = smoothstep(0.0, 0.90, riseAboveReceivingWater);
  let flow = normalize(input.flow + vec2f(0.00001, 0.0));
  let across = vec2f(-flow.y, flow.x);
  let time = uniforms.sunTime.w;
  let world = input.worldPosition.xz;
  let ripple = valueNoise((world - flow * time * input.speed * 2.0) / 12.0) * 2.0 - 1.0;
  let crossRipple = valueNoise((world + vec2f(63.0, -37.0) - flow * time * input.speed) / 6.0) * 2.0 - 1.0;
  let flowRipples = (flow * ripple * 0.13 + across * crossRipple * 0.08) * (1.0 - input.edgeFactor * 0.50);
  let bedDepth = clamp((input.worldPosition.y - heightAt(mapUv)) / 5.0, 0.02, 0.75);
  let depth = mix(mapWaterDepth(mapUv, bank.r), bedDepth, riverInfluence);
  // Overlapping node caps have radial UVs. Sample the shared bank
  // signal to prevent a false ring of foam at each bend in a river.
  let edge = 1.0 - smoothstep(0.2, 0.87, max(visualSignal, waterwayAt(mapUv)));
  let shoreline = mix(bank.g, edge, riverInfluence);
  var color = mapWaterSurfaceColor(input.worldPosition, depth, shoreline, riverInfluence, flowRipples);

  // River political borders belong to the supplied centerline, not either
  // bank. Sampling beyond both banks makes the line ownership-driven without
  // adding another mutable geometry buffer. Canals and open water never enter
  // this path, and constant-waterUv node caps are excluded with fwidth.
  if (!canal && uniforms.interaction.w > 0.5 && !visualRiver && longitudinalVariation > 0.000001) {
    let bankSampleDistance = 14.0;
    let leftCountry = politicalColorAt((input.worldPosition.xz + across * bankSampleDistance) / uniforms.map.xy);
    let rightCountry = politicalColorAt((input.worldPosition.xz - across * bankSampleDistance) / uniforms.map.xy);
    let countriesDiffer = leftCountry.a > 0.0 && rightCountry.a > 0.0
      && abs(leftCountry.a - rightCountry.a) > 0.001;
    let dashVisible = fract(input.waterUv.x) < 0.54;
    if (countriesDiffer) {
      // Preserve the dash at the crossing. Once it is smaller than a
      // stroke on the atlas the centreline resolves to continuous ink.
      let atlas = smoothstep(440., 1200., uniforms.interaction.y);
      let alpha = select(atlas, 1., dashVisible) * smoothstep(55.,260.,uniforms.interaction.y);
      let centerDistance = abs(input.waterUv.y - 0.5);
      let unit = clamp(crossPixel, .048, .284);
      let casing = 1.0 - smoothstep(unit*.94, unit*1.77, centerDistance);
      let center = 1.0 - smoothstep(unit*.33, unit*1.05, centerDistance);
      let left = diplomacyColorFor(u32(round(leftCountry.a*255.))).a;
      let right = diplomacyColorFor(u32(round(rightCountry.a*255.))).a;
      let ours = abs(left-.5)<.2 || abs(right-.5)<.2;
      let core = select(vec3f(.988,.846,.599),vec3f(1.,.86,.32),ours);
      color = mix(color, vec3f(0.083, 0.094, 0.076), casing * .92 * alpha);
      color = mix(color, core, center * .966 * alpha);
    }
  }
  return vec4f(applyMapWaterFog(color, input.worldPosition), input.visibility * visualCoverage);
}
`;
