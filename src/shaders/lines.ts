import { ROUTE_DETAIL_LIMIT, ROUTE_FACETS, ROUTE_FULL, ROUTE_NEAR } from './order-style';
import { commonWgsl } from './common';

export const lineShader = commonWgsl + /* wgsl */ `
struct LineRecord { a: vec4f, b: vec4f };
struct LineParams { count: u32, mode: u32, enabled: u32, padding: u32 };
@group(1) @binding(0) var<storage, read> lines: array<LineRecord>;
@group(1) @binding(1) var<uniform> lineParams: LineParams;

struct LineOutput {
  @builtin(position) position: vec4f,
  @location(0) outerColor: vec4f,
  @location(1) fogVisibility: f32,
  @location(2) innerColor: vec4f,
  @location(3) lineSide: f32,
  @location(4) @interpolate(flat) countryCasing: f32,
  @location(5) mapUv: vec2f,
  @location(6) @interpolate(flat) borderMode: f32,
  // Plain (non-hovered/non-selected) country-boundary segments only: two probe
  // UVs a few world units either side of the line, for the fragment stage to
  // test against the player's own country (the political/diplomacy textures
  // are fragment-visibility-only, so the probe positions are computed here in
  // the vertex stage but sampled down in lineFragment).
  @location(7) @interpolate(flat) ownBorderCandidate: f32,
  @location(8) @interpolate(flat) sideUvA: vec2f,
  @location(9) @interpolate(flat) sideUvB: vec2f,
  @location(10) ribbon: vec2f,
};

@vertex
fn lineVertex(@builtin(vertex_index) vertexIndex: u32, @builtin(instance_index) instanceIndex: u32) -> LineOutput {
  let copyIndex = instanceIndex / lineParams.count;
  let line = lines[instanceIndex % lineParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  // A short strip of facets follows the same bridge deck as a vehicle.
  // Never project the end of a wing onto a nearby roof or the riverbed.
  let route = lineParams.mode == 3u;
  let queued = line.b.y < 0.0;
  let wing = route && !queued && (u32(line.b.w) & 1u) != 0u;
  let facets = select(1., ${ROUTE_FACETS}.0, route && !wing && uniforms.interaction.y < ${ROUTE_DETAIL_LIMIT}.0);
  let part = f32(vertexIndex / 6u);
  let a = mix(line.a.xy,line.a.zw,part/facets);
  let b = mix(line.a.xy,line.a.zw,(part+1.)/facets);
  let uv0 = a/uniforms.map.xy;
  let uv1 = b/uniforms.map.xy;
  var height0 = 0.0;
  var height1 = 0.0;
  if (lineParams.mode == 0u) {
    height0 = abs(line.b.z) - 0.45;
    height1 = line.b.w + 0.55;
  } else if (lineParams.mode == 1u) {
    height0 = heightAt(uv0) + 1.8;
    height1 = heightAt(uv1) + 1.8;
    if (line.b.x < 0.5) {
      height0 = 1.7;
      height1 = 1.7;
    }
  } else if (lineParams.mode == 2u) {
    height0 = line.b.x + 2.35;
    height1 = line.b.y + 2.35;
  } else if (lineParams.mode == 3u) {
    // Order route: drape along the terrain a touch above the road surface.
    height0 = roadSurfaceAt(uv0) + .205;
    height1 = roadSurfaceAt(uv1) + .205;
    if (wing) { height0 = height1; }
  }
  let world0 = vec3f(a.x + copyOffset, height0, a.y);
  let world1 = vec3f(b.x + copyOffset, height1, b.y);
  let clip0 = uniforms.viewProjection * vec4f(world0, 1.0);
  let clip1 = uniforms.viewProjection * vec4f(world1, 1.0);
  let ndc0 = clip0.xy / clip0.w;
  let ndc1 = clip1.xy / clip1.w;
  let direction = normalize((ndc1 - ndc0) * uniforms.viewport.xy + vec2f(0.000001, 0.0));
  let normal = vec2f(-direction.y, direction.x);

  let endpoint = array<u32, 6>(0u, 1u, 0u, 0u, 1u, 1u)[vertexIndex % 6u];
  let side = array<f32, 6>(-1.0, -1.0, 1.0, 1.0, -1.0, 1.0)[vertexIndex % 6u];
  let hoverId = uniforms.interaction.x;
  let hovered = hoverId > 0.5 && (abs(line.b.x - hoverId) < 0.5 || abs(line.b.y - hoverId) < 0.5);
  // weather.w carries the encoded selected province id (0 = none). A selected
  // province gets the strongest border treatment in the hierarchy: above
  // hover, and it does not recede at overview zoom.
  let selectedId = uniforms.weather.w;
  let selected = selectedId > 0.5 && (abs(line.b.x - selectedId) < 0.5 || abs(line.b.y - selectedId) < 0.5);
  let nearFactor = 1.0 - smoothstep(700.0, 8200.0, uniforms.interaction.y);
  let detail = smoothstep(90.0, 330.0, uniforms.interaction.y);
  var widthPixels = (0.55 + nearFactor * 0.37) * uniforms.viewport.z;
  var color = vec4f(1.0, 0.928, 0.68, mix(0.067, 0.59, detail));
  var innerColor = color;
  var countryCasing = 0.0;
  var ownBorderCandidate = 0.0;
  var ribbon = vec2f(0.0);
  var sideUvA = vec2f(0.0);
  var sideUvB = vec2f(0.0);
  if (line.b.y < 0.5) { color.a *= 0.28; }
  if (lineParams.mode == 0u) {
    let provinceBordersVisible = (lineParams.enabled & 1u) != 0u;
    let countryBordersVisible = (lineParams.enabled & 2u) != 0u;
    // The core-territory picker outlines islands as well as land borders.
    let coreBorders = (lineParams.enabled & 4u) != 0u;
    let countryBoundary = line.b.z < 0.0 && (line.b.y > 0.5 || coreBorders);
    if (countryBoundary && countryBordersVisible) {
      // Weights are screen-space half widths including a feathered edge.
      widthPixels = (1.22 + nearFactor * 1.15) * uniforms.viewport.z;
      color = vec4f(0.18, 0.107, 0.063, mix(0.32, 0.94, detail));
      innerColor = vec4f(1.0, 0.858, 0.596, mix(0.39, 0.99, detail));
      countryCasing = 1.0;
      // Precompute two probe points a few world units either side of the
      // border line (not on the line itself, which sits exactly on the seam)
      // for the fragment stage to test ownership against — the political and
      // diplomacy textures are fragment-visibility-only in the pipeline
      // layout, so the actual owner lookup happens in lineFragment using the
      // same test terrain.ts already uses for the political map tint.
      let segWorld0 = vec2f(line.a.x, line.a.y);
      let segWorld1 = vec2f(line.a.z, line.a.w);
      let segDirection = normalize(segWorld1 - segWorld0 + vec2f(0.000001, 0.0));
      let segNormal = vec2f(-segDirection.y, segDirection.x);
      let segMid = (segWorld0 + segWorld1) * 0.5;
      sideUvA = (segMid + segNormal * 6.0) / uniforms.map.xy;
      sideUvB = (segMid - segNormal * 6.0) / uniforms.map.xy;
      ownBorderCandidate = 1.0;
    } else if (!provinceBordersVisible) {
      color.a = 0.0;
    }
    if (hovered && (provinceBordersVisible || countryBordersVisible)) {
      widthPixels = max(widthPixels, 1.88 * uniforms.viewport.z);
      color = vec4f(0.96, 0.78, 0.35, 0.96);
      innerColor = color;
      countryCasing = 0.0;
      ownBorderCandidate = 0.0;
    }
    if (selected && (provinceBordersVisible || countryBordersVisible)) {
      widthPixels = max(widthPixels + nearFactor * 0.6, 3.0 * uniforms.viewport.z);
      color = vec4f(0.04, 0.05, 0.05, 0.98);
      innerColor = vec4f(0.99, 0.9, 0.62, 1.0);
      countryCasing = 1.0;
      ownBorderCandidate = 0.0;
    }
  } else if (lineParams.mode == 1u) {
    widthPixels = 1.1;
    color = select(vec4f(0.19, 0.64, 0.78, 0.68), vec4f(0.80, 0.67, 0.25, 0.72), line.b.x > 0.5);
  } else if (lineParams.mode == 2u) {
    widthPixels = 2.1 + nearFactor * 0.75;
    color = select(vec4f(0.05, 0.91, 1.0, 0.94), vec4f(0.98, 0.71, 0.12, 0.96), line.b.z > 0.5);
  } else if (lineParams.mode == 3u) {
    // The ink is quiet at road scale. On the strategic map a band of
    // moving arrowheads stays continuous as an order goes around a bend.
    let flags = u32(line.b.w);
    let dimmed = (flags & 2u) != 0u;
    let visibility = smoothstep(${ROUTE_NEAR}.0,${ROUTE_FULL}.0,uniforms.interaction.y);
    var ink = vec3f(.995,.87,.525);
    if (line.b.x > 1.5) { ink = vec3f(.5,.8,.98); }
    else if (line.b.x > 0.5) { ink = vec3f(1.,.352,.24); }
    if (line.b.z > 0.5) { ink = vec3f(.98,.615,.335); }
    var alpha = select(.966,.605,dimmed)*visibility;
    widthPixels = select(5.05,2.38,dimmed)*uniforms.viewport.z;
    if ((flags & 1u) != 0u) {
      widthPixels = select(3.38,2.13,dimmed)*uniforms.viewport.z;
    }
    if (!wing) {
      let remaining = select(line.b.y,length(line.a.zw-line.a.xy),queued)
        - length(line.a.zw-line.a.xy)*(part+f32(endpoint))/facets;
      let period = max(1.0,uniforms.interaction.y*38.*uniforms.viewport.z / uniforms.viewport.y);
      let style = select(select(1.,2.,dimmed),3.,queued);
      ribbon = vec2f(remaining/period, style);
    }
    color = vec4f(.096,.079,.053,alpha);
    innerColor = vec4f(ink,alpha);
    countryCasing = 1.0;
  }

  // Line hierarchy at overview zoom (uniforms.interaction.y is the camera
  // orbit distance). National borders must stay legible when zoomed out;
  // province borders are secondary and should recede so political structure
  // reads at a glance, then return progressively toward regional zoom.
  // Hovered lines and non-border modes keep their own styling.
  if (lineParams.mode == 0u && !hovered && !selected) {
    let overviewFade = smoothstep(1800.0, 4800.0, uniforms.interaction.y);
    if (countryCasing > 0.5) {
      widthPixels *= mix(1.0, 0.80, overviewFade);
      color.a *= 1.0 - overviewFade * 0.08;
    } else {
      color.a *= 1.0 - overviewFade;
      color.a *= (1. - .58*smoothstep(530.,1930.,uniforms.interaction.y)) * (1. - .32 * uniforms.lighting.z);
    }
  }

  var clip = select(clip0, clip1, endpoint == 1u);
  if (wing && endpoint == 0u) {
    // Constant pixel dimensions through zoom and pan. The two legs
    // always share a single depth, directly over the end of the route.
    clip = clip1;
    clip = vec4f(clip.xy-direction*24.0*uniforms.viewport.z*clip.w/uniforms.viewport.xy,clip.zw);
  }
  // A small end overlap closes the wedge on each curve. Cull any segment
  // which straddles the eye to prevent an inverted full-screen triangle.
  let cap = direction * select(-0.45, 0.45, endpoint == 1u) * min(1.8, widthPixels);
  let pixelOffset = (normal * side * widthPixels + cap) * 2.0 / uniforms.viewport.xy;
  var output: LineOutput;
  output.position = clip + vec4f(pixelOffset * clip.w, 0.0, 0.0);
  if (part >= facets || min(clip0.w, clip1.w) < 0.01 || color.a < 0.001) { output.position = vec4f(-2.0, 2.0, 0.0, 1.0); }
  output.outerColor = color;
  output.fogVisibility = select(1.0 - mapFog(select(world0.xz, world1.xz, endpoint == 1u)), 1.0, lineParams.mode == 3u);
  output.innerColor = innerColor;
  output.lineSide = side;
  output.countryCasing = countryCasing;
  output.mapUv = select(uv0, uv1, endpoint == 1u);
  output.borderMode = select(0.0, 1.0, lineParams.mode == 0u);
  output.ownBorderCandidate = ownBorderCandidate;
  output.sideUvA = sideUvA;
  output.sideUvB = sideUvB;
  output.ribbon = ribbon;
  let worldPosition=select(world0,world1,endpoint==1u);
  let proximity=distance(uniforms.camera.xyz,worldPosition)/max(90.,uniforms.interaction.y);
  output.fogVisibility*=1.-smoothstep(2.26,4.91,proximity);
  return output;
}

@fragment
fn lineFragment(input: LineOutput) -> @location(0) vec4f {
  let distanceFromCenter = abs(input.lineSide);
  let aa = clamp(fwidth(input.lineSide) * 0.56, 0.12, 0.48);
  let centerCoverage = 1.0 - smoothstep(0.42 - aa * 0.75, 0.42 + aa * 0.75, distanceFromCenter);
  let edgeCoverage = 1.0 - smoothstep(1.0 - aa * 1.75, 1.0, distanceFromCenter);
  if (input.borderMode > 0.5 && input.countryCasing < 0.5) {
    let riverSignal = max(waterwayAt(input.mapUv), visualRiverAt(input.mapUv));
    // The river surface owns plain province boundaries over water, avoiding a
    // separate line on each bank — but a national border is load-bearing
    // information (front lines, war declarations) and must stay visible even
    // where it runs along or crosses a river for a long stretch.
    if (riverSignal >= 0.15) { discard; }
  }
  var styledColor = input.outerColor;
  if (input.countryCasing > 0.5) {
    styledColor = mix(input.outerColor, input.innerColor, centerCoverage);
  }
  let phase = input.ribbon.x + uniforms.sunTime.w*.53;
  let softness = min(.1, max(.012, fwidth(phase)*.55));
  if (input.ribbon.y > .5) {
    if (input.ribbon.y < 1.5) {
      let shaft = 1.-smoothstep(.156,.345,distanceFromCenter);
      let casing = 1.-smoothstep(.358,.61,distanceFromCenter);
      let d = abs(fract(phase - distanceFromCenter*.122)-.5);
      let point = (1.-smoothstep(.024,.024+softness,d))*(1.-smoothstep(.61,.91,distanceFromCenter));
      let surround = 1.-smoothstep(.049,.049+softness,d);
      let highlight = 1.-smoothstep(0.,.26,abs(fract(phase)-.5));
      let lit = mix(input.innerColor.rgb,vec3f(1.,.993,.89),highlight*.42);
      let body = mix(input.outerColor.rgb,lit,max(point,shaft));
      styledColor = vec4f(body,input.innerColor.a*max(casing,surround));
    } else {
      let queued = input.ribbon.y > 2.5;
      let dash = abs(fract(phase*select(2.,3.,queued))-.5);
      styledColor.a *= 1.-smoothstep(select(.286,.19,queued),select(.4,.287,queued),dash);
    }
  }
  if (input.ownBorderCandidate > 0.5) {
    // Is either side of this plain country boundary the player's own
    // country? Same owner-lookup + "is this the viewer's own country" test
    // terrain.ts uses for the political map tint (diplomacyColor.a in
    // (0.25, 0.75) marks the viewer's nation), just probed on both sides of
    // the line instead of one point.
    let sideOwnerA = politicalOwnerAt(input.sideUvA);
    let sideOwnerB = politicalOwnerAt(input.sideUvB);
    let sideAIsPlayer = sideOwnerA > 0u
      && diplomacyColorFor(sideOwnerA).a > 0.25 && diplomacyColorFor(sideOwnerA).a < 0.75;
    let sideBIsPlayer = sideOwnerB > 0u
      && diplomacyColorFor(sideOwnerB).a > 0.25 && diplomacyColorFor(sideOwnerB).a < 0.75;
    let nationalColor = politicalColorAt(input.mapUv).rgb;
    let rim = mix(input.outerColor.rgb, nationalColor * 0.43, 0.47);
    styledColor = mix(vec4f(rim, input.outerColor.a), input.innerColor, centerCoverage);
    if (sideAIsPlayer || sideBIsPlayer) {
      // The player's own frontier reads as unmistakably "mine": a bright warm
      // gold in place of the neutral cream every other country-vs-country
      // border uses — clearly distinguishable at a glance from a neutral
      // AI-vs-AI boundary.
      let ownOuter = vec4f(0.39, 0.118, 0.032, input.outerColor.a);
      let ownInner = vec4f(1.0, 0.86, 0.32, 1.0);
      styledColor = mix(ownOuter, ownInner, centerCoverage);
    }
  }
  let color = vec4f(styledColor.rgb, styledColor.a * input.fogVisibility * edgeCoverage);
  if (color.a < 0.002) { discard; }
  return color;
}
`;
