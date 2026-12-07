import { commonWgsl } from './common';
import { TROOP_MODEL_SCALE } from './land-animation-constants';

/** Procedural close-range army models plus their screen-facing per-kind counters. */
export const armyModelShader = commonWgsl + /* wgsl */ `
struct ArmyModel { a: vec4f, b: vec4f, c: vec4f, d: vec4f };
struct ArmyModelParams { count: u32, mode: u32, pad0: u32, pad1: u32 };
@group(1) @binding(0) var<storage, read> armyModels: array<ArmyModel>;
@group(1) @binding(1) var<uniform> armyModelParams: ArmyModelParams;

fn unpackModelRgb(packed: f32) -> vec3f {
  let v = u32(packed + 0.5);
  return vec3f(f32((v >> 16u) & 255u), f32((v >> 8u) & 255u), f32(v & 255u)) / 255.0;
}

struct CubePoint { position: vec3f, normal: vec3f };
fn cubePoint(vertex: u32) -> CubePoint {
  let triangle = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let face = vertex / 6u;
  let q = triangle[vertex % 6u];
  var point = vec3f(0.0);
  var normal = vec3f(0.0, 1.0, 0.0);
  switch face {
    case 0u: { point = vec3f(1.0, q.y, q.x); normal = vec3f(1.0, 0.0, 0.0); }
    case 1u: { point = vec3f(-1.0, q.y, -q.x); normal = vec3f(-1.0, 0.0, 0.0); }
    case 2u: { point = vec3f(q.x, 1.0, q.y); normal = vec3f(0.0, 1.0, 0.0); }
    case 3u: { point = vec3f(q.x, -1.0, -q.y); normal = vec3f(0.0, -1.0, 0.0); }
    case 4u: { point = vec3f(q.x, q.y, 1.0); normal = vec3f(0.0, 0.0, 1.0); }
    default: { point = vec3f(-q.x, q.y, -1.0); normal = vec3f(0.0, 0.0, -1.0); }
  }
  return CubePoint(point, normal);
}

struct ModelPart { center: vec3f, halfSize: vec3f, shade: f32 };
fn modelPart(kind: u32, part: u32) -> ModelPart {
  var center = vec3f(0.0);
  var halfSize = vec3f(0.01);
  var shade = 0.8;
  if (kind == 0u) {
    // Infantry: head, torso, two legs, arm and rifle. Forward is -Z (matches
    // the shoulder span on X); the arm and slung rifle point down-range so the
    // figure reads as advancing, not standing sideways to its march.
    switch part {
      case 0u: { center = vec3f(0.0, 2.55, 0.0); halfSize = vec3f(0.34); shade = 1.2; }
      case 1u: { center = vec3f(0.0, 1.65, 0.0); halfSize = vec3f(0.46, 0.62, 0.30); shade = 0.78; }
      case 2u: { center = vec3f(-0.20, 0.65, 0.0); halfSize = vec3f(0.16, 0.62, 0.18); shade = 0.58; }
      case 3u: { center = vec3f(0.20, 0.65, 0.0); halfSize = vec3f(0.16, 0.62, 0.18); shade = 0.58; }
      case 4u: { center = vec3f(0.0, 1.75, -0.50); halfSize = vec3f(0.14, 0.13, 0.42); shade = 0.9; }
      default: { center = vec3f(0.06, 1.72, -0.78); halfSize = vec3f(0.07, 0.07, 0.72); shade = 0.35; }
    }
  } else if (kind == 1u) {
    // Light armor: compact tank silhouette shared by cars and light tanks.
    // Hull long axis is Z so it drives nose-first along the heading, matching
    // the gun (-Z) and the tracks; hull was previously wider than it was long,
    // which read as the vehicle crabbing sideways down the road.
    switch part {
      case 0u: { center = vec3f(0.0, 0.72, 0.0); halfSize = vec3f(1.12, 0.46, 1.68); shade = 0.72; }
      case 1u: { center = vec3f(0.0, 1.35, 0.0); halfSize = vec3f(0.72, 0.34, 0.86); shade = 0.92; }
      case 2u: { center = vec3f(0.0, 1.42, -1.36); halfSize = vec3f(0.13, 0.13, 0.88); shade = 0.40; }
      case 3u: { center = vec3f(-1.42, 0.46, 0.0); halfSize = vec3f(0.28, 0.34, 1.55); shade = 0.34; }
      case 4u: { center = vec3f(1.42, 0.46, 0.0); halfSize = vec3f(0.28, 0.34, 1.55); shade = 0.34; }
      default: { center = vec3f(0.0, 1.82, 0.12); halfSize = vec3f(0.28, 0.14, 0.28); shade = 1.05; }
    }
  } else if (kind == 2u) {
    // Heavy armor: broader medium-tank hull, turret, cannon and tracks. Same
    // fix — hull and turret long axis along Z (the travel / gun direction).
    switch part {
      case 0u: { center = vec3f(0.0, 0.78, 0.0); halfSize = vec3f(1.28, 0.52, 1.95); shade = 0.62; }
      case 1u: { center = vec3f(0.0, 1.52, 0.0); halfSize = vec3f(0.88, 0.42, 1.06); shade = 0.88; }
      case 2u: { center = vec3f(0.0, 1.58, -1.62); halfSize = vec3f(0.16, 0.16, 1.10); shade = 0.34; }
      case 3u: { center = vec3f(-1.44, 0.48, 0.0); halfSize = vec3f(0.32, 0.38, 1.80); shade = 0.26; }
      case 4u: { center = vec3f(1.44, 0.48, 0.0); halfSize = vec3f(0.32, 0.38, 1.80); shade = 0.26; }
      default: { center = vec3f(0.0, 2.02, 0.12); halfSize = vec3f(0.32, 0.16, 0.32); shade = 1.0; }
    }
  } else if (kind == 6u) {
    // Heavy Tank placeholder: hull, turret, barrel and two tracks.
    switch part {
      case 0u: { center = vec3f(0.0, 0.9, 0.0); halfSize = vec3f(1.6, 0.6, 2.25); shade = 0.62; }
      case 1u: { center = vec3f(0.0, 1.75, 0.1); halfSize = vec3f(1.1, 0.45, 1.15); shade = 0.88; }
      case 2u: { center = vec3f(0.0, 1.8, -1.85); halfSize = vec3f(0.19, 0.19, 1.35); shade = 0.34; }
      case 3u: { center = vec3f(-1.75, 0.48, 0.0); halfSize = vec3f(0.37, 0.44, 2.1); shade = 0.26; }
      case 4u: { center = vec3f(1.75, 0.48, 0.0); halfSize = vec3f(0.37, 0.44, 2.1); shade = 0.26; }
      default: { halfSize = vec3f(0.0); }
    }
  } else if (kind == 4u) {
    // Light tank: identical silhouette to kind 1 (armored cars still use that
    // one) — split out so the light tank can be targeted independently of the
    // armored car by the skinned-overlay system without changing either's look.
    switch part {
      case 0u: { center = vec3f(0.0, 0.72, 0.0); halfSize = vec3f(1.12, 0.46, 1.68); shade = 0.72; }
      case 1u: { center = vec3f(0.0, 1.35, 0.0); halfSize = vec3f(0.72, 0.34, 0.86); shade = 0.92; }
      case 2u: { center = vec3f(0.0, 1.42, -1.36); halfSize = vec3f(0.13, 0.13, 0.88); shade = 0.40; }
      case 3u: { center = vec3f(-1.42, 0.46, 0.0); halfSize = vec3f(0.28, 0.34, 1.55); shade = 0.34; }
      case 4u: { center = vec3f(1.42, 0.46, 0.0); halfSize = vec3f(0.28, 0.34, 1.55); shade = 0.34; }
      default: { center = vec3f(0.0, 1.82, 0.12); halfSize = vec3f(0.28, 0.14, 0.28); shade = 1.05; }
    }
  } else if (kind == 3u) {
    // Artillery: carriage, shield, long barrel, trail and wheels.
    switch part {
      case 0u: { center = vec3f(0.0, 0.66, 0.0); halfSize = vec3f(0.78, 0.22, 0.86); shade = 0.64; }
      case 1u: { center = vec3f(0.0, 1.18, -0.32); halfSize = vec3f(0.92, 0.58, 0.12); shade = 0.88; }
      case 2u: { center = vec3f(0.0, 1.38, -1.25); halfSize = vec3f(0.13, 0.13, 1.18); shade = 0.44; }
      case 3u: { center = vec3f(0.0, 0.34, 1.34); halfSize = vec3f(0.20, 0.16, 1.12); shade = 0.52; }
      case 4u: { center = vec3f(-0.92, 0.58, 0.0); halfSize = vec3f(0.24, 0.58, 0.58); shade = 0.26; }
      default: { center = vec3f(0.92, 0.58, 0.0); halfSize = vec3f(0.24, 0.58, 0.58); shade = 0.26; }
    }
  } else if (kind == 12u) {
    switch part {
      case 0u: { center = vec3f(0.0, 0.62, 0.0); halfSize = vec3f(0.88, 0.45, 4.20); shade = 0.47; }
      case 1u: { center = vec3f(0.0, 1.17, 0.0); halfSize = vec3f(0.72, 0.19, 3.40); shade = 0.73; }
      case 2u: { center = vec3f(0.0, 1.57, -2.52); halfSize = vec3f(0.45, 0.26, 0.52); shade = 0.88; }
      case 3u: { center = vec3f(0.0, 1.57, 2.45); halfSize = vec3f(0.45, 0.26, 0.52); shade = 0.88; }
      case 4u: { center = vec3f(0.0, 1.78, -0.75); halfSize = vec3f(0.46, 0.48, 0.52); shade = 0.67; }
      default: { center = vec3f(0.0, 2.05, 0.55); halfSize = vec3f(0.28, 0.65, 0.33); shade = 0.40; }
    }
  } else if (kind == 13u) {
    switch part {
      case 0u: { center = vec3f(0.0, 0.45, 0.0); halfSize = vec3f(0.85, 0.30, 0.92); shade = 0.53; }
      case 1u: { center = vec3f(0.0, 0.95, 0.0); halfSize = vec3f(0.54, 0.32, 0.48); shade = 0.80; }
      case 2u: { center = vec3f(-0.19, 1.78, -0.48); halfSize = vec3f(0.11, 0.85, 0.12); shade = 0.53; }
      case 3u: { center = vec3f(0.19, 1.78, -0.48); halfSize = vec3f(0.11, 0.85, 0.12); shade = 0.53; }
      case 4u: { center = vec3f(-0.88, 0.40, 0.0); halfSize = vec3f(0.22, 0.39, 0.48); shade = 0.34; }
      default: { center = vec3f(0.88, 0.40, 0.0); halfSize = vec3f(0.22, 0.39, 0.48); shade = 0.34; }
    }
  } else if (kind == 17u) {
    switch part {
      case 0u: { center = vec3f(0.0, 0.60, 0.0); halfSize = vec3f(0.84, 0.25, 2.26); shade = 0.57; }
      case 1u: { center = vec3f(0.0, 1.16, -1.35); halfSize = vec3f(0.85, 0.55, 0.61); shade = 0.94; }
      case 2u: { center = vec3f(0.0, 0.98, 0.75); halfSize = vec3f(0.88, 0.32, 1.40); shade = 0.69; }
      case 3u: { center = vec3f(0.0, 1.46, 0.80); halfSize = vec3f(0.36, 0.15, 1.55); shade = 0.89; }
      case 4u: { center = vec3f(-0.74, 0.42, 0.0); halfSize = vec3f(0.21, 0.35, 1.51); shade = 0.35; }
      default: { center = vec3f(0.74, 0.42, 0.0); halfSize = vec3f(0.21, 0.35, 1.51); shade = 0.35; }
    }
  } else if (kind == 18u) {
    // Airbase placeholder: runway, centerline, hangar and control tower.
    switch part {
      case 0u: { center = vec3f(0.0, -0.3, 0.0); halfSize = vec3f(2.2, 0.14, 8.5); shade = 0.37; }
      case 1u: { center = vec3f(0.0, -0.14, 0.0); halfSize = vec3f(0.09, 0.04, 5.2); shade = 1.10; }
      case 2u: { center = vec3f(4.0, 0.60, 2.8); halfSize = vec3f(1.43, 0.96, 1.63); shade = 0.68; }
      case 3u: { center = vec3f(4.0, 1.60, 2.8); halfSize = vec3f(1.53, 0.18, 1.73); shade = 0.51; }
      case 4u: { center = vec3f(3.35, 0.97, -2.0); halfSize = vec3f(0.48, 1.31, 0.51); shade = 0.75; }
      default: { center = vec3f(3.35, 2.44, -2.0); halfSize = vec3f(0.78, 0.35, 0.80); shade = 0.94; }
    }
  } else if (kind >= 14u && kind <= 16u) {
    let size = 1.0 + f32(kind - 14u) * 0.29;
    switch part {
      case 0u: { center = vec3f(0.0, 0.85, 0.0); halfSize = vec3f(0.36, 0.28, 2.08) * size; shade = 0.87; }
      case 1u: { center = vec3f(0.0, 0.78, -0.22); halfSize = vec3f(2.30, 0.09, 0.53) * size; shade = 0.70; }
      case 2u: { center = vec3f(0.0, 0.93, 1.50 * size); halfSize = vec3f(0.88, 0.09, 0.34) * size; shade = 0.73; }
      case 3u: { center = vec3f(0.0, 1.20, 1.47 * size); halfSize = vec3f(0.07, 0.37, 0.35) * size; shade = 0.81; }
      case 4u: { center = vec3f(select(0.0, -0.94 * size, kind > 14u), 0.91, -0.86); halfSize = vec3f(0.21, 0.23, 0.55); shade = 0.46; }
      default: { center = vec3f(select(0.0, 0.94 * size, kind > 14u), 0.89, -0.91); halfSize = vec3f(0.22, 0.24, 0.54); shade = 0.46; }
    }
  } else {
    // Naval transport placeholder: long dark hull, raised deckhouse, bridge,
    // bow and two funnels. It intentionally uses the same six-cube budget as
    // land models so sailing adds no new mesh or asset download.
    switch part {
      case 0u: { center = vec3f(0.0, 0.62, 0.0); halfSize = vec3f(1.18, 0.42, 3.20); shade = 0.46; }
      case 1u: { center = vec3f(0.0, 1.15, 0.45); halfSize = vec3f(0.92, 0.18, 2.45); shade = 0.72; }
      case 2u: { center = vec3f(0.0, 1.72, 0.70); halfSize = vec3f(0.62, 0.48, 0.82); shade = 0.92; }
      case 3u: { center = vec3f(0.0, 1.08, -2.72); halfSize = vec3f(0.82, 0.23, 0.55); shade = 0.58; }
      case 4u: { center = vec3f(-0.34, 2.28, 0.95); halfSize = vec3f(0.18, 0.48, 0.22); shade = 0.34; }
      default: { center = vec3f(0.34, 2.18, 0.10); halfSize = vec3f(0.18, 0.43, 0.22); shade = 0.34; }
    }
  }
  return ModelPart(center, halfSize, shade);
}

struct ModelOut {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) color: vec3f,
  @location(2) alpha: f32,
};

@vertex
fn armyModelVertex(@builtin(vertex_index) vertexIndex: u32, @builtin(instance_index) instanceIndex: u32) -> ModelOut {
  let copyIndex = instanceIndex / armyModelParams.count;
  let model = armyModels[instanceIndex % armyModelParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let sourceKind = u32(model.a.w + 0.5);
  let kind = select(select(select(sourceKind, 0u, sourceKind == 7u), 2u, sourceKind == 8u), 5u, sourceKind >= 9u && sourceKind <= 11u);
  let partIndex = vertexIndex / 36u;
  let cube = cubePoint(vertexIndex % 36u);
  let part = modelPart(kind, partIndex);
  // Same 0.42s window used to slide the model between marker syncs also eases
  // the facing, along the shortest arc, from the pre-sync heading (c.w) to the
  // new one (b.w) — a road corner reads as a turn, not a snap.
  let motion = smoothstep(0.0, 1.0, (uniforms.sunTime.w - model.c.z) / 0.42);
  var headingDelta = model.b.w - model.c.w;
  headingDelta = headingDelta - 6.2831853 * round(headingDelta / 6.2831853);
  let patrolling = (u32(model.b.z) & 64u) != 0u;
  let orbit = uniforms.sunTime.w * 0.44 + model.c.y * 6.2831853;
  let heading = select(model.c.w + headingDelta * motion, orbit, patrolling);
  let cosine = cos(heading);
  let sine = sin(heading);
  // Map-scale strategic units: kept deliberately small so roads, towns and the
  // movement path still read at strategic zoom. Selection/pick hitbox is on the
  // flat marker, not the model, so this does not hurt selectability. Trimmed
  // again this pass (1.95 -> 1.7) to sit closer to the road ribbon width.
  // Infantry gets a 1.5x multiplier to match its authored model size.
  let scale = select(select(1.7, 2.55, kind == 0u), 2.15, (kind == 5u || kind == 12u))
    * select(${TROOP_MODEL_SCALE}, 1.0, kind == 5u || kind == 12u);
  var local = (part.center + cube.position * part.halfSize) * scale;

  // Marching gait. moveAmt is how far the unit shifted between the last two
  // ~2.5 Hz marker syncs (c.xy to a.xy) — effectively zero when halted, so a
  // stationary unit is perfectly still. Applied in model space (before the
  // heading rotation) so the step cycle rides the facing: infantry get a leg
  // swing, forward body bob and a counter-swinging arm; vehicles a faint bounce.
  // Deliberately slow cadences (halved from the original 8.5 / 3.4 rad/s) —
  // this is a strategic-tempo WW2 campaign, not a real-time skirmish, and a
  // brisk real-life walking pace read as constant background fidgeting at
  // the zoom levels the map is actually played at.
  let moveAmt = select(0.0,1.0,(u32(model.b.z)&2u)!=0u);
  let gait = uniforms.sunTime.w * 4.2 + model.c.x * 0.15;
  if (kind == 0u) {
    local.y += abs(sin(gait)) * 0.13 * scale * moveAmt;
    if (partIndex == 2u) { local.z += sin(gait) * 0.22 * scale * moveAmt; }
    if (partIndex == 3u) { local.z += sin(gait + 3.14159265) * 0.22 * scale * moveAmt; }
    if (partIndex == 4u || partIndex == 5u) { local.z += sin(gait + 3.14159265) * 0.12 * scale * moveAmt; }
  } else if (kind == 1u || kind == 2u || kind == 4u) {
    local.y += sin(uniforms.sunTime.w * 1.7 + model.c.y * 0.2) * 0.05 * scale * moveAmt;
  }

  let rotated = vec3f(local.x * cosine - local.z * sine, local.y, local.x * sine + local.z * cosine);
  let travel = select(0.0, clamp((uniforms.sunTime.w - model.d.w) / max(model.d.z, 0.0001), 0.0, 1.0), model.d.z > 0.0);
  let orbitOffset = select(vec2f(0.0), vec2f(cos(orbit), sin(orbit)) * 18.0, patrolling);
  let centerXZ = mix(model.a.xy, model.d.xy, travel) + vec2f(copyOffset, 0.0) + orbitOffset;
  // Ships ride the rendered sea surface instead of sampling the seabed.
  let surface = select(heightAt(centerXZ / uniforms.map.xy), 0.35, (kind == 5u || kind == 12u));
  let ground = surface + select(0.0, 17.0, (u32(model.b.z) & 32u) != 0u);
  // Ground lift tracks model scale so shrinking the unit doesn't leave it hovering.
  let worldPosition = vec3f(centerXZ.x + rotated.x, ground + rotated.y + scale * 0.2, centerXZ.y + rotated.z);
  let normal = normalize(vec3f(cube.normal.x * cosine - cube.normal.z * sine, cube.normal.y, cube.normal.x * sine + cube.normal.z * cosine));
  var output: ModelOut;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.normal = normal;
  output.color = unpackModelRgb(model.a.z) * part.shade;
  let closeFade = 1.0 - smoothstep(1500.0, 1900.0, uniforms.interaction.y);
  output.alpha = closeFade * (1.0 - mapFog(worldPosition.xz));
  let modelFlags = u32(model.b.z + 0.5);
  if ((modelFlags & 1u) != 0u) { output.color = mix(output.color, vec3f(1.0, 0.84, 0.40), 0.24); }
  // Authored army families share a single pipeline; missing files retain a fallback.
  if (sourceKind < 12u && (armyModelParams.mode & (1u << sourceKind)) != 0u) {
    output.position = vec4f(2.0, 2.0, 2.0, 1.0);
    output.alpha = 0.0;
  }
  return output;
}

@fragment
fn armyModelFragment(input: ModelOut) -> @location(0) vec4f {
  if (input.alpha < 0.01) { discard; }
  let light = 0.34 + max(dot(normalize(input.normal), normalize(vec3f(-0.45, 0.82, -0.34))), 0.0) * 0.66;
  return vec4f(input.color * light, input.alpha);
}

struct CountOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) color: vec3f,
  @location(2) @interpolate(flat) count: f32,
  @location(3) alpha: f32,
};

@vertex
fn armyKindCountVertex(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> CountOut {
  let copyIndex = instanceIndex / armyModelParams.count;
  let model = armyModels[instanceIndex % armyModelParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let travel = select(0.0, clamp((uniforms.sunTime.w - model.d.w) / max(model.d.z, 0.0001), 0.0, 1.0), model.d.z > 0.0);
  let worldXZ = mix(model.a.xy, model.d.xy, travel) + vec2f(copyOffset, 0.0);
  let worldPosition = vec3f(worldXZ.x, heightAt(worldXZ / uniforms.map.xy) + 17.0, worldXZ.y);
  let clip = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[vertexIndex];
  var output: CountOut;
  output.uv = corner;
  output.color = unpackModelRgb(model.a.z);
  output.count = model.b.x;
  output.alpha = (1.0 - smoothstep(1500.0, 1900.0, uniforms.interaction.y)) * (1.0 - mapFog(worldPosition.xz));
  let pixelCenter = vec2f(23.0, 1.0);
  // viewport.z (backing-store scale) holds the count badge at a constant CSS
  // size so it doesn't grow when the graphics preset lowers the render scale.
  let pixelOffset = (pixelCenter + corner * vec2f(10.5, 8.0)) * 2.0 * uniforms.viewport.z / uniforms.viewport.xy;
  output.position = clip + vec4f(pixelOffset * clip.w, -0.0002 * clip.w, 0.0);
  return output;
}

fn countGlyphBit(glyph: i32, col: i32, row: i32) -> f32 {
  if (col < 0 || col > 2 || row < 0 || row > 4) { return 0.0; }
  var mask = 0u;
  switch glyph {
    case 0: { mask = 0x7B6Fu; } case 1: { mask = 0x2492u; }
    case 2: { mask = 0x73E7u; } case 3: { mask = 0x79E7u; }
    case 4: { mask = 0x49EDu; } case 5: { mask = 0x79CFu; }
    case 6: { mask = 0x7BCFu; } case 7: { mask = 0x24A7u; }
    case 8: { mask = 0x7BEFu; } default: { mask = 0x79EFu; }
  }
  return select(0.0, 1.0, (mask & (1u << u32(row * 3 + col))) != 0u);
}

fn countGlyph(glyph: i32, p: vec2f, offsetX: f32) -> f32 {
  let local = vec2f((p.x - offsetX) / 0.31, p.y / 0.55);
  if (abs(local.x) > 1.2 || abs(local.y) > 1.2) { return 0.0; }
  // 3x3 supersample so the digits get a soft edge instead of blocky aliasing.
  var acc = 0.0;
  for (var sy = -1; sy <= 1; sy += 1) {
    for (var sx = -1; sx <= 1; sx += 1) {
      let s = local + vec2f(f32(sx) * 0.10, f32(sy) * 0.06);
      acc += countGlyphBit(glyph, i32(floor((s.x * 0.5 + 0.5) * 3.0)), i32(floor((0.5 - s.y * 0.5) * 5.0)));
    }
  }
  return acc / 9.0;
}

@fragment
fn armyKindCountFragment(input: CountOut) -> @location(0) vec4f {
  if (input.count < 1.0 || input.alpha < 0.01 || abs(input.uv.x) > 0.94 || abs(input.uv.y) > 0.86) { discard; }
  let count = i32(clamp(input.count + 0.5, 1.0, 99.0));
  var glyph = 0.0;
  if (count < 10) {
    glyph = countGlyph(count, input.uv, 0.0);
  } else {
    glyph = countGlyph(count / 10, input.uv, -0.34) + countGlyph(count % 10, input.uv, 0.34);
  }
  let edge = max(abs(input.uv.x), abs(input.uv.y));
  let base = mix(vec3f(0.08, 0.09, 0.07), input.color * 0.42, smoothstep(0.3, 0.95, edge));
  return vec4f(mix(base, vec3f(0.98, 0.96, 0.86), clamp(glyph, 0.0, 1.0)), input.alpha * 0.96);
}
`;
