import { commonWgsl } from './common';
import { ARMY_MARKER_HIDDEN_ALTITUDE, ARMY_MARKER_FADE_ALTITUDE } from './army-marker-visibility';

/**
 * World-space instanced army-stack markers.
 *
 * One `pass.draw(6, N)` — every stack marker is projected on the GPU from its
 * world position each frame, so markers track terrain while panning with no
 * per-frame CPU/DOM cost. The CPU only re-uploads the instance buffer when the
 * authoritative army set changes (spawn / move / merge / visibility), not per
 * frame.
 *
 * ArmyMarker.a = (worldX, worldZ, packedRGB, state)
 *   packedRGB: country colour, r*65536 + g*256 + b (0..255 each)
 *   state: 1 = visible (full), 2 = contact (enemy seen, composition unknown)
 *          hidden stacks are simply not emitted (fog is resolved CPU-side)
 * ArmyMarker.b = (unitCount, health01, flags, compositionRowCount)
 *   flags: bit 0 selected, bit 1 engaged / under fire
 * ArmyMarker.countsA/countsB = counts for up to six exact composition rows
 * ArmyMarker.kindsA/kindsB = atlas indices for those rows (-1 for no icon)
 * ArmyMarker.motion = (nextWaypointX, nextWaypointZ, remainingSeconds, sampleTime)
 *
 * The counter shows a cut-corner enamel plate with the two largest unit
 * categories and their counts, or a "?" for an unidentified contact, plus its
 * condition and selection state. Selecting a close-zoom stack opens a
 * side tab with any remaining entries, up to six in total.
 */
