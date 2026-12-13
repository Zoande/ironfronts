import { horizonWgsl } from './horizon';
import { CAMPAIGN_FOG_TINT, WORLD_FOG_END_RATIO, WORLD_FOG_START_RATIO } from '../rendering/world-fog';

export const frameWgsl = /* wgsl */ `
struct Uniforms {
  viewProjection: mat4x4f,
  inverseViewProjection: mat4x4f,
  camera: vec4f,
  sunTime: vec4f,
  viewport: vec4f,
  map: vec4f,
  interaction: vec4f,
  terrainInfo: vec4f,
  lighting: vec4f,
  sky: vec4f,
  weather: vec4f,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
`;
export const commonWgsl = frameWgsl + /* wgsl */ `
@group(0) @binding(1) var heightTexture: texture_2d<f32>;
@group(0) @binding(2) var surfaceTexture: texture_2d<u32>;
@group(0) @binding(3) var provinceTexture: texture_2d<u32>;
@group(0) @binding(4) var materialTexture: texture_2d_array<f32>;
@group(0) @binding(5) var materialSampler: sampler;
@group(0) @binding(6) var coastTexture: texture_2d<f32>;
@group(0) @binding(7) var navigationTexture: texture_2d<f32>;
@group(0) @binding(8) var terrainNormalTexture: texture_2d<f32>;
struct SunMap { projection: mat4x4f, sampling: vec4f };
@group(0) @binding(9) var sunDepth: texture_depth_2d;
@group(0) @binding(19) var sunCompare: sampler_comparison;
@group(0) @binding(20) var<uniform> sunMap: SunMap;
@group(0) @binding(10) var provincePoliticalColorTexture: texture_2d<f32>;
@group(0) @binding(11) var diplomacyColorTexture: texture_2d<f32>;
@group(0) @binding(12) var<storage, read> visibleTerrainChunks: array<u32>;
@group(0) @binding(13) var terrainAlbedoTexture: texture_2d<f32>;
@group(0) @binding(18) var campaignFogTexture: texture_2d<f32>;
/** One texel per encoded province id: food, stone, metal, oil potential. */
fn europeEdgeFog(worldXZ: vec2f) -> f32 {
  if (uniforms.sky.w <= 0.0) { return 0.0; }
  let distanceToEdge = min(min(worldXZ.x, uniforms.map.x - worldXZ.x),
    min(worldXZ.y, uniforms.map.y - worldXZ.y));
  return 1.0 - smoothstep(0.0, uniforms.sky.w, distanceToEdge);
}

fn wrappedUv(uv: vec2f) -> vec2f {
  return vec2f(fract(uv.x + 1.0), clamp(uv.y, 0.0, 0.999999));
}

fn applyCampaignFog(color: vec3f, worldXZ: vec2f) -> vec3f {
  if (uniforms.map.w > 0.0) { return color; }
  let uv = worldXZ / uniforms.map.xy;
  let inset = vec2f(0.5) / vec2f(textureDimensions(campaignFogTexture));
  let clamped = clamp(uv, inset, vec2f(1.0) - inset);
  let fogUv = vec2f(select(fract(uv.x), clamped.x, uniforms.sky.w > 0.0), clamped.y);
  let fog = textureSampleLevel(campaignFogTexture, materialSampler, fogUv, 0.0).a;
  return mix(color, vec3f(${CAMPAIGN_FOG_TINT.map(channel => channel / 255).join(', ')}), fog);
}

fn transferOpacity(code:f32,elapsed:f32)->f32{
  if(code>=0.){return code;}
  let pair=u32(-code-1.+.5);
  return mix(f32(pair&255u),f32(pair>>8u),clamp(elapsed/.46,0.,1.))/255.;
}

fn heightAt(uvInput: vec2f) -> f32 {
  let uv = wrappedUv(uvInput);
  let dimensions = vec2i(textureDimensions(heightTexture));
  let position = uv * vec2f(dimensions) - vec2f(0.5);
  let base = vec2i(floor(position));
  let blend = fract(position);
  let x0 = ((base.x % dimensions.x) + dimensions.x) % dimensions.x;
  let x1 = (x0 + 1) % dimensions.x;
  let y0 = clamp(base.y, 0, dimensions.y - 1);
  let y1 = clamp(base.y + 1, 0, dimensions.y - 1);
  let top = mix(textureLoad(heightTexture, vec2i(x0, y0), 0).r, textureLoad(heightTexture, vec2i(x1, y0), 0).r, blend.x);
  let bottom = mix(textureLoad(heightTexture, vec2i(x0, y1), 0).r, textureLoad(heightTexture, vec2i(x1, y1), 0).r, blend.x);
  return mix(top, bottom, blend.y);
}

fn provinceAt(uvInput: vec2f) -> u32 {
  let uv = wrappedUv(uvInput);
  let dimensions = textureDimensions(provinceTexture);
  let coordinate = vec2i(min(i32(dimensions.x) - 1, i32(uv.x * f32(dimensions.x))), min(i32(dimensions.y) - 1, i32(uv.y * f32(dimensions.y))));
  return textureLoad(provinceTexture, coordinate, 0).r;
}

fn politicalColorAt(uvInput: vec2f) -> vec4f {
  let uv = wrappedUv(uvInput);
  let dimensions = textureDimensions(provincePoliticalColorTexture);
  let coordinate = vec2i(min(i32(dimensions.x) - 1, i32(uv.x * f32(dimensions.x))), min(i32(dimensions.y) - 1, i32(uv.y * f32(dimensions.y))));
  return textureLoad(provincePoliticalColorTexture, coordinate, 0);
}

fn politicalOwnerAt(uvInput: vec2f) -> u32 {
  return u32(round(politicalColorAt(uvInput).a * 255.0));
}

fn diplomacyColorFor(owner: u32) -> vec4f {
  let dimensions = textureDimensions(diplomacyColorTexture);
  let x = min(i32(owner), i32(dimensions.x) - 1);
  return textureLoad(diplomacyColorTexture, vec2i(x, 0), 0);
}

fn surfaceAt(uvInput: vec2f) -> vec4u {
  let uv = wrappedUv(uvInput);
  let dimensions = textureDimensions(surfaceTexture);
  let coordinate = vec2i(min(i32(dimensions.x) - 1, i32(uv.x * f32(dimensions.x))), min(i32(dimensions.y) - 1, i32(uv.y * f32(dimensions.y))));
  return textureLoad(surfaceTexture, coordinate, 0);
}

fn packedWaterDepth(texel: vec4u) -> f32 {
  // The blue channel is terrain variation on land and depth in water.
  return select(f32(texel.b) / 255.0, 0.0, texel.a > 0u);
}

fn waterDepthAt(uvInput: vec2f) -> f32 {
  let uv = wrappedUv(uvInput);
  let dimensions = vec2i(textureDimensions(surfaceTexture));
  let position = uv * vec2f(dimensions) - vec2f(0.5);
  let base = vec2i(floor(position));
  let blend = fract(position);
  let x0 = ((base.x % dimensions.x) + dimensions.x) % dimensions.x;
  let x1 = (x0 + 1) % dimensions.x;
  let y0 = clamp(base.y, 0, dimensions.y - 1);
  let y1 = clamp(base.y + 1, 0, dimensions.y - 1);
  let top = mix(packedWaterDepth(textureLoad(surfaceTexture, vec2i(x0, y0), 0)),
    packedWaterDepth(textureLoad(surfaceTexture, vec2i(x1, y0), 0)), blend.x);
  let bottom = mix(packedWaterDepth(textureLoad(surfaceTexture, vec2i(x0, y1), 0)),
    packedWaterDepth(textureLoad(surfaceTexture, vec2i(x1, y1), 0)), blend.x);
  return mix(top, bottom, blend.y);
}

fn bankFieldAt(uvInput: vec2f) -> vec2f { return textureSampleLevel(coastTexture, materialSampler, wrappedUv(uvInput), 0.0).rg; }
fn landAt(uvInput: vec2f) -> f32 { return bankFieldAt(uvInput).r; }
fn bankAt(uvInput: vec2f) -> f32 { return bankFieldAt(uvInput).g; }
fn navigationAt(uvInput: vec2f) -> vec4f { return textureSampleLevel(navigationTexture, materialSampler, wrappedUv(uvInput), 0.0); }
fn roadAt(uvInput: vec2f) -> vec2f { return navigationAt(uvInput).rg; }
fn waterwayFieldAt(uvInput: vec2f) -> vec2f { return navigationAt(uvInput).ba; }
fn waterwayAt(uvInput: vec2f) -> f32 { return waterwayFieldAt(uvInput).r; }
fn visualRiverAt(uvInput: vec2f) -> f32 { return waterwayFieldAt(uvInput).g; }

// The high half of the visual road channel holds clearance above a
// riverbed or embankment. The gameplay and water heightfields stay intact.
fn roadSurfaceAt(uv: vec2f) -> f32 {
  let lift = max(0.0, roadAt(uv).r * 255.0 - 128.0) / 12.7;
  return max(0.73, heightAt(uv)) + lift;
}

fn terrainNormal(uv: vec2f) -> vec3f {
  let encoded = textureSampleLevel(terrainNormalTexture, materialSampler, wrappedUv(uv), 0.0).rg;
  let normalY = sqrt(max(0.0, 1.0 - dot(encoded, encoded)));
  return normalize(vec3f(encoded.x, normalY, encoded.y));
}

fn hashColor(id: u32) -> vec3f {
  let n = f32((id * 1664525u + 1013904223u) & 1023u) / 1023.0;
  return 0.32 + 0.56 * vec3f(fract(n * 1.71), fract(n * 2.37 + 0.21), fract(n * 3.13 + 0.47));
}

fn noiseHash(point: vec2f) -> f32 {
  return fract(sin(dot(point, vec2f(127.1, 311.7))) * 43758.5453123);
}

fn valueNoise(point: vec2f) -> f32 {
  let cell = floor(point);
  let local = fract(point);
  let blend = local * local * (3.0 - 2.0 * local);
  let a = noiseHash(cell);
  let b = noiseHash(cell + vec2f(1.0, 0.0));
  let c = noiseHash(cell + vec2f(0.0, 1.0));
  let d = noiseHash(cell + vec2f(1.0, 1.0));
  return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
}

// Display-referred palette shared with the illustration and UI. The sky is
// the fill light on shaded surfaces. Key light warms as the sun drops.
fn detailMap(p: vec2f, layer: i32, metres: f32, radius: f32) -> vec3f {
  let lod = clamp(log2(max(1.0, 512.0 * radius / metres)), 0.0, 9.0);
  return textureSampleLevel(materialTexture, materialSampler, p / metres, layer, lod).rgb;
}

fn texelFootprint(pos: vec3f) -> f32 {
  return 0.86 * distance(uniforms.camera.xyz, pos) * uniforms.viewport.w;
}

fn windAt(pos: vec2f) -> vec2f {
  // One prevailing west wind for smoke, tree crowns, surface and clouds.
  return vec2f(0.94, 0.34) * (1.0 + 1.1 * uniforms.weather.x)
    * (0.90 + 0.10 * sin(uniforms.sunTime.w * 1.3 + dot(pos, vec2f(0.013, 0.052))));
}

fn cloudLight(pos: vec3f) -> f32 {
  let drift = vec2f(2.84, 1.06) * uniforms.sunTime.w;
  let p = pos.xz - drift + uniforms.sunTime.xz * (150.0 - pos.y);
  let large = textureSampleLevel(materialTexture, materialSampler, p / 1840.0, 9, 0.0).r;
  let small = textureSampleLevel(materialTexture, materialSampler, (p - drift * 0.33) / 650.0, 9, 0.0).g;
  return 1.0 - smoothstep(0.52, 0.78, large * 0.74 + small * 0.26) * 0.53;
}

fn sunlight(normalInput: vec3f, visibility: f32) -> vec3f {
  let n = normalize(normalInput);
  let rain = uniforms.weather.x;
  let twilight = uniforms.lighting.y;
  let incidence = max(dot(n, uniforms.sunTime.xyz), 0.0);
  let upper = clamp(n.y * 0.70 + 0.30, 0.0, 1.0);
  let ambient = mix(vec3f(0.42, 0.354, 0.304), vec3f(0.495, 0.565, 0.669), upper);
  let bounce = (1.0 - abs(n.y)) * vec3f(0.049, 0.035, 0.016);
  let key = mix(vec3f(0.79, 0.67, 0.48), vec3f(1.04, 0.44, 0.19), twilight);
  let day = ambient + bounce + key * incidence * visibility;
  let wet = mix(day, vec3f(0.57, 0.68, 0.755) * (0.78 + upper * 0.40), rain * 0.76);
  let moon = max(dot(n, vec3f(-0.49, 0.68, -0.54)), 0.0);
  let night = vec3f(0.19, 0.276, 0.442) + vec3f(0.23, 0.28, 0.39) * moon;
  return mix(night, wet, uniforms.lighting.x)
    + twilight * vec3f(0.136, 0.047, 0.018) * (0.4 + upper * 0.6);
}

fn surfaceLight(normalInput: vec3f) -> vec3f {
  return sunlight(normalInput, 1.0);
}

fn sunVisibility(p: vec3f, n: vec3f) -> f32 {
  if (sunMap.sampling.x < 0.001) { return 1.0; }
  let texel = sunMap.sampling.y;
  let m = sunMap.sampling.z;
  let offset = n * (0.012 + m * 0.68);
  let clip = sunMap.projection * vec4f(p + offset, 1.0);
  let uv = clip.xy * vec2f(0.5, -0.5) + 0.5;
  let fade = (1.0 - smoothstep(0.79, 0.99, max(abs(clip.x), abs(clip.y)))) * sunMap.sampling.x;
  if (fade < 0.001 || clip.z < 0.0 || clip.z > 1.0) { return 1.0; }
  let depth = clip.z - (0.014 + m * 0.48) * sunMap.sampling.w;
  var lit = 0.0;
  if (uniforms.weather.y < 1.5) {
    lit = textureSampleCompareLevel(sunDepth, sunCompare, uv, depth);
  } else {
    let a = vec2f(0.49, 0.96) * texel;
    let b = vec2f(-a.y, a.x);
    lit = 0.25 * (textureSampleCompareLevel(sunDepth, sunCompare, uv + a, depth)
      + textureSampleCompareLevel(sunDepth, sunCompare, uv - a, depth)
      + textureSampleCompareLevel(sunDepth, sunCompare, uv + b, depth)
      + textureSampleCompareLevel(sunDepth, sunCompare, uv - b, depth));
  }
  return mix(1.0, lit, fade);
}

fn lightAt(n: vec3f, p: vec3f) -> vec3f {
  return sunlight(n, cloudLight(p) * sunVisibility(p, n));
}

${horizonWgsl}
fn horizonLight(ray:vec3f)->vec3f {
  let twilight=uniforms.lighting.y;
  let sunward=max(0.,dot(normalize(ray.xz+.00001),normalize(uniforms.sunTime.xz)));
  let tint=mix(vec3f(.72,.832,.892),vec3f(.976,.901,.753),sunward*sunward);
  let amber=mix(vec3f(.667,.45,.496),vec3f(1.,.647,.354),sunward);
  let clear=mix(mix(vec3f(.097,.154,.285),tint,uniforms.lighting.x),amber,twilight*.884);
  return mix(clear,uniforms.sky.rgb*1.261,uniforms.weather.x*.78);
}

// Aerial perspective depends on depth behind the subject. Oblique views
// have one continuous horizon from distant mountains into the cloud deck.
fn atmosphere(color: vec3f, p: vec3f) -> vec3f {
  let delta = p-uniforms.camera.xyz;
  let d = length(delta);
  let range = max(120.0, uniforms.interaction.y);
  let depth = max(0.0, d - range * 0.65);
  let fog = 1.0 - exp(-depth / (114.0 + range * 1.5));
  let near = 1.0 - smoothstep(400.0, 3100.0, range);
  let ray = delta/max(.01,d);
  let skyline = smoothstep(-.148,.031,ray.y)*smoothstep(220.,820.,depth)*near;
  let amount = min(.954,fog * (.263 + near*.427 + uniforms.weather.x*.25) + .14*skyline);
  let forward=max(0.,dot(ray,uniforms.sunTime.xyz));
  let corona=pow(forward,39.)*uniforms.lighting.x*(1.-uniforms.weather.x);
  let limit = terrainRange();
  let haze = horizonLight(ray);
  let lit = mix(color,haze,amount) + corona*vec3f(.332,.168,.061)*fog;
  return mix(lit,haze,smoothstep(limit*.61,limit*.92,d));
}

fn wetSurfaceSheen(normalInput: vec3f, worldPosition: vec3f) -> vec3f {
  let normal = normalize(normalInput);
  let viewDirection = normalize(uniforms.camera.xyz - worldPosition);
  let upward = smoothstep(0.38, 0.96, normal.y);
  let grazing = pow(1.0 - max(dot(normal, viewDirection), 0.0), 3.2);
  let closeVisibility = 1.0 - smoothstep(1500.0, 3300.0, distance(uniforms.camera.xyz, worldPosition));
  return uniforms.sky.rgb * (0.075 + grazing * 0.28)
    * upward * closeVisibility * uniforms.weather.x;
}

const SEA_LEVEL = 0.35;

fn oceanWaveHeight(world: vec2f, openWater: f32) -> f32 {
  let time = uniforms.sunTime.w;
  let windWarp = valueNoise(world / 920.0 + vec2f(time * 0.006, -time * 0.004)) - 0.5;
  let directionA = normalize(vec2f(0.88 + windWarp * 0.42, 0.47 - windWarp * 0.28));
  let directionB = normalize(vec2f(-0.31 + windWarp * 0.22, 0.95));
  let packet = 0.68 + valueNoise(world / 310.0 - vec2f(time * 0.018, time * 0.011)) * 0.42;
  return (sin(dot(world, directionA) * 0.014 + time * (0.47 + windWarp * 0.08)) * 0.42
    + sin(dot(world, directionB) * 0.026 - time * 0.39 + windWarp * 2.1) * 0.24
    + sin(dot(world, normalize(directionA + directionB * 0.37)) * 0.061 + time * 0.83) * 0.08)
    * packet * smoothstep(0.04, 0.75, openWater) * mix(1.0, 1.18, uniforms.weather.x);
}

fn waterSurfaceColor(
  worldPosition: vec3f, depth: f32, shoreline: f32, riverInfluence: f32, flowRipples: vec2f,
) -> vec3f {
  let time = uniforms.sunTime.w;
  let world = worldPosition.xz;
  let radius = texelFootprint(worldPosition);
  let rain = uniforms.weather.x;
  let overview = smoothstep(1700.0, 5900.0, uniforms.interaction.y);
  let wind = vec2f(0.94, 0.34) * time * (1.0 + rain * 0.7);
  let swell = detailMap(world - wind * 1.9, 10, 124.0, radius).rgb - 0.5;
  let crest = detailMap(world - wind * 0.78, 10, 22.0, radius).rgb - 0.5;
  let chop = detailMap(world.yx + wind * 0.39, 10, 8.0, radius).rgb - 0.5;
  let sparkle = (crest.xy * 0.34 + chop.yx * 0.21) * (1.0 + rain * 0.67);
  let perturb = mix(swell.xy * 0.31, flowRipples, riverInfluence) + sparkle;
  let n = normalize(vec3f(perturb.x, 1.0, perturb.y));
  let v = normalize(uniforms.camera.xyz - worldPosition);
  let reflection = reflect(-v, n);
  let fresnel = 0.038 + 0.88 * pow(max(1.0 - dot(n, v), 0.0), 3.65);
  let sunlit = sunVisibility(worldPosition, vec3f(0.0, 1.0, 0.0));
  let light = cloudLight(worldPosition) * sunlit;
  let reflectedSun = max(0.0, dot(reflection, uniforms.sunTime.xyz));
  let sun = pow(reflectedSun, 228.0) * 1.3 + pow(reflectedSun, 11.0) * 0.26;
  let shelf = smoothstep(0.005, mix(0.34, 0.12, overview), depth);
  let shallows = mix(vec3f(0.102, 0.455, 0.465), vec3f(0.147, 0.389, 0.359), riverInfluence);
  let deep = mix(vec3f(0.014, 0.207, 0.292), vec3f(0.019, 0.104, 0.184), smoothstep(0.09, 0.98, depth));
  let sediment = smoothstep(0.49, 1.0, shoreline);
  let noise = detailMap(world + swell.xy * 3.0, 9, 318.0, radius);
  var bottom = mix(shallows, deep, shelf * 0.92 + 0.08);
  bottom = mix(bottom, vec3f(0.32, 0.48, 0.37), sediment * riverInfluence * 0.57);
  bottom *= 1.0 + ((noise.r - 0.5) * 0.31 + (noise.g - 0.5) * 0.14) * (1.0 - overview * 0.89);
  bottom *= 1.0 + swell.z * 0.14 + crest.z * 0.22 + chop.z * 0.1;
  let day = uniforms.lighting.x;
  let twilight = uniforms.lighting.y;
  let sky = mix(horizonLight(reflection), uniforms.sky.rgb, clamp(reflection.y * 1.42, 0.0, 1.0));
  let seaLight = mix(vec3f(0.29, 0.39, 0.56), vec3f(1.0), day) * (0.72 + light * 0.28);
  var color = mix(bottom * seaLight, sky, min(0.87, fresnel + 0.055 * rain));
  color += mix(vec3f(1.0, 0.90, 0.70), vec3f(1.0, 0.52, 0.19), twilight)
    * sun * (1.0 - rain * 0.74) * day * light;
  // Breaking swash. The 22-unit signed bank field stays anchored to the
  // same coast even where a low-detail grid crosses a tiny island.
  let edge = (1.0 - shoreline) * 22.0;
  let rise = edge + crest.z * 1.27 + swell.z * 1.8 + sin(time * 1.42 + noise.g * 6.28) * 0.67;
  let lace = smoothstep(0.43, 0.78, noise.b * 0.31 + crest.z + chop.y * 0.68 + 0.45);
  let foam = (1.0 - smoothstep(0.97, 3.84, rise)) * (0.18 + lace * 0.73);
  let breaker = (1.0 - smoothstep(0.024, 0.108, abs(fract(rise * 0.17 + time * 0.15) - 0.5)))
    * (1.0 - smoothstep(2.0, 12.0, edge)) * lace;
  color = mix(color, vec3f(0.83, 0.9, 0.84) * seaLight,
    min(0.98, foam + breaker * 0.55) * (1.0 - riverInfluence * 0.73) * (1.0 - overview));
  // Visible only when it reads as engraved cartography. Screen-space line
  // thickness and the minification fade keep contours from aliasing.
  let level = depth * 14.0;
  let width = clamp(radius / (uniforms.map.x / f32(textureDimensions(surfaceTexture).x) * 3.0), 0.026, 0.48);
  let contour = 1.0 - smoothstep(width * 0.12, width, abs(fract(level) - 0.5));
  let mask = smoothstep(210.0, 840.0, uniforms.interaction.y) * (1.0 - smoothstep(0.24, 0.49, width))
    * (1.0 - smoothstep(0.52, 0.95, depth)) * (1.0 - riverInfluence);
  color += vec3f(0.07, 0.165, 0.156) * contour * mask * (0.42 + day * 0.58);
  return color * (0.72 + 0.28 * sunlit);
}

fn mapWaterDepth(uv: vec2f, land: f32) -> f32 {
  return waterDepthAt(uv) * (1.0 - smoothstep(0.34, 0.74, land));
}

fn mapWaterSurfaceColor(
  worldPosition: vec3f, depth: f32, shoreline: f32, riverInfluence: f32, flowRipples: vec2f,
) -> vec3f {
  return waterSurfaceColor(worldPosition, depth, shoreline, riverInfluence, flowRipples);
}

fn applyOceanDistanceFog(color: vec3f, worldPosition: vec3f) -> vec3f {
  return atmosphere(color, worldPosition);
}

fn applyMapWaterFog(color: vec3f, worldPosition: vec3f) -> vec3f {
  let distanceFogged = applyOceanDistanceFog(color, worldPosition);
  return mix(applyCampaignFog(distanceFogged, worldPosition.xz), worldFogColor(), mapFog(worldPosition.xz));
}

fn worldFogColor() -> vec3f {
  // Keep the fully fogged edge identical to the render-pass clear color so
  // the final world geometry disappears without exposing its hard boundary.
  return uniforms.sky.rgb;
}

fn horizontalWorldFog(worldX: f32) -> f32 {
  // uniforms.camera.w stores the wrapped camera-target X. The fade window
  // follows that target, so moving sideways carries the hidden world edges
  // with the camera instead of revealing a fixed cutoff in map coordinates.
  let horizontalDistance = abs(worldX - uniforms.camera.w);
  return smoothstep(
    uniforms.map.x * ${WORLD_FOG_START_RATIO.toFixed(3)},
    uniforms.map.x * ${WORLD_FOG_END_RATIO.toFixed(3)},
    horizontalDistance
  );
}

fn mapFog(worldXZ: vec2f) -> f32 {
  return select(horizontalWorldFog(worldXZ.x), europeEdgeFog(worldXZ), uniforms.sky.w > 0.0);
}
`;
