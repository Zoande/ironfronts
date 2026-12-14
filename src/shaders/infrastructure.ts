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

fn masonry(blocks:vec3f, worn:f32, grit:f32, road:f32) -> vec3f {
  return mix(vec3f(.459,.401,.332), vec3f(.635,.572,.459), worn)
    * (.984 + blocks.b + .21 * (grit-.5) + .052 * road);
}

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
  var hollows = 0.;
  if (dotted) {
    let dotDistance = length(vec2f((fract(input.roadUv.x / 5.25) - 0.5) * 4.8, crossRoad));
    if (dotDistance > 1.0) { discard; }
    alpha *= 1.0 - smoothstep(0.77, 1.0, dotDistance);
    color = mix(vec3f(1.0, 0.836, 0.442), vec3f(0.31, 0.182, 0.089), smoothstep(0.48, 0.7, dotDistance));
  } else if (input.kind < 1.5) {
    let road = roadAt(mapUv);
    if (landAt(mapUv) < 0.43 && road.r < 0.49) { discard; }
    // Carry the bridge paving down the sloped abutments and tie every
    // side street into the same turning circle above the retaining wall.
    let apron = smoothstep(.491,.541,road.r);
    // The local lane coordinate counts in from *both* ends. Fade ruts
    // and grass as the individual tracks enter a shared turning space.
    let lane = smoothstep(2.84,7.63,input.roadUv.x + (worn.r-.5)*1.3);
    let coverage = coverAt(mapUv);
    let mountain = clamp(smoothstep(8.,39.,p.y)*.71 + coverage.y*.52,0.,1.);
    let verge = smoothstep(.56,.94,crossRoad + variation + (grit.b-.5)*.24);
    let ruts = (1. - smoothstep(.044,.193,abs(crossRoad - .438 + variation * .37))) * lane;
    let median = (1. - smoothstep(0.,.35,crossRoad)) * lane;
    let dust = .97 + (dirt.b-.5)*.81 + (grit.b-.5)*.46 + (grit.r-.5)*.26;
    let sand = mix(vec3f(.591,.453,.316),vec3f(.792,.693,.487),worn.y);
    color = mix(sand,vec3f(.477,.422,.36),mountain) * dust;
    color *= 1. - ruts * closeUp * (.17 + .198*worn.x);
    color = mix(color, vec3f(.452,.467,.237)*dust, median*worn.g*closeUp*.68*(1.-mountain));
    color = mix(color, vec3f(.421,.344,.21)*dust, verge*.78*lane);
    let street = pavingAmount(coverage);
    let blocks = courtyard(p.xz, radius);
    var rim = closeUp * lane;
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
    // Water settles in tyre grooves on rural tracks and the narrow
    // gutters along paved streets. Leave the central crown mostly dry.
    hollows = mix(ruts*.9-median*.42-verge, gutter*rim*.69+ruts*.21, street);
    let along = abs(fract(input.roadUv.x * 1.24)-.5);
    let joint = smoothstep(.432,.48,along);
    let stone = vec3f(.508,.465,.395) * (1.0 + blocks.b + variation - ruts * .11
      + rim * (kerb * (.34-.30*joint) - gutter*.27));
    color = mix(color, stone, street * .97);
    color = mix(color,masonry(blocks,worn.x,grit.b,road.g),apron);
    color *= mix(vec3f(1.),vec3f(.83,.82,.775),region);
    let rough = mix(dirt.xy - .5,blocks.xy,max(street,apron));
    grade = normalize(grade + vec3f(rough.x, 0.0, rough.y)*.484*closeUp);
    alpha *= (1.0 - smoothstep(0.68 - region * 0.27, 1.0, crossRoad + variation * 0.52))
      * (0.928 - 0.78 * region) * (1. - .43 * smoothstep(530.,1250.,uniforms.interaction.y));
    alpha = mix(alpha, input.visibility, apron * (1.-smoothstep(.85,1.,crossRoad)));
    if (alpha < 0.038) { discard; }
  } else {
    let top = input.kind < 2.5 || input.kind > 5.5;
    // In a bifurcation the two lanes share the paving. Sample it in map
    // coordinates so seams between the component slabs cannot shimmer.
    if (top) {
      let blocks = courtyard(p.xz,radius);
      let road = roadAt(mapUv);
      color = masonry(blocks,worn.x,grit.b,road.g);
      grade = normalize(grade + vec3f(blocks.x,0.,blocks.y)*.53*closeUp);
    } else {
      let stoneUv = vec2f(input.roadUv.x * 1.25, p.y * 2.94);
      let row = floor(stoneUv.y);
      let cell = stoneUv + vec2f(row*.5,0.);
      let local = abs(fract(cell)-.5)*2.;
      let joint = smoothstep(.81,.985,max(local.x,local.y));
      let brick = noiseHash(floor(cell));
      color = select(vec3f(.56,.49,.383), vec3f(.823,.736,.592), input.kind > 3.5);
      let dampLine = .65 + .35 * smoothstep(.32,1.98,p.y+grit.g*.37);
      color *= (.91 + brick*.18 - joint*.32*closeUp) * dampLine;
      if (input.kind > 4.5) { color *= .41; }
    }
  }
  color *= 1.0 + variation;
  color *= mix(vec3f(1.0), vec3f(0.66, 0.72, 0.77), uniforms.weather.x);
  let damp = 0.37 + 1.97 * smoothstep(0.54, 0.77, grit.g * 0.29 + worn.g * 0.71);
  var lit = color * lightAt(grade,p) + wetSurfaceSheen(grade, p) * damp;
  if (!dotted && uniforms.weather.x > .015 && closeUp > 0. && normal.y > .949) {
    // Let the sky show through on stretches of standing water. Use a
    // continuous mask in map space to tie patches across street junctions.
    let pool = grit.r*.27 + dirt.r*.26 + worn.g*.47 + hollows*.143;
    let wet = smoothstep(.616,.692,pool) * closeUp * smoothstep(.949,.999,normal.y)
      * smoothstep(.04,.93,uniforms.weather.x);
    let grazing = pow(1.-clamp(normalize(uniforms.camera.xyz-p).y,0.,1.),1.8);
    let reflection = uniforms.sky.rgb * (.93 + .25*grit.b + grazing*.43);
    lit = mix(lit,reflection,wet*(.46+.47*grazing));
  }
  let distanceFogged = atmosphere(lit, p);
  let worldFog = mapFog(p.xz);
  color = mix(applyCampaignFog(distanceFogged, p.xz), worldFogColor(), worldFog);
  return vec4f(color, alpha * (1.0 - worldFog));
}
`;
