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
  scene: vec4f, // scenery clock, reduced motion, full effects, rain grid width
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
  let k = 6.2831853 * round(uniforms.map.x * .013 / 6.2831853) / uniforms.map.x;
  return vec2f(0.94, 0.34) * (1.0 + 1.1 * uniforms.weather.x)
    * (0.90 + 0.10 * sin(uniforms.scene.x * 1.3 + dot(pos, vec2f(k, 0.052))));
}

fn cloudLight(pos: vec3f) -> f32 {
  let drift = vec2f(2.84, 1.06) * uniforms.scene.x;
  let p = pos.xz - drift + uniforms.sunTime.xz * (150.0 - pos.y);
  let large = textureSampleLevel(materialTexture, materialSampler,
    marineUv(p,vec2f(1.,0.),1840.) / 1840.0, 9, 0.0).r;
  let small = textureSampleLevel(materialTexture, materialSampler,
    marineUv(p - drift*.33,vec2f(1.,0.),650.) / 650.0, 9, 0.0).g;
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
  // A high, nearly vertical atlas view has little air between the
  // subject and its reference plane. Keep mist on the oblique skyline.
  let overhead = smoothstep(271.,1310.,range) * smoothstep(.33,.86,-ray.y);
  let amount = min(.954,fog * ((.263 + near*.427)*(1.-overhead*.72) + uniforms.weather.x*.23) + .14*skyline);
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

/** Constant wave vectors keep headings and curvature independent of the
 * absolute map coordinates. Each east-west frequency closes on the seam.
 * The deck, gangway, water mesh and cast shadows all sample the same tide. */
fn marineAxis(dir:vec2f,period:f32)->vec2f {
  let k=dir/period;
  return vec2f(round(k.x*uniforms.map.x)/uniforms.map.x,k.y);
}

fn oceanWaveHeight(world: vec2f, openWater: f32) -> f32 {
  let t = uniforms.scene.x;
  let main = dot(world,marineAxis(vec2f(.934,.357),158.)) * 6.2831853 - t*.92;
  let crossed = dot(world,marineAxis(vec2f(.531,-.847),103.)) * 6.2831853 - t*1.14;
  let low = dot(world,marineAxis(vec2f(.991,.133),274.)) * 6.2831853 - t*.56;
  let swell = .231*sin(main+.36*sin(low)) + .099*sin(crossed) + .126*sin(low);
  return swell * smoothstep(.024, .79, openWater) * (1. + uniforms.weather.x * .456);
}

fn marineUv(world: vec2f, direction: vec2f, width:f32)->vec2f {
  // Lock both components to an integer number of periods around the world.
  let axis=round(direction*uniforms.map.x/width)/uniforms.map.x;
  return vec2f(dot(world,axis),dot(world,vec2f(-axis.y,axis.x))) * width;
}

fn waveBand(world:vec2f, direction:vec2f, period:f32, radius:f32)->vec3f {
  let wave=detailMap(marineUv(world,direction,period),10,period,radius)-.5;
  let normal=direction*wave.x+vec2f(-direction.y,direction.x)*wave.y;
  return vec3f(normal,wave.z);
}

fn waterSurfaceColor(
  worldPosition: vec3f, depth: f32, shoreline: f32, riverInfluence: f32, flowRipples: vec2f,
) -> vec3f {
  let time = uniforms.scene.x;
  let world = worldPosition.xz;
  let v = normalize(uniforms.camera.xyz - worldPosition);
  let radius = texelFootprint(worldPosition);
  let rain = uniforms.weather.x;
  let day = uniforms.lighting.x;
  let twilight = uniforms.lighting.y;
  let overview = smoothstep(1700.0, 5900.0, uniforms.interaction.y);
  let atlas = smoothstep(215.,1210.,uniforms.interaction.y);
  let wind = vec2f(0.94, 0.34) * time * (1.0 + rain * 0.53);
  let large = marineUv(world,vec2f(.952,.306),312.);
  let warp = detailMap(large,9,312.,radius)-.5;
  let noise = detailMap(marineUv(world+warp.xy*9.,vec2f(.856,-.517),103.),9,103.,radius);
  // Cross two short-crested trains with the swell. Their phase speeds
  // decrease at shorter wavelengths. Filter the grazing specular response.
  let wavePixel=radius*clamp(inverseSqrt(max(.014,v.y)),1.,4.);
  let energy=(1.-riverInfluence*.51)*(1.+rain*.83);
  let local = world + warp.xy*8.46;
  let swell=waveBand(local-wind*1.44,vec2f(.903,.429),71.3,wavePixel);
  let crest=waveBand(local-wind*.732+(noise.gr-.5)*1.46,vec2f(.996,-.091),17.74,wavePixel);
  let chop=waveBand(world-wind*.347+swell.xy*.224,vec2f(.599,.801),5.41,wavePixel);
  let capillary=(crest.xy*.28+chop.xy*.212)*energy;
  let perturb=mix(swell.xy*.194*energy,flowRipples*.487,riverInfluence)+capillary;
  let n=normalize(vec3f(perturb.x,1.,perturb.y));
  let reflection=reflect(-v, n);
  let viewDot=clamp(dot(n,v),0.,1.);
  let fresnel=.022+.736*pow(1.-viewDot,4.27);
  let sunlit=sunVisibility(worldPosition,vec3f(0.,1.,0.));
  let light=cloudLight(worldPosition)*sunlit;
  let reflectedSun=max(0.0,dot(reflection,uniforms.sunTime.xyz));
  let hard=pow(reflectedSun,398.)*1.25;
  let sun=(hard+pow(reflectedSun,36.)*.225+pow(reflectedSun,8.)*.047);
  let moon=normalize(vec3f(.842,.133,-.478));
  let silver=pow(max(0.,dot(moon,reflection)),157.)*uniforms.lighting.z*.51;
  let edge = (1.0 - shoreline) * 22.0;
  let shelf = smoothstep(0.005, mix(0.34, 0.12, overview), depth);
  let trench=smoothstep(.04,.74,depth);
  let deep=mix(vec3f(.016,.175,.237),vec3f(.009,.068,.134),trench);
  let blue=mix(vec3f(.018,.226,.286),deep,shelf);
  let green=mix(vec3f(.059,.475,.436),vec3f(.126,.413,.363),noise.g);
  let shoal=1.-smoothstep(.0,.148,depth+(warp.x*.036));
  let reef=mix(blue,green,shoal*.79*(1.-atlas*.32)*(1.-overview*.51));
  let bank=mix(vec3f(.043,.297,.326),vec3f(.318,.467,.36),shoreline);
  let sediment=smoothstep(.624,.989,shoreline);
  var bottom=mix(reef,bank,riverInfluence);
  let cloudiness=1.+(warp.x*.29+(noise.g-.5)*.226)*(1.-overview*.84);
  bottom *= cloudiness*(1.+swell.z*.189+crest.z*.225+chop.z*.102);
  bottom=mix(bottom,vec3f(.427,.615,.499),sediment*(.46+.33*riverInfluence));
  let upper=mix(vec3f(.037,.069,.151),vec3f(.197,.411,.588),day);
  let sky=mix(horizonLight(reflection),mix(upper,uniforms.sky.rgb,rain*.81),
    smoothstep(.013,.65,reflection.y));
  let seaLight=mix(vec3f(.245,.342,.508),vec3f(1.),day)*(.671+light*.329);
  let surface=(bottom * seaLight) * mix(vec3f(1.),vec3f(.65,.766,.874),rain);
  let steel=vec3f(.049,.109,.138)*rain*day;
  var color=mix(surface+steel,sky,min(.862,fresnel+.066*rain));
  let glint=mix(vec3f(1.,.945,.794),vec3f(1.,.604,.284),twilight);
  // At sea level, individual moving glints break up the reflection.
  // From the map the same lobe would wash out whole bays and names.
  let sparkle = mix(sun, sun/(1. + 13.*sun)*.72, atlas);
  color += (glint*sparkle*day + vec3f(.63,.814,1.)*silver*(1.-atlas*.87))*light*(1.-rain*.871);
  // Steep open-water crests show occasional flecks, more in a squall.
  let crestHeight=.56*swell.z+.44*crest.z+.157*chop.z;
  let caps=smoothstep(.348-.127*rain,.6-.09*rain,crestHeight);
  let white=vec3f(.791,.904,.889)*seaLight;
  color=mix(color,white,caps*(.46+.43*rain)*(1.-riverInfluence)*(1.-overview));
  // Shallow caustics and foam follow the signed bank field through the
  // very same estuary pixels that transition to the river material.
  if(shoreline>.084 && overview<.998) {
    let bed=marineUv(world+crest.xy*.367+warp.xy*2.,vec2f(.934,.357),12.8);
    let water=detailMap(bed+wind*.21,11,12.8,wavePixel);
    let bubble=detailMap(bed*2.-wind*.268+chop.xy*.15,11,12.8,wavePixel*2.);
    let caustic=(water.b+.54*bubble.b)*smoothstep(.15,.83,shoreline) * (.63+.42*water.g);
    color+=vec3f(.035,.087,.078)*caustic*day*light*(1.-overview);
    let runup=edge+swell.z*.71+crest.z*.49+(noise.g-.5)*1.45+sin(time*1.28+warp.y*5.31)*.51;
    let lace=smoothstep(.16,.62,.49*water.r+bubble.g*.42+water.g*.37+chop.z*.29);
    let foam=(1.-smoothstep(.29,2.52,runup))*(.123+.76*lace);
    let curl=fract(runup*.187+time*.137+water.g*.063+noise.r*.155);
    let breaker=(1.-smoothstep(.019,.163,abs(curl-.51))) *
      (1.-smoothstep(1.63,10.64,edge)) * lace;
    let wash=min(.94, foam + breaker * .535) * (1.-riverInfluence*.786) * (1.0 - overview);
    color=mix(color,white,wash);
  }

  // Visible only when it reads as engraved cartography. Screen-space line
  // thickness and the minification fade keep contours from aliasing.
  let level = depth * 8.6;
  let width = clamp(radius / (uniforms.map.x / f32(textureDimensions(surfaceTexture).x) * 4.12), 0.015, 0.48);
  let contour = 1.0 - smoothstep(width * 0.09, width, abs(fract(level) - 0.5));
  let indexLine = select(.55, 1., fract(floor(level)/3.) < .14);
  let mask = smoothstep(210.0, 840.0, uniforms.interaction.y) * (1.0 - smoothstep(0.15, 0.41, width))
    * (1.0 - smoothstep(0.32, 0.88, depth)) * (1.0 - riverInfluence);
  color += vec3f(.045, .117, .109) * contour * mask * indexLine * (0.42 + day * 0.58);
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
