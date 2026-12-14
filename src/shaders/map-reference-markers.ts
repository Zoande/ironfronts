import { commonWgsl } from './common';
import { COUNTRY_LABEL_FADE_END_ALTITUDE } from './country-labels';

export const MAP_REFERENCE_VERTEX_COUNT = 18;

/** Small faceted studs projected as world geometry, with no animated treatment. */
export const mapReferenceMarkerShader = commonWgsl + /* wgsl */ `
struct ReferenceMarker { anchor: vec4f, motion: vec4f };
struct ReferenceParams { count: u32, mode: u32, pad0: u32, pad1: u32 };
@group(1) @binding(0) var<storage, read> markers: array<ReferenceMarker>;
@group(1) @binding(1) var<uniform> params: ReferenceParams;

struct ReferenceOut {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
  @location(1) @interpolate(flat) opacity: f32,
};

@vertex
fn mapReferenceVertex(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> ReferenceOut {
  let marker = markers[instance % params.count];
  let kind = marker.anchor.z;
  let isArmy = kind == 2.0;
  let isSea = kind == 1.0;
  var xz = marker.anchor.xy;
  if (isArmy) {
    let t = clamp((uniforms.sunTime.w - marker.motion.w) / max(marker.motion.z, 0.0001), 0.0, 1.0);
    if (marker.motion.z > 0.0) { xz = mix(xz, marker.motion.xy, t); }
  }

  let hexagon = array<vec2f, 6>(vec2f(1.0, 0.0), vec2f(0.5, 0.8660254), vec2f(-0.5, 0.8660254),
    vec2f(-1.0, 0.0), vec2f(-0.5, -0.8660254), vec2f(0.5, -0.8660254));
  let face = vertex / 3u;
  let corner = vertex % 3u;
  let a = hexagon[face];
  let b = hexagon[(face + 1u) % 6u];
  let radial = select(select(a, b, corner == 2u), vec2f(0.0), corner == 0u);
  let rise = select(0.0, 0.62, corner == 0u);
  let zoom = uniforms.interaction.y;
  let scale = select(select(0.0040, 0.0026, isSea), 0.0058, isArmy);
  let radius = clamp(zoom * scale, select(0.8, 1.5, isArmy), select(35.0, 44.0, isArmy));
  let vertexXZ = xz + radial * radius;
  var ground = marker.anchor.w + 0.65 + radius * 0.28;
  if (isArmy) { ground = max(0.35, heightAt(vertexXZ / uniforms.map.xy)) + 0.12; }
  let copy = f32(i32(instance / params.count) - 1) * uniforms.map.x;
  let position = vec3f(vertexXZ.x + copy, ground + rise * radius, vertexXZ.y);

  let sideNormal = normalize(vec3f((a.x + b.x) * 0.66, 1.0, (a.y + b.y) * 0.66));
  let light = 0.55 + 0.45 * max(0.0, dot(sideNormal, normalize(vec3f(-0.42, 0.81, -0.39))));
  let bronze = vec3f(0.86, 0.66, 0.37);
  let silver = vec3f(0.78, 0.81, 0.82);
  let army = vec3f(0.95, 0.23, 0.18);
  let markerFade = 1.0 - smoothstep(${(COUNTRY_LABEL_FADE_END_ALTITUDE * 0.6).toFixed(1)},
    ${COUNTRY_LABEL_FADE_END_ALTITUDE.toFixed(1)}, uniforms.camera.y);
  let opacity = select(select(0.89 * 0.70, 0.89 * 0.50, isSea) * markerFade, 1.0, isArmy);
  var output: ReferenceOut;
  output.position = uniforms.viewProjection * vec4f(position, 1.0);
  output.color = select(select(bronze, silver, isSea), army, isArmy) * light;
  // At street scale the real waterfront and selected actor replace the
  // survey studs. Otherwise a sea waypoint appears through the hull.
  output.opacity = opacity * smoothstep(82.0, 285.0, zoom) * (1.0 - mapFog(position.xz))
    * (1.-smoothstep(1.47,2.78,distance(position.xyz,uniforms.camera.xyz)/max(1.,zoom)));
  return output;
}

@fragment
fn mapReferenceFragment(input: ReferenceOut) -> @location(0) vec4f {
  if (input.opacity <= 0.0) { discard; }
  return vec4f(input.color, input.opacity);
}
`;
