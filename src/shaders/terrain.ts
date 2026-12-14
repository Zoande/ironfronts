import { groundMaterials } from './ground-materials';
import { tileGridWgsl, TILE_MASK } from './tile-grid';
import { commonWgsl } from './common';

export const POLITICAL_OVERVIEW_START_ALTITUDE = 3_000;
export const POLITICAL_OVERVIEW_FULL_ALTITUDE = 3_500;
export const POLITICAL_CLOSE_TINT_STRENGTH = 0.1;
export const POLITICAL_OVERVIEW_MAX_STRENGTH = 0.82;
export const POLITICAL_MAP_TINT_STRENGTH = 0.85;
export const DIPLOMACY_CLOSE_TINT_STRENGTH = 0.3;

export const terrainShader = commonWgsl + groundMaterials + tileGridWgsl + /* wgsl */ `
@group(0) @binding(14) var frontierTexture: texture_2d<f32>;

struct TerrainVertexInput {
  @location(0) grid: vec2f,
  @location(1) skirt: f32,
};

struct TerrainVertexOutput {
  @builtin(position) position: vec4f,
  @location(0) worldPosition: vec3f,
  @location(1) mapUv: vec2f,
  @location(2) chunkUv: vec2f,
};

@vertex
fn terrainVertex(input: TerrainVertexInput, @builtin(instance_index) instanceIndex: u32) -> TerrainVertexOutput {
  let chunksX = u32(uniforms.terrainInfo.x);
  let chunksY = u32(uniforms.terrainInfo.y);
  let chunksPerWorld = chunksX * chunksY;
  let code = visibleTerrainChunks[instanceIndex];
  let visibleChunk = code & ${TILE_MASK}u;
  let grid=tileUv(code,input.grid);
  let copyIndex = visibleChunk / chunksPerWorld;
  let chunkIndex = visibleChunk % chunksPerWorld;
  let chunkX = chunkIndex % chunksX;
  let chunkY = chunkIndex / chunksX;
  let mapUv = vec2f(
    (f32(chunkX) + grid.x) / f32(chunksX),
    (f32(chunkY) + grid.y) / f32(chunksY)
  );
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let landCoverage = landAt(mapUv);
  let height = heightAt(mapUv);
  // Extend coastal terrain into the seabed. The water plane can then meet
  // the solid slope even when an oblique camera can see under the contour.
  let coastalBed = mix(-1.6, SEA_LEVEL - 0.20, smoothstep(0.0, 0.50, landCoverage));
  var ground = mix(min(height, coastalBed), height, smoothstep(0.43, 0.76, landCoverage));
  if (ground < SEA_LEVEL + 0.38 && landCoverage > 0.48) {
    let channels = waterwayFieldAt(mapUv);
    let dryBank = smoothstep(0.48, 0.80, landCoverage) * (1.0 - smoothstep(0.28, 0.66, max(channels.r, channels.g)));
    ground = max(ground, mix(-1.6, SEA_LEVEL + 0.38, dryBank));
  }
  // The finest mesh cuts into the ocean. At country scale one coarse
  // triangle can span several islands. Resolve the waterline per pixel.
  let atlas = smoothstep(425.0, 930.0, uniforms.interaction.y);
  ground = mix(ground, max(ground, SEA_LEVEL + 0.12), atlas);
  let worldPosition = vec3f(
    mapUv.x * uniforms.map.x + copyOffset,
    ground - input.skirt * select(0.,36.,any(grid==vec2f(0))||any(grid==vec2f(1))),
    mapUv.y * uniforms.map.y
  );
  var output: TerrainVertexOutput;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.worldPosition = worldPosition;
  output.mapUv = mapUv;
  output.chunkUv = grid;
  return output;
}

fn campaignTint(uv: vec2f, base: vec3f, night: f32) -> vec3f {
  if (uniforms.interaction.z < 0.5 || uniforms.map.w > 0.5) { return base; }
  let politicalColor = politicalColorAt(uv);
  let owner = u32(round(politicalColor.a * 255.0));
  if (owner == 0u) { return base; }
  let diplomacyMode = uniforms.interaction.z > 2.5;
  let politicalMode = uniforms.interaction.z > 1.5 && !diplomacyMode;
  let diplomacyColor = diplomacyColorFor(owner);
  let isPlayer = diplomacyColor.a > 0.25 && diplomacyColor.a < 0.75;
  let hasRelationship = diplomacyColor.a > 0.75;
  let overview = smoothstep(
    ${POLITICAL_OVERVIEW_START_ALTITUDE.toFixed(1)},
    ${POLITICAL_OVERVIEW_FULL_ALTITUDE.toFixed(1)}, uniforms.camera.y
  );
  // Use different national washes for unaligned neighbours in the landscape.
  // Reserve the player and relationship colours in every map mode.
  let accent = select(politicalColor.rgb, diplomacyColor.rgb, diplomacyMode || isPlayer || hasRelationship);
  let luma = dot(base, vec3f(0.25, 0.65, 0.10));
  let tintLuma = max(dot(accent, vec3f(0.25, 0.65, 0.10)), 0.12);
  let wash = min(accent * (0.19 + luma * 0.81 / tintLuma), vec3f(1.0));
  let solid = accent * (0.82 + (luma - 0.35) * 0.90);
  let visibility = smoothstep(230.0, 2180.0, uniforms.interaction.y);
  var strength = ${POLITICAL_CLOSE_TINT_STRENGTH.toFixed(2)} * (0.27 + visibility * 4.12);
  if (isPlayer) { strength = 0.092 + visibility * 0.46; }
  if (hasRelationship) { strength = ${DIPLOMACY_CLOSE_TINT_STRENGTH.toFixed(2)} + visibility * 0.31; }
  strength = mix(strength, ${POLITICAL_OVERVIEW_MAX_STRENGTH.toFixed(2)}, overview);
  if (politicalMode || diplomacyMode) { strength = ${POLITICAL_MAP_TINT_STRENGTH.toFixed(2)}; }
  let legibility = max(overview, select(0.0, 1.0, politicalMode || diplomacyMode));
  let tint = mix(wash, solid, legibility * 0.85);
  let nightMapCompensation = night * legibility * 0.52;
  let readableCountryColor = min(accent * (0.46 / tintLuma), vec3f(1.0));
  var dyed = mix(base, mix(tint, readableCountryColor, nightMapCompensation), strength);
  // A hand-coloured edge beside the engraved keyline, on each country's
  // own side. At street scale let the ground take over completely.
  let distance = uniforms.interaction.y;
  if (uniforms.interaction.w == 1.0 && distance > 112.) {
    let edge = 0.5 / vec2f(textureDimensions(frontierTexture));
    let safeUv = clamp(uv,vec2f(select(0.,edge.x,uniforms.sky.w>0.),edge.y),
      vec2f(select(1.,1.-edge.x,uniforms.sky.w>0.),1.-edge.y));
    let reach = textureSampleLevel(frontierTexture,materialSampler,safeUv,0.).r;
    let spread = mix(.29, 1., smoothstep(380.,2170.,distance));
    let pigment = 1. - smoothstep(.02,1.,(1.-reach)/spread);
    let weight = pigment * smoothstep(112.,470.,distance) * (1.-.46*legibility);
    let hue = max(vec3f(0.), accent*1.72-tintLuma*.72);
    let edgeColor = mix(hue * (.64 + luma*.39), readableCountryColor*.74, night);
    dyed = mix(dyed, edgeColor, weight * .84) * (1. - weight*.22);
  }
  return dyed;
}

@fragment
fn terrainFragment(input: TerrainVertexOutput) -> @location(0) vec4f {
  let bankField = bankFieldAt(input.mapUv);
  let p = input.worldPosition;
  let radius = texelFootprint(p);
  let normal = terrainNormal(input.mapUv);
  let navigation = navigationAt(input.mapUv);
  let roadData = navigation.rg;
  let elevation = p.y;
  let distanceToCamera = distance(uniforms.camera.xyz, p);
  let slope = length(normal.xz);
  let surface = surfaceAt(input.mapUv);
  let biome = surface.g;
  let dry = biome == 1u || biome == 7u;
  let cold = biome == 6u || biome == 8u;
  let texel = 1.0 / vec2f(textureDimensions(terrainAlbedoTexture));
  let lod = clamp(log2(max(1.0, radius / (uniforms.map.x * texel.x))), 0.0, 6.0);
  let broad = detailMap(p.xz, 9, 382.0, radius);
  // Soften the biome edges, then break their outlines with small features.
  let jitter = (broad.xy - 0.5) * 5.2 * (1.0 - bankField.g);
  let bakedSurface = textureSampleLevel(terrainAlbedoTexture, materialSampler,
    wrappedUv(input.mapUv + jitter / uniforms.map.xy), lod);
  let explicitBank = smoothstep(410.0, 910.0, uniforms.interaction.y);
  if (bankField.r < max(0.001, 0.5 * explicitBank) && (p.y < -1.0 || explicitBank > 0.04)) { discard; }
  var baseColor = pow(max(vec3f(0.0001), bakedSurface.rgb), vec3f(0.46));
  let roughness = detailMap(p.xz, 9, 87.0, radius);
  let cracks = detailMap(p.xz + p.y * vec2f(0.12, -0.21), 9, 34.0, radius);
  let field = input.mapUv * uniforms.map.xy;
  let coverage = coverAt(input.mapUv + (jitter + (cracks.rg - 0.5) * 1.7) / uniforms.map.xy);
  let town = clamp(pavingAmount(coverage) + (roughness.g - 0.5) * 0.21, 0.0, 1.0);
  let canopy = smoothstep(0.06, 0.76, -coverage.z);
  let closeTrees = 1.0 - smoothstep(930.0, 2750.0, distanceToCamera);
  let near = 1.0 - smoothstep(0.19, 1.11, radius);
  // Exposed ridges carry a broken, layered rock normal. A coarser scale
  // stays legible when individual boulders become subpixel. Keep talus
  // away from water, streets and the relatively flat cultivated foothills.
  let stone = smoothstep(0.052, 0.32, slope + coverage.y * 0.19 + (roughness.b - 0.61) * 0.068)
    * (1.0 - smoothstep(0.53, 0.94, bankField.g)) * (1.0 - roadData.g * 0.76);
  let eroded = smoothstep(0.38, 0.82, roughness.b * 0.66 + cracks.b * 0.34);
  let micro = (roughness.xy - 0.5) * 0.71 + (cracks.rg - 0.5) * 0.54;
  var relief = normal.xz * (1.62 + stone * 0.92) + micro * (0.18 + stone * 0.74);
  let crown = mix(vec3f(0.151,0.262,0.173), vec3f(0.46,0.50,0.211), cracks.g);
  baseColor = mix(baseColor, crown * (0.77 + roughness.b * 0.32), canopy * (0.87 - 0.17 * closeTrees));
  baseColor *= vec3f(1.0,0.985,0.948);
  if (stone > 0.012) {
    let mass = field + vec2f(0.38,-0.79)*elevation + (broad.xy-0.5)*12.0;
    let face = detailMap(mass, 7, 113.0, radius) - 0.5;
    let ledge = detailMap(mass + (cracks.xy-0.5)*0.28, 7, 22.0, radius) - 0.5;
    let sunward = normal.x * (-0.15) - normal.z * 0.48;
    let pale = smoothstep(0.47, 0.73, baseColor.b + (eroded-0.5)*0.29 - slope*0.26 + sunward + face.b*0.52);
    let cleft = face.b*1.21 + ledge.b*0.83 + (eroded-0.5)*0.186;
    let ochre = select(vec3f(0.677,0.565,0.402),vec3f(0.758,0.585,0.386),dry);
    let rock = mix(vec3f(0.253,0.27,0.307), ochre, smoothstep(0.13,0.91,roughness.g+cleft*0.5));
    let scree = rock * clamp(1.0+cleft,0.46,1.55);
    let snow = vec3f(0.838,0.86,0.895) * (0.979 + cleft * 0.21);
    baseColor = mix(baseColor, mix(scree,snow,pale), stone * 0.89);
    relief += (face.xy * 1.57 + ledge.xy * 1.04) * stone * (1.0 - pale * 0.74);
  }
  if (uniforms.interaction.y < 4200.0) {
    let uv = farmlandUv(field);
    let fields = detailMap(uv * 268.0, 8, 268.0, radius);
    let cover = cultivation(coverage, broad.g + (roughness.r - 0.5) * 0.27,
      elevation, slope, bankField.g, roadData.g) * (1.0 - smoothstep(1050.0, 3500.0, uniforms.interaction.y));
    let meadow = fields * mix(vec3f(0.75, 0.864, 0.78), vec3f(1.18, 1.055, 0.928), broad.r);
    let till = (1.0 - town) * (1.0 - stone) * select(1.0,0.0,cold || dry);
    let pasture = mix(vec3f(0.241,0.321,0.133),vec3f(0.691,0.613,0.297),roughness.r);
    baseColor = mix(baseColor, pasture, till * 0.49 * (1.0-canopy));
    baseColor = mix(baseColor, meadow * (1.0 + (cracks.r - 0.5) * 0.22), cover);
    let strand = smoothstep(0.63, 0.96, bankField.g + (roughness.r - 0.5) * 0.15)
      * (1.0 - smoothstep(1.9, 4.0, elevation)) * (1.0 - stone * 0.67);
    let sand = mix(vec3f(0.484,0.397,0.244),vec3f(0.88,0.804,0.623),smoothstep(.55,.96,bankField.r));
    baseColor = mix(baseColor, sand, strand * 0.91);
    if (near > 0.01) {
      // Decouple the small crop leaves from the broader holding. Each
      // plot is sown along its own axis. Band-limit the rows at distance.
      let noise = detailMap(field, 9, 11.0, radius);
      let division = detailMap(uv * 268.0, 5, 268.0, radius);
      let phase = mix(uv.y,uv.x,smoothstep(.22,.78,division.g)) * 2676.637 + (noise.b - 0.5)*1.58;
      let rows = cover * (1.0-smoothstep(0.093,0.298,radius)) * (1.0-division.r);
      let stalks = (1.0 - max(strand,town)) * till;
      let grass = detailMap(field + (noise.xy - .5) * .104, 0, 10.77, radius) - .5;
      let gravel = detailMap(field, 1, 10.21, radius) - .5;
      let grain = mix(gravel,grass,stalks);
      baseColor *= 1.0 + (grain.b * .67 + (noise.g-.5)*.216 + (noise.b-.54)*.133) * near
        + rows * (sin(phase)*.078 - .07*division.r);
      relief += grain.rg * mix(.26,.64,stalks) * near + vec2f(cos(phase)*.096*rows);
      let shoulder = smoothstep(0.16, 0.46, roadData.g + (noise.r - 0.5) * .21);
      baseColor *= 1.0 - shoulder * 0.21 * near * (1.0-town);
    }
  }
  if (town > 0.03) {
    let blocks = courtyard(field, radius);
    let patina = smoothstep(.16,.88,.48 + (roughness.g-.5)*.73 + (cracks.r-.5)*.53);
    let pavement = mix(vec3f(.355,.321,.28), vec3f(.684,.637,.542), patina) *
      (1.025 + blocks.b * .89 * near + (cracks.b-.55)*.101);
    let atlasTile = mix(vec3f(0.49,0.351,0.28), vec3f(0.696,0.525,0.37), roughness.b);
    baseColor = mix(baseColor, mix(atlasTile, pavement, closeTrees), town * 0.94);
    relief += blocks.xy * 0.58 * near * town;
  }
  // The actual road ribbon owns the near view. Its wider bank and an
  // antialiased ground trace continue through the transition to the atlas.
  let verge = max(roadData.g * 0.73, roadData.r) * (1.0 - smoothstep(2400.0, 4400.0, distanceToCamera));
  let worn = vec3f(0.725, 0.591, 0.393) * (0.85 + roughness.y * 0.31);
  baseColor = mix(baseColor, worn, verge * (0.16 + 0.23 * smoothstep(880.0, 1850.0, distanceToCamera)));
  baseColor *= 0.25 + 0.75 * bakedSurface.a;
  baseColor *= mix(vec3f(1.0), vec3f(0.84, 0.86, 0.88), uniforms.weather.x);
  let shadeNormal = normalize(vec3f(relief.x, normal.y, relief.y));
  var lit = baseColor * lightAt(shadeNormal, p);
  lit += vec3f(0.046, 0.064, 0.088) * (1.0 - shadeNormal.y) * uniforms.lighting.x;
  lit += wetSurfaceSheen(shadeNormal, p) * (0.31 + roadData.g * 0.55);
  lit = campaignTint(input.mapUv, lit, uniforms.lighting.z);

  let debugMode = u32(uniforms.map.w + 0.5);
  if (debugMode == 1u) {
    let h = elevation / max(1.0, uniforms.map.z);
    lit = vec3f(h);
  } else if (debugMode == 2u) {
    let palette = array<vec3f, 5>(
      vec3f(0.40, 0.68, 0.32), vec3f(0.67, 0.58, 0.31), vec3f(0.58, 0.57, 0.55),
      vec3f(0.12, 0.42, 0.20), vec3f(0.53, 0.48, 0.43)
    );
    lit = palette[min(surface.r, 4u)];
  } else if (debugMode == 3u) {
    lit = hashColor(provinceAt(input.mapUv));
  } else if (debugMode == 4u) {
    lit = normal * 0.5 + 0.5;
  } else if (debugMode == 5u) {
    let steepness = clamp((1.0 - normal.y) * 7.5, 0.0, 1.0);
    lit = mix(vec3f(0.08, 0.31, 0.22), vec3f(0.96, 0.22, 0.08), smoothstep(0.08, 0.82, steepness));
  } else if (debugMode == 6u) {
    let channels = navigation.ba;
    lit = vec3f(0.025, 0.035, 0.038);
    lit = mix(lit, vec3f(0.04, 0.88, 0.98), channels.r);
    lit = mix(lit, vec3f(0.18, 0.48, 0.98), channels.g * (1.0 - channels.r));
  } else if (debugMode == 7u) {
    let coast = landAt(input.mapUv);
    lit = mix(vec3f(0.74, 0.42, 0.16), vec3f(0.16, 0.62, 0.30), smoothstep(0.52, 0.96, coast));
  } else if (debugMode == 8u) {
    let footprint = max(roadData.r, roadData.g * 0.62);
    lit = mix(vec3f(0.025, 0.03, 0.032), mix(vec3f(0.94, 0.62, 0.10), vec3f(0.95, 0.18, 0.08), roadData.r), footprint);
  } else if (debugMode == 9u) {
    let channels = navigation.ba;
    let roadSignal = max(roadData.r, roadData.g * 0.45);
    lit = vec3f(0.15, 0.17, 0.16);
    lit = mix(lit, vec3f(0.96, 0.61, 0.12), roadSignal);
    lit = mix(lit, vec3f(0.02, 0.77, 0.96), channels.r);
    lit = mix(lit, vec3f(0.18, 0.48, 0.98), channels.g * (1.0 - channels.r));

  }

  if (uniforms.terrainInfo.w > 0.5) {
    let grid = min(abs(fract(input.chunkUv.x * 32.0) - 0.5), abs(fract(input.chunkUv.y * 32.0) - 0.5));
    lit = mix(vec3f(0.06, 0.11, 0.1), lit, smoothstep(0.005, 0.035, grid));
  }

  let distanceFogged = atmosphere(lit, p);
  return vec4f(mix(applyCampaignFog(distanceFogged, input.worldPosition.xz), worldFogColor(), mapFog(input.worldPosition.xz)), 1.0);
}
`;
