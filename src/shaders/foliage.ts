/** Shared material array, immediately after alpine relief. The same
 * coverage function cuts light through branches in both render passes. */
export const FOLIAGE_SIZE = 512;
export const FOLIAGE_LAYER = 13;
export const MEADOW_RADIUS = 58.8;
export const MEADOW_RANGE = 148;
export const MEADOW_LAYER = FOLIAGE_LAYER + 1;
export const SPRAY_FLAG = 512;

export const foliageWgsl = /* wgsl */ `
fn leafMask(st: vec3f) -> vec4f {
  // Compute derivatives before any divergent branch. Restrict the last
  // level to a 16px quadrant so a lower mip cannot bleed into a neighbor.
  let footprint = vec2f(length(dpdx(st.xy)),length(dpdy(st.xy)))*${FOLIAGE_SIZE}.;
  if(st.z<.5) {return vec4f(0.,0.,0.,1.);}
  let lod=clamp(.5*log2(max(.01,footprint.x*footprint.y))-.89,0.,4.);
  let sampleAt=textureSampleLevel(materialTexture,materialSampler,st.xy,${FOLIAGE_LAYER},lod);
  if(sampleAt.a < mix(.52,.38,lod*.25)){discard;}
  return vec4f(sampleAt.rgb/max(.001,sampleAt.a),sampleAt.a);
}
`;

export const foliageCasterWgsl = /* wgsl */ `
@group(0) @binding(4) var materialTexture: texture_2d_array<f32>;
@group(0) @binding(5) var materialSampler: sampler;
${foliageWgsl}

@fragment fn shadow(@location(3) visibility:f32,@location(4) opacity:f32,@location(9) spray:vec3f) {
  let mask=leafMask(spray);
  if(visibility*opacity*mask.a < .25){discard;}
}
`;