export const armyMarkerShader = commonWgsl + /* wgsl */ `
fn armyMarkerCloseFade(altitude: f32) -> f32 {
  return smoothstep(${ARMY_MARKER_HIDDEN_ALTITUDE.toFixed(1)}, ${ARMY_MARKER_FADE_ALTITUDE.toFixed(1)}, altitude);
}

struct ArmyMarker {
  a: vec4f,
  b: vec4f,
  countsA: vec4f,
  countsB: vec4f,
  kindsA: vec4f,
  kindsB: vec4f,
  motion: vec4f,
};
struct ArmyParams { count: u32, mode: u32, pad0: u32, pad1: u32 };
@group(1) @binding(0) var<storage, read> armyMarkers: array<ArmyMarker>;
@group(1) @binding(1) var<uniform> armyParams: ArmyParams;
@group(0) @binding(15) var inkSampler: sampler;
@group(0) @binding(16) var armyUnitSilhouettes: texture_2d<f32>;

struct ArmyOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) rgb: vec3f,
  @location(2) @interpolate(flat) state: f32,
  @location(3) @interpolate(flat) count: f32,
  @location(4) @interpolate(flat) health: f32,
  @location(5) @interpolate(flat) selected: f32,
  @location(6) alpha: f32,
  @location(7) @interpolate(flat) rows: f32,
  @location(8) @interpolate(flat) engaged: f32,
  @location(9) @interpolate(flat) countsA: vec4f,
  @location(10) @interpolate(flat) countsB: vec4f,
  @location(11) @interpolate(flat) kindsA: vec4f,
  @location(12) @interpolate(flat) kindsB: vec4f,
  @location(13) @interpolate(flat) panelHalf: vec2f,
  @location(14) @interpolate(flat) markerStatus: u32,
};

fn unpackRgb(packed: f32) -> vec3f {
  let v = u32(packed + 0.5);
  let r = f32((v >> 16u) & 255u) / 255.0;
  let g = f32((v >> 8u) & 255u) / 255.0;
  let b = f32(v & 255u) / 255.0;
  return vec3f(r, g, b);
}

fn markerWorldPosition(marker: ArmyMarker) -> vec2f {
  let travel = select(
    0.0,
    clamp((uniforms.sunTime.w - marker.motion.w) / max(marker.motion.z, 0.0001), 0.0, 1.0),
    marker.motion.z > 0.0,
  );
  return mix(marker.a.xy, marker.motion.xy, travel);
}

fn counterScale(zoom:f32) -> f32 { return 1.04-.167*smoothstep(1190.,4650.,zoom); }
fn selectedBadgeLift(selected: bool, zoom: f32) -> f32 {
  let scale = counterScale(zoom);
  return select(0.0, (24.75 * scale + 12.0) * uniforms.viewport.z, selected);
}

@vertex
fn armyMarkerVertex(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> ArmyOut {
  let copyIndex = instanceIndex / armyParams.count;
  let marker = armyMarkers[instanceIndex % armyParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[vertexIndex];

  let worldXZ = markerWorldPosition(marker);
  let uv = worldXZ / uniforms.map.xy;
  let ground = heightAt(uv);
  // a.w: 1 visible, 2 contact, 3 artillery range ring (world geometry),
  // 4 rally point (small constant-px billboard).
  let rangeMarker = marker.a.w > 2.5 && marker.a.w < 3.5;
  let rally = marker.a.w > 3.5;
  let rangeOffset = select(vec2f(0.0), corner * marker.b.x * 1.025, rangeMarker);
  let rangeXZ = worldXZ + rangeOffset;
  let rangeUv = rangeXZ / uniforms.map.xy;
  let worldPos = vec3f(
    rangeXZ.x + copyOffset,
    select(ground + 4.0, heightAt(rangeUv) + 2.0, rangeMarker),
    rangeXZ.y,
  );
  let clip = uniforms.viewProjection * vec4f(worldPos, 1.0);

  let zoom = uniforms.interaction.y;
  let closeFade = armyMarkerCloseFade(zoom);
  let rangeFade = closeFade * (1.0 - smoothstep(7600.0, 9200.0, zoom));
  let zoomScale = counterScale(zoom);
  let contact = marker.a.w > 1.5 && marker.a.w < 2.5;
  let half = select(
    select(vec2f(37.,27.),vec2f(21.,27.),contact) * zoomScale * uniforms.viewport.z,
    vec2f(15.0, 15.0) * uniforms.viewport.z,
    rally,
  );

  var output: ArmyOut;
  output.uv = corner;
  output.rgb = unpackRgb(marker.a.z);
  output.state = marker.a.w;
  output.count = marker.b.x;
  output.health = clamp(marker.b.y, 0.0, 1.0);
  let markerFlags = u32(marker.b.z + 0.5);
  output.selected = f32(markerFlags & 1u);
  output.engaged = f32((markerFlags >> 1u) & 1u);
  output.markerStatus = markerFlags >> 2u;
  output.rows = marker.b.w;
  output.countsA = marker.countsA;
  output.countsB = marker.countsB;
  output.kindsA = marker.kindsA;
  output.kindsB = marker.kindsB;
  output.panelHalf = half;
  output.alpha = select(
    select(rangeFade, 1.0 - smoothstep(7600.0, 9200.0, zoom), rally)
      * (1.0 - mapFog(worldPos.xz)) * (1.0 - step(5000.0, zoom)),
    1.0, rangeMarker,
  );
  if (clip.w <= 0.0001) {
    output.position = vec4f(0.0, 0.0, -10.0, 1.0);
    output.alpha = 0.0;
    return output;
  }
  let lift = selectedBadgeLift(output.selected > 0.5 && !rally && !rangeMarker, zoom);
  let pixelOffset = (corner * half + vec2f(0.0, lift)) * 2.0 / uniforms.viewport.xy;
  output.position = select(clip + vec4f(pixelOffset * clip.w, 0.0, 0.0), clip, rangeMarker);
  return output;
}

fn squareLocal(p: vec2f, center: vec2f, panelHalf: vec2f, radiusPx: f32) -> vec2f {
  return (p - center) * panelHalf / vec2f(radiusPx);
}

// The last eleven cells are 0–9 and the unknown-contact mark.
fn inkSample(column: i32, q: vec2f) -> f32 {
  let size = textureDimensions(armyUnitSilhouettes);
  let columns = f32(size.x / size.y);
  if (column < 0 || f32(column) >= columns || any(abs(q) > vec2f(1.0))) { return 0.; }
  let u = (q * vec2f(.5,-.5) + .5);
  let inset = 1.0 / f32(size.y);
  let uv = (vec2f(f32(column),0.) + clamp(u,vec2f(inset),vec2f(1.-inset))) / vec2f(columns,1.);
  let d = .51 / vec2f(size);
  return .25*(textureSampleLevel(armyUnitSilhouettes,inkSampler,uv+d,0.).a
    + textureSampleLevel(armyUnitSilhouettes,inkSampler,uv-d,0.).a
    + textureSampleLevel(armyUnitSilhouettes,inkSampler,uv+vec2f(-d.x,d.y),0.).a
    + textureSampleLevel(armyUnitSilhouettes,inkSampler,uv+vec2f(d.x,-d.y),0.).a);
}
fn unitKindIcon(kind: i32, q: vec2f) -> f32 {
  return inkSample(kind,q);
}
fn glyphCoveragePx(glyph:i32, q:vec2f) -> f32 {
  let size = textureDimensions(armyUnitSilhouettes);
  return inkSample(i32(size.x / size.y)-11+glyph,q);
}
fn amountCoverage(value:i32, p:vec2f, h:f32) -> f32 {
  let amount = clamp(value,0,999);
  let count = select(select(1,2,amount >= 10),3,amount >= 100);
  let q = p / h;
  let index = i32(floor(q.x/.714 + f32(count)*.5));
  if (index < 0 || index >= count) { return 0.; }
  let place = count-1-index;
  let digit = (amount / select(select(1,10,place == 1),100,place == 2)) % 10;
  let x = q.x-(f32(index)-f32(count-1)*.5)*.714;
  return glyphCoveragePx(digit,vec2f(x,q.y)*1.78);
}

fn enamelFrame(p:vec2f, extent:vec2f, accent:vec3f, selected:f32, foreign:bool) -> vec4f {
  // Chamfered corners, dark edging and a sliver of reflected light on top.
  let edge = abs(p)-extent;
  let dist = max(max(edge.x,edge.y),(edge.x+edge.y+4.)*.7071);
  let under = abs(p+vec2f(0,1.8))-extent;
  let shadow = max(max(under.x,under.y),(under.x+under.y+4.)*.7071);
  let brass = mix(vec3f(.595,.505,.324),vec3f(1.,.844,.472),selected);
  let pigment = mix(vec3f(.083,.138,.141),accent,select(.091,.316,foreign));
  var enamel = pigment*(1.+p.y/extent.y*.225);
  let edgeLight = .89+.19*p.y/extent.y;
  let highlight = 1.-smoothstep(.15,.83,abs(p.y-extent.y+2.6));
  enamel += vec3f(.106,.13,.115)*highlight;
  let rim = smoothstep(-1.95,-.94,dist)*(1.-smoothstep(-.8,.11+selected*.81,dist));
  let base = mix(enamel,vec3f(.046,.047,.036),smoothstep(-2.,-1.,dist));
  let paint = mix(base,brass*edgeLight,rim);
  let frame = 1.-smoothstep(.04+selected*.87,1.1+selected*.97,dist);
  let shade = (1.-smoothstep(-.1,2.4,shadow))*.63;
  return vec4f(mix(vec3f(.036,.045,.04),paint,frame),max(frame,shade));
}
fn counterBand(health:f32) -> vec3f {
  return select(select(vec3f(.94,.313,.203),vec3f(.99,.672,.238),health>=.34),
    vec3f(.537,.811,.528),health>=.67);
}
fn factionStripe(p:vec2f, size:vec2f) -> f32 {
  return (1.-smoothstep(.86,1.68,abs(p.y-size.y+3.46))) * (1.-smoothstep(-6.,-4.,abs(p.x)-size.x));
}

struct CompositionOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) rgb: vec3f,
  @location(2) @interpolate(flat) countsA: vec4f,
  @location(3) @interpolate(flat) countsB: vec4f,
  @location(4) @interpolate(flat) kindsA: vec4f,
  @location(5) @interpolate(flat) kindsB: vec4f,
  @location(6) @interpolate(flat) health: f32,
  @location(7) @interpolate(flat) selected: f32,
  @location(8) alpha: f32,
  @location(9) @interpolate(flat) panelHalf: vec2f,
  @location(10) @interpolate(flat) foreignBadge: u32,
};

fn compositionRowCount(countsA: vec4f, countsB: vec4f) -> f32 {
  return max(1.0,
    step(0.5, countsA.x) + step(0.5, countsA.y) + step(0.5, countsA.z) + step(0.5, countsA.w)
    + step(0.5, countsB.x) + step(0.5, countsB.y));
}

fn compositionValue(first: vec4f, second: vec4f, index: u32) -> f32 {
  if (index < 4u) { return first[index]; }
  return second[index - 4u];
}

@vertex
fn armyCompositionVertex(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> CompositionOut {
  let copyIndex = instanceIndex / armyParams.count;
  let marker = armyMarkers[instanceIndex % armyParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[vertexIndex];
  let markerXZ = markerWorldPosition(marker);
  let worldXZ = vec2f(markerXZ.x + copyOffset, markerXZ.y);
  let worldPos = vec3f(worldXZ.x, heightAt(markerXZ / uniforms.map.xy) + 4.0, worldXZ.y);
  let clip = uniforms.viewProjection * vec4f(worldPos, 1.0);
  let rows = compositionRowCount(marker.countsA, marker.countsB);
  // Only the overflow rows go on the tab. Its inner edge clears the
  // main counter even when selected at the closest visible map scale.
  let scale = counterScale(uniforms.interaction.y)*uniforms.viewport.z;
  let half = vec2f(29., 8.+max(1.,rows-2.)*9.5) * scale;
  let pixelCenter = vec2f(62., 2.) * scale;
  var output: CompositionOut;
  output.uv = corner;
  output.rgb = unpackRgb(marker.a.z);
  output.countsA = marker.countsA;
  output.countsB = marker.countsB;
  output.kindsA = marker.kindsA;
  output.kindsB = marker.kindsB;
  output.health = clamp(marker.b.y, 0.0, 1.0);
  output.selected = f32(u32(marker.b.z + 0.5) & 1u);
  output.foreignBadge = u32(marker.b.z + 0.5) & 16u;
  output.panelHalf = half;
  let identified = marker.a.w < 1.5;
  let needsManifest = rows > 2.0;
  let selected = output.selected > 0.5;
  output.alpha = select(
    0.0,
    armyMarkerCloseFade(uniforms.interaction.y) * (1.0 - smoothstep(1400.0, 1800.0, uniforms.interaction.y)),
    identified && needsManifest && selected,
  )
    * (1.0 - mapFog(worldPos.xz));
  if (clip.w <= 0.0001) {
    output.position = vec4f(0.0, 0.0, -10.0, 1.0);
    output.alpha = 0.0;
    return output;
  }
  let lift = selectedBadgeLift(selected, uniforms.interaction.y);
  let pixelOffset = (pixelCenter + corner * half + vec2f(0.0, lift)) * 2.0 / uniforms.viewport.xy;
  output.position = clip + vec4f(pixelOffset * clip.w, -0.0003 * clip.w, 0.0);
  return output;
}

@fragment
fn armyCompositionFragment(input: CompositionOut) -> @location(0) vec4f {
  if (input.alpha <= 0.0) { discard; }
  let entries = u32(compositionRowCount(input.countsA, input.countsB));
  let rows = max(1.,f32(entries)-2.);
  let size = vec2f(25.,4.+rows*9.5);
  let p = input.uv*(size+4.);
  let frame = enamelFrame(p,size,input.rgb,input.selected,input.foreignBadge!=0u);
  if (frame.a < .012) { discard; }
  var rgb = frame.rgb;
  for (var index = 2u; index < 6u; index += 1u) {
    if (index >= entries) { break; }
    let y = (rows-1.)*9.5 - f32(index-2u)*19.;
    let dx = vec2f(-11.,y);
    let kind = i32(compositionValue(input.kindsA,input.kindsB,index));
    let amount = i32(compositionValue(input.countsA,input.countsB,index)+.5);
    let icon = unitKindIcon(kind,squareLocal(p,dx,vec2f(1.),9.72));
    let digits = amountCoverage(amount,p-vec2f(10.,y),10.);
    rgb = mix(rgb,vec3f(.985,.946,.844),max(icon,digits));
    if (index+1u<entries && abs(p.x)<20. && abs(p.y-y+9.5)<.51) {
      rgb = mix(rgb,vec3f(.89,.82,.59),.28);
    }
  }
  return vec4f(rgb,frame.a*input.alpha);
}

@fragment
fn armyMarkerFragment(input: ArmyOut) -> @location(0) vec4f {
  if (input.alpha <= 0.0) { discard; }
  let uv = input.uv; // -1..1 across the plaque
  if (input.state > 3.5) {
    // Rally point: a filled brass diamond with a dark rim, constant on-screen
    // size, so it holds contrast against terrain at full strategic zoom (F15c).
    let d = abs(uv.x) + abs(uv.y);
    let fill = 1.0 - smoothstep(0.74, 0.82, d);
    let rim = smoothstep(0.80, 0.86, d) * (1.0 - smoothstep(0.94, 1.02, d));
    let a = max(fill, rim);
    if (a < 0.02) { discard; }
    let col = mix(vec3f(0.05, 0.05, 0.04), vec3f(0.99, 0.83, 0.42), fill);
    return vec4f(col, a * 0.95 * input.alpha);
  }
  if (input.state > 2.5) {
    let radius = length(uv);
    let angle = atan2(uv.y, uv.x);
    let angularGap = fract((angle + 3.14159265) * 8.0) - 0.5;
    let solidRing = 1.0 - smoothstep(0.008, 0.021, abs(radius - 0.975));
    let dotDistance = length(vec2f(radius - 0.975, angularGap * 0.122));
    let dots = 1.0 - smoothstep(0.012, 0.022, dotDistance);
    let ring = select(solidRing, dots, input.health > 0.5);
    if (ring < 0.02) { discard; }
    return vec4f(vec3f(0.98, 0.84, 0.48), ring * 0.9);
  }

  let contact = input.state > 1.5;
  let size = select(vec2f(33.,21.),vec2f(17.,21.),contact);
  let p = uv * (size+vec2f(4.,6.));
  let accent = input.rgb;
  let waiting = (input.markerStatus & 2u) != 0u;
  let foreign = (input.markerStatus & 4u) != 0u;
  let clustered = (input.markerStatus & 1u) != 0u;
  let enamel = enamelFrame(p,size,accent,input.selected,foreign);
  var rgb = mix(enamel.rgb,accent*.84+vec3f(.155),factionStripe(p,size));
  var coverage = enamel.a;
  var ink = 0.;
  if (contact) {
    ink = glyphCoveragePx(10,p/10.);
  } else {
    let count = clamp(u32(input.rows+.5),1u,2u);
    let pair = count == 2u && !clustered;
    if (pair && abs(p.y)<12.) {
      rgb = mix(rgb,vec3f(.95,.90,.72),.22*(1.-smoothstep(0.,1.,abs(p.x))));
    }
    let i = select(0u,1u,pair && p.x>=0.);
    let x = (f32(i)-.5)*30.;
    let center = select(vec2f(-14.65,0.),vec2f(x,6.51),pair);
    let amount = select(vec2f(12.37,-.3),vec2f(x,-8.25),pair);
    let kind = i32(compositionValue(input.kindsA,input.kindsB,i));
    let value = i32(select(compositionValue(input.countsA,input.countsB,i),input.count,clustered)+.5);
    let symbol = unitKindIcon(kind, squareLocal(p,center,vec2f(1.),select(13.,10.45,pair)));
    let digits = amountCoverage(value,p-amount,select(select(13.5,11.86,value>99),10.5,pair));
    ink = max(symbol,digits);
    let channel = (1.-smoothstep(.973,1.61,abs(p.y+17.)))
        * (1.-smoothstep(27.,28.,abs(p.x)));
    let filled = 1.-smoothstep(-.47,.47,p.x+27.5-55.*input.health);
    rgb = mix(rgb,mix(vec3f(.031,.052,.045),counterBand(input.health),filled),channel);
  }
  rgb = mix(rgb,vec3f(1.,.965,.864),ink);
  if (clustered) {
    let line = abs(p.y-size.y-3.);
    let stack = (1.-smoothstep(.73,1.78,line))*(1.-smoothstep(-7.,-4.,abs(p.x)-size.x));
    rgb = mix(rgb,vec3f(.988,.799,.478),stack);
    coverage = max(coverage,stack);
  }
  if (waiting || input.engaged > .5) {
    let onClock = p-vec2f(size.x-2.,size.y-1.);
    let radius = length(onClock);
    let disk = 1.-smoothstep(5.33,6.33,radius);
    let hands = max(step(abs(onClock.x),.774)*step(0.,onClock.y)*step(onClock.y,3.54),
      step(abs(onClock.y),.774)*step(0.,onClock.x)*step(onClock.x,2.57));
    let hours = mix(vec3f(.147,.12,.08),vec3f(.995,.846,.514),max(hands,smoothstep(3.69,4.89,radius)));
    let alert = mix(vec3f(.982,.237,.086),vec3f(1.,.877,.588),smoothstep(2.4,4.74,radius));
    rgb = mix(rgb,select(alert,hours,waiting),disk);
    coverage = max(coverage,disk);
  }
  if (coverage < .012) { discard; }
  return vec4f(rgb,coverage*input.alpha);
}
`;
