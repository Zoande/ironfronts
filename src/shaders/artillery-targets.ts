import { commonWgsl } from './common';

const SHAFT_SEGMENTS = 12;
export const ARTILLERY_TARGET_VERTEX_COUNT = (SHAFT_SEGMENTS + 1) * 18;

/** A raised, faceted arrow follows the approach from each firing battery to its target. */
export const artilleryTargetShader = commonWgsl + /* wgsl */ `
struct Target { endpoints: vec4f, style: vec4f };
struct Params { count: u32, mode: u32, pad0: u32, pad1: u32 };
@group(1) @binding(0) var<storage, read> targets: array<Target>;
@group(1) @binding(1) var<uniform> params: Params;

struct ArrowOut {
  @builtin(position) position: vec4f,
  @location(0) light: f32,
  @location(1) along: f32,
  @location(2) alpha: f32,
};

@vertex
fn artilleryTargetVertex(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> ArrowOut {
  let record = targets[instance % params.count];
  let origin = record.endpoints.xy;
  let path = record.endpoints.zw - origin;
  let distance = length(path);
  let copy = f32(i32(instance / params.count) - 1) * uniforms.map.x;
  let shaftCount = ${SHAFT_SEGMENTS}u;
  let segment = vertex / 18u;
  let face = (vertex % 18u) / 6u;
  let corner = vertex % 6u;
  let far = array<f32, 6>(0.0, 0.0, 1.0, 1.0, 0.0, 1.0)[corner];
  let side = array<u32, 6>(0u, 1u, 0u, 0u, 1u, 1u)[corner];
  let ring = array<vec2f, 3>(vec2f(0.0, 1.0), vec2f(-0.88, -0.5), vec2f(0.88, -0.5));
  let isTip = segment == shaftCount;
  let t = select((f32(segment) + far) * 0.82 / f32(shaftCount), 0.82 + far * 0.18, isTip);
  let px = origin + path * t;
  let arc = sin(t * 3.14159265) * min(26.0, distance * 0.18);
  let zoom = uniforms.interaction.y;
  let width = min(distance * 0.11, clamp(zoom * 0.0038, 1.4, 8.0));
  let radius = width * select(mix(0.45, 1.0, t), (1.0 - far) * 2.8, isTip);
  let edge = ring[(face + side) % 3u] * radius;
  let normal = vec2f(-path.y, path.x) / max(distance, 0.001);
  let offset = px + normal * edge.x;
  let height = max(0.35, heightAt(px / uniforms.map.xy)) + 7.0 + arc + edge.y;
  var output: ArrowOut;
  output.position = uniforms.viewProjection * vec4f(offset.x + copy, height, offset.y, 1.0);
  output.light = array<f32, 3>(1.0, 0.48, 0.78)[face];
  output.along = t;
  output.alpha = select(0.67, 0.98, record.style.x > 0.5) * (1.0 - smoothstep(4500.0, 7200.0, zoom));
  return output;
}

@fragment
fn artilleryTargetFragment(input: ArrowOut) -> @location(0) vec4f {
  let pulse = smoothstep(0.67, 0.98, fract(input.along * 2.0 - uniforms.scene.x * 1.6));
  let red = mix(vec3f(0.39, 0.025, 0.018), vec3f(0.98, 0.23, 0.1), input.light);
  return vec4f(mix(red, vec3f(1.0, 0.60, 0.30), pulse * 0.55), input.alpha);
}
`;
