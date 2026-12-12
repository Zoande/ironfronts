import { commonWgsl } from './common';

export const infrastructureShader = commonWgsl + /* wgsl */ `
struct InfrastructureInput {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) roadUv: vec2f,
  @location(3) kind: f32,
};

struct InfrastructureOutput {
  @builtin(position) position: vec4f,
  @location(0) worldPosition: vec3f,
  @location(1) normal: vec3f,
  @location(2) roadUv: vec2f,
  @location(3) @interpolate(flat) kind: f32,
  @location(4) visibility: f32,
};

@vertex
fn infrastructureVertex(input: InfrastructureInput, @builtin(instance_index) instanceIndex: u32) -> InfrastructureOutput {
  let copyOffset = f32(i32(instanceIndex) - 1) * uniforms.map.x;
  var worldPosition = input.position + vec3f(copyOffset, 0.0, 0.0);
  // Geometric shore shelves rise to sea level + 0.38, including the
  // verge of the final approach to a town. Keep the draped lane on top.
  if (input.kind < 0.5) { worldPosition.y = max(worldPosition.y, SEA_LEVEL + 0.50); }
  let cameraDistance = distance(uniforms.camera.xyz, worldPosition);
  var output: InfrastructureOutput;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.worldPosition = worldPosition;
  output.normal = input.normal;
  output.roadUv = input.roadUv;
  output.kind = input.kind;
  // A small depth bias keeps the draped ribbon visible over a coarse
  // terrain triangle. The actual elevation is used for lighting and actors.
  if (input.kind < 2.5) {
    output.position.z -= min(output.position.w * 0.000022, 0.28 / max(1.0, output.position.w));
  }
  let geometryEnd = select(1950.0, 6700.0, input.kind > 0.5 && input.kind < 1.5);
  output.visibility = 1.0 - smoothstep(geometryEnd - 650.0, geometryEnd, cameraDistance);
  return output;
}

@fragment
fn infrastructureFragment(input: InfrastructureOutput) -> @location(0) vec4f {
  if (input.visibility < 0.025) { discard; }
  let dotted = input.kind > 0.5 && input.kind < 1.5;
  let p = input.worldPosition;
  let mapUv = p.xz / uniforms.map.xy;
  let debugMode = u32(uniforms.map.w + 0.5);
  if (debugMode == 8u || debugMode == 9u) {
    let worldFog = mapFog(p.xz);
    return vec4f(select(vec3f(0.98, 0.20, 0.07), vec3f(0.96, 0.78, 0.22), dotted), input.visibility * (1.0 - worldFog));
  }
  let radius = texelFootprint(p);
  let region = smoothstep(0.36, 1.46, radius);
  let closeUp = 1.0 - smoothstep(0.18, 0.59, radius);
  let dirt = detailMap(p.xz, 1, 13.0, radius);
  let grit = detailMap(p.xz, 9, 7.3, radius);
  let worn = detailMap(p.xz, 9, 71.0, radius);
  let crossRoad = abs(input.roadUv.y * 2.0 - 1.0);
  let variation = (grit.y - 0.5) * 0.12 + (worn.x - 0.5) * 0.16;
  let normal = normalize(input.normal);
  var color = vec3f(0.817, 0.704, 0.514);
  var alpha = input.visibility;
  let unitLight = lightAt(normal, p);
  if (dotted) {
    let dotDistance = length(vec2f((fract(input.roadUv.x / 5.25) - 0.5) * 4.8, crossRoad));
    if (dotDistance > 1.0) { discard; }
    alpha *= 1.0 - smoothstep(0.77, 1.0, dotDistance);
    color = mix(vec3f(1.0, 0.836, 0.442), vec3f(0.31, 0.182, 0.089), smoothstep(0.48, 0.7, dotDistance));
  } else if (input.kind < 1.5) {
    if (landAt(mapUv) < 0.43 && roadAt(mapUv).r < 0.49) { discard; }
    let verge = smoothstep(0.58, 0.98, crossRoad + variation);
    let ruts = 1.0 - smoothstep(0.061, 0.18, abs(crossRoad - 0.448 + variation * 0.23));
    let median = 1.0 - smoothstep(0.0, 0.35, crossRoad);
    let dust = 0.65 + 0.35 * dirt.g + grit.b * 0.11;
    color = mix(color, vec3f(0.90, 0.786, 0.594), worn.y) * dust;
    color = mix(color, vec3f(0.53, 0.411, 0.276), ruts * closeUp * 0.54);
    color = mix(color, vec3f(0.556, 0.53, 0.265), median * worn.g * closeUp * 0.6);
    color = mix(color, vec3f(0.452, 0.385, 0.219), verge * 0.82);
    let mask = surfaceAt(mapUv);
    let street = select(0.0, smoothstep(140.0,244.0,f32(mask.b)), mask.a > 0u && uniforms.terrainInfo.z > 0.0);
    let bond = vec2f(input.roadUv.x * 2.73, input.roadUv.y * 6.72);
    let row = vec2f(bond.x, bond.y + floor(bond.x) * 0.5);
    let seams = abs(fract(row) - 0.5);
    let blocks = 1.0 - smoothstep(0.4,0.488,max(seams.x,seams.y)) * closeUp * 0.19
      + (noiseHash(floor(row)) - 0.5) * closeUp * 0.089;
    let stone = vec3f(0.54,0.493,0.405) * (blocks + variation - ruts * 0.08);
    color = mix(color, stone, street * 0.87);
    alpha *= (1.0 - smoothstep(0.68 - region * 0.27, 1.0, crossRoad + variation * 0.52))
      * (0.885 - 0.49 * region);
    if (alpha < 0.038) { discard; }
  } else {
    let top = input.kind < 2.5;
    let stoneUv = select(vec2f(input.roadUv.x * 1.02, p.y * 2.94), vec2f(input.roadUv.x * 2.4, input.roadUv.y * 16.0), top);
    let row = floor(stoneUv.y);
    let local = abs(fract(stoneUv + vec2f(row * 0.5, 0.0)) - 0.5) * 2.0;
    let joint = smoothstep(0.81, 0.986, max(local.x, local.y));
    let brick = noiseHash(floor(stoneUv + vec2f(row * 0.5, 0.0)));
    color = select(vec3f(0.617, 0.543, 0.417), vec3f(0.835, 0.744, 0.597), input.kind > 3.5);
    color *= (0.92 + brick * 0.13 - joint * 0.32 * closeUp);
    if (input.kind > 4.5) { color *= 0.41; }
  }
  color *= 1.0 + variation;
  color *= mix(vec3f(1.0), vec3f(0.66, 0.72, 0.77), uniforms.weather.x);
  let damp = 0.37 + 1.97 * smoothstep(0.54, 0.77, grit.g * 0.29 + worn.g * 0.71);
  let distanceFogged = atmosphere(color * unitLight + wetSurfaceSheen(normal, p) * damp, p);
  let worldFog = mapFog(p.xz);
  color = mix(applyCampaignFog(distanceFogged, p.xz), worldFogColor(), worldFog);
  return vec4f(color, alpha * (1.0 - worldFog));
}
`;
