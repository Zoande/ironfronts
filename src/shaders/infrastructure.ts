import { groundMaterials } from './ground-materials';
import { commonWgsl } from './common';

export const infrastructureShader = commonWgsl + groundMaterials + /* wgsl */ `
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
  let region = smoothstep(0.19, 1.03, radius);
  let closeUp = 1.0 - smoothstep(0.18, 0.59, radius);
  let dirt = detailMap(p.xz, 1, 13.0, radius);
  let grit = detailMap(p.xz, 9, 7.3, radius);
  let worn = detailMap(p.xz, 9, 71.0, radius);
  let crossRoad = abs(input.roadUv.y * 2.0 - 1.0);
  let variation = (grit.y - 0.5) * 0.12 + (worn.x - 0.5) * 0.16;
  let normal = normalize(input.normal);
  var color = vec3f(0.777, 0.663, 0.493);
  var alpha = input.visibility;
  var grade = normal;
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
    let dust = 0.98 + (dirt.b - 0.5) * 0.87 + (grit.b - 0.5) * 0.28 + (grit.r - 0.5) * .17;
    color = mix(color, vec3f(0.811, 0.684, 0.476), worn.y) * dust;
    color = mix(color, vec3f(0.53, 0.411, 0.276), ruts * closeUp * 0.54);
    color = mix(color, vec3f(0.556, 0.53, 0.265), median * worn.g * closeUp * 0.6);
    color = mix(color, vec3f(0.452, 0.385, 0.219), verge * 0.82);
    let street = pavingAmount(coverAt(mapUv));
    let blocks = courtyard(p.xz, radius);
    var rim = closeUp * smoothstep(0.48,3.8,input.roadUv.x);
    if(street * rim > 0.01) {
      // The road mask widens at a cross street. End the gutters and kerb
      // before sweeping them right across the adjacent lane.
      let reach = 4.8 / uniforms.map.xy;
      let spread = roadAt(mapUv + vec2f(reach.x,0.)).g + roadAt(mapUv - vec2f(reach.x,0.)).g
        + roadAt(mapUv + vec2f(0.,reach.y)).g + roadAt(mapUv - vec2f(0.,reach.y)).g
        + roadAt(mapUv + reach*.71).g + roadAt(mapUv - reach*.71).g
        + roadAt(mapUv + reach*vec2f(.71,-.71)).g + roadAt(mapUv - reach*vec2f(.71,-.71)).g;
      rim *= 1.0-smoothstep(3.84,5.11,spread);
    }
    // Keep an unbroken paved street through intersections, a raised bright
    // kerbstone, and a darker gutter just inside it.
    let kerb = smoothstep(.015,.05,crossRoad-.646)*(1.-smoothstep(.764,.806,crossRoad));
    let gutter = 1.-smoothstep(.016,.054,abs(crossRoad-.633));
    let along = abs(fract(input.roadUv.x * 1.24)-.5);
    let joint = smoothstep(.432,.48,along);
    let stone = vec3f(.508,.465,.395) * (1.0 + blocks.b + variation - ruts * .11
      + rim * (kerb * (.34-.30*joint) - gutter*.27));
    color = mix(color, stone, street * .97);
    color *= mix(vec3f(1.),vec3f(.83,.82,.775),region);
    let rough = mix(dirt.xy - .5,blocks.xy,street);
    grade = normalize(grade + vec3f(rough.x, 0.0, rough.y)*.484*closeUp);
    alpha *= (1.0 - smoothstep(0.68 - region * 0.27, 1.0, crossRoad + variation * 0.52))
      * (0.928 - 0.78 * region) * (1. - .43 * smoothstep(530.,1250.,uniforms.interaction.y));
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
  let distanceFogged = atmosphere(color * lightAt(grade,p) + wetSurfaceSheen(grade, p) * damp, p);
  let worldFog = mapFog(p.xz);
  color = mix(applyCampaignFog(distanceFogged, p.xz), worldFogColor(), worldFog);
  return vec4f(color, alpha * (1.0 - worldFog));
}
`;
