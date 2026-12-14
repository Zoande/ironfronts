import { commonWgsl } from './common';

export const rainShader = commonWgsl + /* wgsl */ `
struct RainOutput {
  @builtin(position) position: vec4f,
  @location(0) effectUv: vec2f,
  @location(1) opacity: f32,
  @location(2) depthFade: f32,
  @location(3) impactAge: f32,
  @location(4) @interpolate(flat) effectKind: f32,
  @location(5) @interpolate(flat) landSurface: f32,
};

@vertex
fn rainVertex(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> RainOutput {
  // Blend two consecutive world-locked grids as the camera climbs.
  // The parity of a level owns the same half of the instances until it
  // has faded out. Panning one cell never reshuffles the visible rain.
  let gridWidth = max(1u,u32(uniforms.scene.w+.5));
  let index = instanceIndex/2u;
  let gridPosition = vec2f(f32(index % gridWidth), f32(index / gridWidth));
  let zoom = clamp(uniforms.interaction.y,32.,8192.);
  let octave = log2(zoom/32.);
  let lower = floor(octave);
  let high = (u32(lower) & 1u) != (instanceIndex & 1u);
  let level = lower+select(0.,1.,high);
  let blend = smoothstep(.01,.99,fract(octave));
  let weight = select(1.-blend,blend,high);
  let spacing = 32.*exp2(level);

  let farHomogeneous = uniforms.inverseViewProjection * vec4f(0.0, 0.0, 1.0, 1.0);
  let farWorld = farHomogeneous.xyz / farHomogeneous.w;
  let viewDirection = normalize(farWorld - uniforms.camera.xyz);
  let desired = spacing*1.83/f32(gridWidth);
  let columns = max(3.,round(uniforms.map.x/desired));
  let cellSpacing = uniforms.map.x/columns;
  let fieldRadius = cellSpacing*f32(gridWidth)*.5;
  let fieldCenter = uniforms.camera.xz + viewDirection.xz * zoom * .832;
  let originCell = floor((fieldCenter - vec2f(fieldRadius)) / cellSpacing);
  let cell = originCell + gridPosition;
  let key = vec2f(cell.x-floor(cell.x/columns)*columns,cell.y)+level*29.12;
  let seedFall = noiseHash(key+vec2f(5.9,19.1));
  let seedShape = noiseHash(key+vec2f(3.4,41.3));

  let columnHeight = clamp(spacing*.584,15.,5360.);
  let speed = mix(19.,33.,seedShape)*clamp(spacing/66.,1.,14.);
  let cycle = seedFall + uniforms.scene.x * speed / columnHeight;
  let start = key + vec2f(2.87,-1.23)*floor(cycle);
  let seed = vec2f(noiseHash(start),noiseHash(start+vec2f(17.6,92.4)));
  let worldXZ = (cell+seed)*cellSpacing;
  let mapUv = worldXZ / uniforms.map.xy;
  let ground = heightAt(mapUv);
  let land = landAt(mapUv);
  let lift = max(0.,roadAt(mapUv).r*255.-128.)/12.7;
  let water = SEA_LEVEL+oceanWaveHeight(worldXZ,1.-bankAt(mapUv));
  let surface = select(water,max(.73,ground)+lift,land>.45 || lift>.02);
  let impact = noiseHash(key+vec2f(31.3,17.33)) < .232;
  let life = fract(cycle);
  let duration = select(1.,.79,impact);
  let fall = max(0.,1.-life/duration);
  let altitude = fall*columnHeight;
  let direction = windAt(worldXZ)*.111;
  let bottomXZ = worldXZ-direction*altitude;
  let bottomWorld = vec3f(bottomXZ.x,surface+altitude,bottomXZ.y);
  let bottomClip = uniforms.viewProjection * vec4f(bottomWorld, 1.0);
  let exposure = clamp(min(spacing,bottomClip.w)/33.,.27,37.);
  let streakLength = mix(.29,.91,seedShape)*exposure;
  let topWorld = bottomWorld+vec3f(-direction.x,1.,-direction.y)*streakLength;
  let topClip = uniforms.viewProjection * vec4f(topWorld, 1.0);

  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[vertexIndex];
  let splash = impact && life>=duration;
  let cameraDistance = distance(fieldCenter,worldXZ);
  let rangeVisibility = (1.0 - smoothstep(fieldRadius*.646,fieldRadius*.937,cameraDistance))*weight;
  let strategicReadability = 1.-.53*smoothstep(770.,4700.,zoom);

  var output: RainOutput;
  output.effectUv = corner;
  output.impactAge = 0.0;
  output.effectKind = select(0.0, 1.0, splash);
  output.landSurface = land;

  if (splash) {
    // At ground level the disturbance stays smaller than a boot. On the
    // sea a wider, paler ring rides the same swell as the vessels.
    let age = clamp((life-duration)/.21,0.,1.);
    let size = mix(.074,.41,age)*mix(1.,.55,land)*clamp(spacing/60.,1.,5.);
    let p = worldXZ+corner*size;
    output.position = uniforms.viewProjection * vec4f(p.x,surface+mix(.062,.177,land),p.y,1.);
    output.opacity = uniforms.weather.x * rangeVisibility
      * (1.-smoothstep(196.,510.,zoom)) * (1.-age*age) * mix(.83,.43,land);
    output.depthFade = 1.;
    output.impactAge = age;
  } else {
    let topNdc = topClip.xy / max(.05,topClip.w);
    let bottomNdc = bottomClip.xy / max(.05,bottomClip.w);
    let projectedDirection = normalize((bottomNdc - topNdc)*uniforms.viewport.xy + vec2f(0.000001,0.0));
    let screenNormal = vec2f(-projectedDirection.y, projectedDirection.x);
    let clip = select(topClip,bottomClip,corner.y>0.);
    let widthPixels = mix(.56,1.05,seedShape)*uniforms.viewport.z;
    let pixelOffset = screenNormal * corner.x * widthPixels * 2.0 / uniforms.viewport.xy;
    output.position = clip + vec4f(pixelOffset * clip.w, 0.0, 0.0);
    output.opacity = uniforms.weather.x * strategicReadability * rangeVisibility
      * smoothstep(.01,.068,life)*smoothstep(.0,.043,fall)*mix(.237,.51,seedShape)
      * smoothstep(2.,5.,min(topClip.w,bottomClip.w));
    output.depthFade = mix(1.,.74,clamp(cameraDistance/fieldRadius,0.,1.));
  }
  return output;
}

@fragment
fn rainFragment(input: RainOutput) -> @location(0) vec4f {
  let rainColor = mix(vec3f(0.56, 0.64, 0.70), vec3f(0.79, 0.85, 0.86), uniforms.lighting.x);
  if (input.effectKind < 0.5) {
    let across = 1.0 - smoothstep(0.30, 1.0, abs(input.effectUv.x));
    let along = 1.0 - smoothstep(0.72, 1.0, abs(input.effectUv.y));
    let alpha = across * along * input.opacity;
    if (alpha < 0.008) { discard; }
    return vec4f(rainColor * input.depthFade, alpha);
  }

  let radius = length(input.effectUv);
  let ringRadius = mix(0.18, 0.78, input.impactAge);
  let ring = 1.0 - smoothstep(0.07, 0.17, abs(radius - ringRadius));
  let centerKick = (1.0 - smoothstep(0.0, 0.22, radius)) * (1.0 - input.impactAge);
  let alpha = (ring * 0.58 + centerKick) * input.opacity * (1.0 - input.impactAge * 0.34);
  if (alpha < 0.008) { discard; }
  let waterImpact = vec3f(0.50, 0.69, 0.78);
  let landImpact = vec3f(0.72, 0.76, 0.72);
  return vec4f(mix(waterImpact, landImpact, smoothstep(0.42, 0.62, input.landSurface)), alpha);
}
`;
