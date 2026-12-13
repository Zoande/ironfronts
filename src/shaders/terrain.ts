import { tileGridWgsl, TILE_MASK } from './tile-grid';
import { commonWgsl } from './common';

export const POLITICAL_OVERVIEW_START_ALTITUDE = 3_000;
export const POLITICAL_OVERVIEW_FULL_ALTITUDE = 3_500;
export const POLITICAL_CLOSE_TINT_STRENGTH = 0.1;
export const POLITICAL_OVERVIEW_MAX_STRENGTH = 0.82;
export const POLITICAL_MAP_TINT_STRENGTH = 0.85;
export const DIPLOMACY_CLOSE_TINT_STRENGTH = 0.3;

export const terrainShader = commonWgsl + tileGridWgsl + /* wgsl */ `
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

fn farmlandUv(p: vec2f) -> vec2f {
  // Choose integral repeats in X to line up the first and last world copy.
  let basis = round(uniforms.map.xx / vec2f(278.0, 980.0)) / uniforms.map.x;
  let uv = vec2f(dot(p, basis), dot(p, vec2f(-basis.y, basis.x)));
  return uv + vec2f(sin(uv.y * 3.14159), cos(uv.x * 3.14159)) * 0.045;
}

// Smooth the occupancy masks across biome boundaries. The filters for
// colour alone cannot soften the edge of a categorical material.
fn groundCover(uv: vec2f) -> vec3f {
  let s = surfaceAt(uv);
  let farm = (s.r == 0u || s.r == 1u) && s.g != 1u && s.g < 6u && s.a > 0u;
  let siteAmount = select(0.0, (f32(s.b) - 128.0) / 127.0, s.a > 0u && uniforms.terrainInfo.z > 0.0);
  return vec3f(select(0.0, select(0.93, 0.51, s.r == 1u), farm), select(0.0, 1.0, s.r == 2u), siteAmount);
}

fn coverAt(uv: vec2f) -> vec3f {
  let cell = 1.0 / vec2f(textureDimensions(surfaceTexture));
  let p = uv / cell - 0.5;
  let a = (floor(p) + 0.5) * cell;
  return mix(mix(groundCover(a), groundCover(a + vec2f(cell.x, 0.0)), fract(p.x)),
    mix(groundCover(a + vec2f(0.0, cell.y)), groundCover(a + cell), fract(p.x)), fract(p.y));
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
  let wash = min(accent * (0.32 + luma * 0.68 / tintLuma), vec3f(1.0));
  let solid = accent * (0.78 + (luma - 0.35) * 0.64);
  let visibility = smoothstep(110.0, 1650.0, uniforms.interaction.y);
  var strength = ${POLITICAL_CLOSE_TINT_STRENGTH.toFixed(2)} * (0.36 + visibility * 1.8);
  if (isPlayer) { strength = 0.13 + visibility * 0.21; }
  if (hasRelationship) { strength = ${DIPLOMACY_CLOSE_TINT_STRENGTH.toFixed(2)} + visibility * 0.2; }
  strength = mix(strength, ${POLITICAL_OVERVIEW_MAX_STRENGTH.toFixed(2)}, overview);
  if (politicalMode || diplomacyMode) { strength = ${POLITICAL_MAP_TINT_STRENGTH.toFixed(2)}; }
  let legibility = max(overview, select(0.0, 1.0, politicalMode || diplomacyMode));
  let tint = mix(wash, solid, legibility * 0.85);
  let nightMapCompensation = night * legibility * 0.52;
  let readableCountryColor = min(accent * (0.46 / tintLuma), vec3f(1.0));
  return mix(base, mix(tint, readableCountryColor, nightMapCompensation), strength);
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
  let terrain = surface.r;
  let biome = surface.g;
  let dry = biome == 1u || biome == 7u;
  let cold = biome == 6u || biome == 8u;
  let woods = terrain == 3u;
  let urban = terrain == 4u;
  let mountain = terrain == 2u;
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
  let coverage = coverAt(input.mapUv + (jitter + (cracks.rg - 0.5) * 1.7) / uniforms.map.xy);
  let stone = smoothstep(0.135, 0.45, slope + coverage.y * 0.175);
  let eroded = smoothstep(0.38, 0.82, roughness.b * 0.66 + cracks.b * 0.34);
  let rock = mix(vec3f(0.33, 0.315, 0.312), vec3f(0.66, 0.575, 0.464), roughness.g);
  let pale = smoothstep(0.58, 0.87, baseColor.b);
  baseColor = mix(baseColor, rock, stone * (1.0 - pale) * (0.14 + eroded * 0.32));
  baseColor *= 1.0 + stone * (eroded - 0.43) * 0.27;
  if (uniforms.interaction.y < 4200.0) {
    let terrainDetail = select(select(select(0, 3, woods), 2, dry), 4, mountain || slope > 0.36);
    let layer = select(select(terrainDetail, 5, cold), 6, urban);
    let grain = detailMap(p.xz + jitter * 0.19, layer, 22.0, radius);
    let sand = detailMap(p.xz, 7, 17.0, radius);
    let noise = detailMap(p.xz, 9, 11.0, radius);
    let uv = farmlandUv(p.xz);
    let fields = detailMap(uv * 268.0, 8, 268.0, radius);
    let stubble = sin(uv.x * 1924.0) * sin(uv.y * 23.0) * 0.047 * (1.0 - smoothstep(0.12, 0.34, radius));
    let fertility = smoothstep(0.18, 0.51, broad.g + (roughness.r - 0.5) * 0.27);
    let arable = (1.0 - smoothstep(0.065, 0.29, slope)) * (1.0 - smoothstep(18.0, 34.0, elevation))
      * (1.0 - smoothstep(0.36, 0.82, bankField.g))
      * (1.0 - smoothstep(0.22, 0.73, roadData.g));
    let landUse = coverage.x * (1.0 - smoothstep(0.04, 0.56, abs(coverage.z)));
    let cover = arable * fertility * landUse * (1.0 - smoothstep(1050.0, 3500.0, uniforms.interaction.y));
    let meadow = fields * mix(vec3f(0.82, 0.97, 0.89), vec3f(1.13, 1.06, 1.03), broad.r);
    baseColor = mix(baseColor, meadow * (1.0 + stubble + (cracks.r - 0.5) * 0.18), cover);
    let strand = smoothstep(0.63, 0.96, bankField.g + (roughness.r - 0.5) * 0.15)
      * (1.0 - smoothstep(1.9, 4.0, elevation)) * (1.0 - stone * 0.67);
    baseColor = mix(baseColor, mix(sand, vec3f(0.828, 0.739, 0.565), 0.6), strand * 0.91);
    let grainLuma = dot(grain, vec3f(0.28, 0.61, 0.11));
    let normalization = select(select(select(0.51, 0.33, woods), 0.67, dry), 0.53, mountain || urban || cold);
    let closeDetail = 1.0 - smoothstep(0.41, 2.42, radius);
    baseColor *= 1.0 + (grainLuma - normalization) * (0.31 + closeDetail * 0.24)
      + ((noise.r - 0.5) * 0.13 + (noise.b - 0.54) * 0.084) * closeDetail;
  }
  // Canopy and built-up masks follow the same plots as the instanced
  // meshes. At atlas height retain their mass after individual roofs fade.
  let town = smoothstep(0.16, 0.88, coverage.z + (roughness.g - 0.5) * 0.21);
  let canopy = smoothstep(0.06, 0.76, -coverage.z);
  let crown = mix(vec3f(0.169,0.27,0.166), vec3f(0.47,0.52,0.247), cracks.g);
  let closeTrees = 1.0 - smoothstep(930.0, 2750.0, distanceToCamera);
  baseColor = mix(baseColor, crown * (0.8 + roughness.b * 0.27), canopy * (0.79 - 0.13 * closeTrees));
  if (town > 0.001) {
    let course = vec2f(dot(p.xz, vec2f(1.09,0.52)),dot(p.xz,vec2f(-0.88,1.92)));
    let joints = course + vec2f(floor(course.y) * 0.5, 0.0);
    let rel = abs(fract(joints) - 0.5);
    let gap = smoothstep(0.411, 0.492, max(rel.x,rel.y));
    let stonework = (noiseHash(floor(joints)) * 0.089 - gap * 0.17) * (1.0 - smoothstep(0.038,0.24,radius));
    let pavement = mix(vec3f(0.48,0.412,0.322), vec3f(0.753,0.699,0.592), roughness.g) *
      (0.94 + stonework + (cracks.r - 0.43) * 0.26);
    let atlasTile = mix(vec3f(0.49,0.351,0.28), vec3f(0.696,0.525,0.37), roughness.b);
    baseColor = mix(baseColor, mix(atlasTile, pavement, closeTrees), town * 0.94);
  }
  // The actual road ribbon owns the near view. Its wider bank and an
  // antialiased ground trace continue through the transition to the atlas.
  let verge = max(roadData.g * 0.73, roadData.r) * (1.0 - smoothstep(2400.0, 4400.0, distanceToCamera));
  let worn = vec3f(0.725, 0.591, 0.393) * (0.85 + roughness.y * 0.31);
  baseColor = mix(baseColor, worn, verge * (0.32 + 0.48 * smoothstep(880.0, 1850.0, distanceToCamera)));
  baseColor *= 0.25 + 0.75 * bakedSurface.a;
  baseColor *= mix(vec3f(1.0), vec3f(0.84, 0.86, 0.88), uniforms.weather.x);
  let micro = (roughness.xy - 0.5) * 0.71 + (cracks.rg - 0.5) * 0.54;
  let relief = normal.xz * (1.37 + stone * 0.46) + micro * (0.094 + stone * 1.25);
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
    lit = palette[min(terrain, 4u)];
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
