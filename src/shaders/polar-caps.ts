import { commonWgsl } from './common';

export const polarCapShader = commonWgsl + /* wgsl */ `
const POLAR_CAP_DEPTH = 2400.0;
const TAU = 6.28318530718;

struct PolarCapInput {
  @location(0) grid: vec2f,
  @location(1) skirt: f32,
};

struct PolarCapOutput {
  @builtin(position) position: vec4f,
  @location(0) worldPosition: vec3f,
  @location(1) mapX: f32,
  @location(2) progress: f32,
  @location(3) @interpolate(flat) side: f32,
};

fn polarField(mapX: f32, progress: f32, side: f32) -> f32 {
  // Circular coordinates make the procedural cap periodic across the
  // horizontal world seam while giving north and south distinct coastlines.
  let angle = mapX / uniforms.map.x * TAU;
  let circle = vec2f(cos(angle), sin(angle));
  let broad = valueNoise(circle * 2.15 + vec2f(progress * 1.75 + side * 7.3, progress * -1.25));
  let medium = valueNoise(circle * 5.4 + vec2f(progress * -3.8, progress * 4.6 + side * 5.1));
  let channel = valueNoise(circle * 8.7 + vec2f(progress * 6.3 + side * 2.9, progress * 3.1));
  let channelCut = smoothstep(0.68, 0.88, channel) * 0.23;
  return broad * 0.66 + medium * 0.34 - channelCut;
}

fn polarIceAmount(mapX: f32, progress: f32, side: f32) -> f32 {
  // The map-facing edge begins as broken shelf and pack ice, then consolidates
  // into a continent-like mass while broad water channels remain visible.
  let shelfGrowth = smoothstep(0.025, 0.32, progress);
  let threshold = mix(0.67, 0.43, shelfGrowth) + smoothstep(0.88, 1.0, progress) * 0.05;
  let shelf = smoothstep(threshold - 0.045, threshold + 0.045, polarField(mapX, progress, side));
  // A guaranteed open-ocean belt separates the generated shelf from the real
  // map, so no procedural ice can be clipped by the gameplay-world boundary.
  return shelf * smoothstep(0.09, 0.18, progress);
}

// First and second neighbours define a cracked sheet. Quantize the cell
// count, not the sample location, so the scattered floes join across X.
fn floes(uv:vec2f, count:f32) -> vec3f {
  let cell = floor(uv);
  let frac = fract(uv);
  var first = 8.;
  var second = 8.;
  var paint = .5;
  for (var j=-1; j<=1; j++) {
    for (var i=-1; i<=1; i++) {
      let offset = vec2f(f32(i),f32(j));
      let q = cell+offset;
      let key = vec2f(q.x-floor(q.x/count)*count,q.y);
      let h = fract(vec3f(key.xyx)*vec3f(.1031,.1030,.0973));
      let g = h + dot(h, h.yxz + 33.33);
      let random = fract((g.xxy+g.yzz)*g.zyx);
      let delta = offset + .145 + random.xy * .71 - frac;
      let r = dot(delta,delta);
      if (r<first) {
        second = first;
        first = r;
        paint = random.z;
      } else {
        second = min(second,r);
      }
    }
  }
  return vec3f(sqrt(second)-sqrt(first),paint,sqrt(first));
}

fn packColor(input:PolarCapOutput, water:vec3f, ice:f32) -> vec3f {
  let pos = vec2f(input.mapX, input.progress*POLAR_CAP_DEPTH + input.side * 1948.);
  let radius = texelFootprint(input.worldPosition);
  let grain = detailMap(marineUv(pos,vec2f(.42,.91),190.),12,190.,radius)-.5;
  let cove = detailMap(marineUv(pos,vec2f(.89,-.46),535.),9,535.,max(5.,radius))-.5;
  let current = pos + vec2f(75.,49.) * cove.xy + vec2f(12.,17.) * grain.rg;
  let count = round(uniforms.map.x / 129.);
  let cells = floes(current * vec2f(count/uniforms.map.x, .011), count);
  let scale = clamp(radius*.011, .012, .225);
  let threshold = smoothstep(.072,.245,input.progress + .152*cove.b + .087*cove.x + .028*grain.r);
  let shelf = clamp(.75*ice + .43*threshold + .88*cove.g + .19*grain.g,0.,1.);
  let pack = smoothstep(.308 - scale*.75,.448 + scale*.75, shelf + .42*(cells.y-.5));
  let squeeze = mix(.207,.006,smoothstep(.22,.96,shelf));
  let fracture = cells.x + grain.g * .072;
  let gap = smoothstep(squeeze-scale,squeeze+scale,fracture);
  let lip = smoothstep(squeeze+.061-scale,squeeze+.105+scale,fracture);
  let snow = smoothstep(.21,.93,shelf + .42*grain.y + .26*cove.b - .33*cells.z);
  let glacier = mix(vec3f(.229,.517,.63),vec3f(.715,.825,.858),snow);
  var top = glacier * (.878 + .179*cells.y + .13*grain.z);
  top += (.113+snow*.026)*(1.-lip)*gap;
  let face = mix(vec3f(.118,.355,.458),top,gap);
  let sheet = mix(face,top,smoothstep(.85,1.,shelf)*.61);
  let scatter = smoothstep(.81,.985,cells.y) * smoothstep(.014,.177,shelf) * (1.-pack);
  let coverage = max(pack,scatter*.84) * smoothstep(.049,.109,input.progress);
  let mask = max(coverage*(.865*gap+.135),.768*smoothstep(.814,1.,shelf));
  let bevel = vec3f(.58*grain.g,1.,.51*grain.r);
  let light = surfaceLight(normalize(bevel));
  let reflection = mix(water, vec3f(.093,.344,.403)*light, .23*threshold+.54*coverage*(1.-gap));
  let drift = mix(reflection,sheet*light,mask);
  return mix(water,drift,smoothstep(.049,.112,input.progress));
}

@vertex
fn polarCapVertex(input: PolarCapInput, @builtin(instance_index) instanceIndex: u32) -> PolarCapOutput {
  let copyIndex = instanceIndex % 3u;
  let sideIndex = instanceIndex / 3u;
  let side = f32(sideIndex);
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let mapX = input.grid.x * uniforms.map.x;
  let worldX = mapX + copyOffset;
  let direction = select(-1.0, 1.0, sideIndex == 1u);
  let boundaryZ = select(0.0, uniforms.map.y, sideIndex == 1u);
  // Eight units of water-only overlap sit beneath the real ocean surface and
  // prevent a raster crack between independently tessellated meshes.
  let worldZ = boundaryZ + direction * (input.grid.y * POLAR_CAP_DEPTH - 8.0);
  let ice = polarIceAmount(mapX, input.grid.y, side);
  let longitude = input.grid.x*TAU;
  let reliefNoise = valueNoise(vec2f(cos(longitude),sin(longitude))*11.72 + vec2f(side * 17.0, input.grid.y * 21.0));
  let iceHeight = 2.2 + ice * (6.0 + reliefNoise * 13.0) * smoothstep(0.02, 0.22, input.grid.y);
  let boundaryUv = vec2f(input.grid.x, select(0.0, 0.999999, sideIndex == 1u));
  let deepWaterBlend = smoothstep(0.0, 0.12, input.grid.y);
  let openWater = mix(1.0 - bankAt(boundaryUv), 1.0, deepWaterBlend);
  let waterHeight = SEA_LEVEL + oceanWaveHeight(vec2f(worldX, worldZ), openWater);
  let worldY = mix(waterHeight, iceHeight, ice);
  let worldPosition = vec3f(worldX, worldY, worldZ);

  var output: PolarCapOutput;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.worldPosition = worldPosition;
  output.mapX = mapX;
  output.progress = input.grid.y;
  output.side = side;
  return output;
}

@fragment
fn polarCapFragment(input: PolarCapOutput) -> @location(0) vec4f {
  let ice = polarIceAmount(input.mapX, input.progress, input.side);
  let boundaryUv = vec2f(input.mapX / uniforms.map.x, select(0.0, 0.999999, input.side > 0.5));
  let deepWaterBlend = smoothstep(0.0, 0.12, input.progress);
  let waterDepth = mix(waterDepthAt(boundaryUv), 1.0, deepWaterBlend);
  let shoreline = mix(bankAt(boundaryUv), 0.0, deepWaterBlend);
  let water = waterSurfaceColor(input.worldPosition, waterDepth, shoreline, 0.0, vec2f(0.0));

  var color = water;
  if (input.progress > .049) {
    color = packColor(input,water,ice);
    color *= mix(vec3f(1.),vec3f(.74,.80,.83),uniforms.weather.x*.30*ice);
  }

  color = applyOceanDistanceFog(color, input.worldPosition);
  let polarFog = smoothstep(0.62, 0.995, input.progress);
  let worldFog = 1.0 - (1.0 - polarFog) * (1.0 - horizontalWorldFog(input.worldPosition.x));
  return vec4f(mix(color, worldFogColor(), worldFog), 1.0);
}
`;
