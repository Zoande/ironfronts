import { tileGridWgsl, TILE_MASK } from './tile-grid';
import { commonWgsl } from './common';

export const waterShader = commonWgsl + tileGridWgsl + /* wgsl */ `
struct WaterVertexInput {
  @location(0) grid: vec2f,
  @location(1) skirt: f32,
};

struct WaterVertexOutput {
  @builtin(position) position: vec4f,
  @location(0) worldPosition: vec3f,
  @location(1) mapUv: vec2f,
};

@vertex
fn waterVertex(input: WaterVertexInput, @builtin(instance_index) instanceIndex: u32) -> WaterVertexOutput {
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
  let uv = vec2f((f32(chunkX) + grid.x) / f32(chunksX), (f32(chunkY) + grid.y) / f32(chunksY));
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let xz = vec2f(uv.x * uniforms.map.x + copyOffset, uv.y * uniforms.map.y);
  let bank = bankFieldAt(uv);
  let openWater = 1.0 - max(bank.r, bank.g);
  let waveHeight = oceanWaveHeight(xz, openWater);
  let worldPosition = vec3f(xz.x, SEA_LEVEL + waveHeight, xz.y);
  var output: WaterVertexOutput;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.worldPosition = worldPosition;
  output.mapUv = uv;
  return output;
}

@fragment
fn waterFragment(input: WaterVertexOutput) -> @location(0) vec4f {
  // Solid terrain intersects this surface at the shoreline. The plane also
  // extends under river mouths so depth testing can resolve the join.
  let bank = bankFieldAt(input.mapUv);
  if (uniforms.interaction.y > 910.0 && bank.r >= 0.5) { discard; }
  let depth = mapWaterDepth(input.mapUv, bank.r);
  let debugMode = u32(uniforms.map.w + 0.5);
  if (debugMode == 6u) {
    return vec4f(0.012, 0.025, 0.032, 1.0);
  }
  if (debugMode == 7u) {
    return vec4f(mix(vec3f(0.16, 0.66, 0.82), vec3f(0.015, 0.11, 0.28), depth), 1.0);
  }
  if (debugMode == 9u) {
    return vec4f(0.025, 0.12, 0.25, 1.0);
  }
  let color = mapWaterSurfaceColor(input.worldPosition, depth, bank.g, 0.0, vec2f(0.0));
  // The scene is opaque. Before presentation, alpha zero tags open water
  // for short reflections. Subsequent opaque props replace the tag.
  let mask = select(1.0, 0.0, uniforms.weather.y >= 2. && uniforms.interaction.y < 1350. && debugMode == 0u);
  return vec4f(applyMapWaterFog(color, input.worldPosition), mask);
}
`;
