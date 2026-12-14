import { commonWgsl } from './common';

/**
 * Country names follow pre-fitted curves on the map, so zooming in makes them
 * grow on screen. They read as strategic-overview furniture — full strength only
 * at the pulled-back altitudes, fading out as the player drops toward regional
 * and province zoom (playtest F1: at one notch in they still dominated the
 * frame). Fully opaque at/above START, gone at/below END; below END the label
 * pass is skipped entirely (see renderer.ts).
 */
export const COUNTRY_LABEL_FADE_START_ALTITUDE = 1100;
export const INK_RADIUS = 18;
export const COUNTRY_LABEL_FADE_END_ALTITUDE = 430;

export const countryLabelShader = commonWgsl + /* wgsl */ `
struct CountryLabelGlyph { a: vec4f, b: vec4f, c: vec4f };
struct CountryLabelParams { glyphCount: u32, worldCopyCount: u32, unused: vec2u };
@group(1) @binding(0) var<storage, read> countryLabelGlyphs: array<CountryLabelGlyph>;
@group(1) @binding(1) var countryLabelAtlas: texture_2d<f32>;
@group(1) @binding(2) var countryLabelSampler: sampler;
@group(1) @binding(3) var<uniform> countryLabelParams: CountryLabelParams;

struct CountryLabelOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) fogVisibility: f32,
  @location(2) @interpolate(flat) ownerId: u32,
};

@vertex
fn countryLabelVertex(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> CountryLabelOutput {
  let glyphIndex = instanceIndex % countryLabelParams.glyphCount;
  let copyIndex = instanceIndex / countryLabelParams.glyphCount;
  let glyph = countryLabelGlyphs[glyphIndex];
  let corners = array<vec2f, 6>(
    vec2f(-0.5, -0.5), vec2f(0.5, -0.5), vec2f(-0.5, 0.5),
    vec2f(-0.5, 0.5), vec2f(0.5, -0.5), vec2f(0.5, 0.5),
  );
  let corner = corners[vertexIndex];
  // At the last couple of strategic zoom steps, use the cell's inner
  // padding for a slightly larger engraved face. Baselines stay fixed.
  let center=uniforms.viewProjection*vec4f(glyph.a.x+f32(i32(copyIndex)-1)*uniforms.map.x,glyph.c.z,glyph.a.y,1.);
  let zoomedOut=1.-smoothstep(12.,24.,glyph.b.y*uniforms.viewport.y/max(.1,center.w)/uniforms.viewport.z);
  let local = corner * glyph.b.xy * (1.+.117*zoomedOut);
  let tangent = glyph.a.zw;
  let crossAxis = vec2f(-tangent.y, tangent.x);
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let worldXZ = glyph.a.xy + tangent * local.x + crossAxis * local.y + vec2f(copyOffset, 0.0);
  let worldPosition = vec3f(worldXZ.x, glyph.c.z, worldXZ.y);
  var output: CountryLabelOutput;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.uv = mix(glyph.b.zw, glyph.c.xy, corner + vec2f(0.5));
  let altitudeVisibility = smoothstep(
    ${COUNTRY_LABEL_FADE_END_ALTITUDE.toFixed(1)},
    ${COUNTRY_LABEL_FADE_START_ALTITUDE.toFixed(1)},
    uniforms.camera.y
  );
  let pixelHeight = glyph.b.y * uniforms.viewport.y / max(0.1, output.position.w);
  let legibility = smoothstep(8.7, 14.8, pixelHeight / uniforms.viewport.z);
  output.fogVisibility = (1.0 - mapFog(worldXZ)) * altitudeVisibility * legibility;
  output.ownerId = u32(round(glyph.c.w));
  return output;
}

@fragment
fn countryLabelFragment(input: CountryLabelOutput) -> @location(0) vec4f {
  let texel = input.uv * vec2f(textureDimensions(countryLabelAtlas));
  let footprint = max(.5, max(length(dpdx(texel)),length(dpdy(texel))));
  let sdf = (textureSampleLevel(countryLabelAtlas,countryLabelSampler,input.uv,0.).r-.5)*${INK_RADIUS*2}.;
  let small = smoothstep(4.,14.,footprint);
  let edge = sdf/footprint + .045 + .158*small;
  let ink = smoothstep(-.58,.44,edge);
  let gold = smoothstep(-1.68,-.31,edge);
  let night = smoothstep(.34,.91,uniforms.lighting.z);
  var face = mix(vec3f(.101,.078,.067),vec3f(.975,.879,.689),night);
  let rim = mix(vec3f(1.,.912,.706),vec3f(.036,.054,.072),night);
  let diplomacy = diplomacyColorFor(input.ownerId);
  if(diplomacy.a>.75){
    face=mix(face,diplomacy.rgb*mix(.56,1.14,night),.72);
  }
  let halo=(.84-.18*small)*gold;
  let alpha=ink+halo*(1.-ink);
  let color=vec4f(mix(rim,face,ink/max(.001,alpha)),alpha*input.fogVisibility);
  if (color.a < 0.01) { discard; }
  return color;
}
`;
