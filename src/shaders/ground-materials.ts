// Inputs for the terrain, the road ribbon and fine vegetation. Match plot
// coordinates exactly across passes, including the antimeridian.
export const groundMaterials = /* wgsl */ `
fn farmlandUv(p: vec2f) -> vec2f {
  // Choose integral repeats in X to line up the first and last world copy.
  let basis = round(uniforms.map.xx / vec2f(278.0, 980.0)) / uniforms.map.x;
  let uv = vec2f(dot(p, basis), dot(p, vec2f(-basis.y, basis.x)));
  return uv + vec2f(sin(uv.y * 6.2831853), cos(uv.x * 6.2831853)) * 0.013;
}

// Smooth the occupancy masks across biome boundaries. The filters for
// colour alone cannot soften the edge of a categorical material.
fn groundCover(uv: vec2f) -> vec4f {
  let s = surfaceAt(uv);
  let farm = (s.r == 0u || s.r == 1u) && s.g != 1u && s.g < 6u && s.a > 0u;
  let siteAmount = select(0.0, (f32(s.b) - 128.0) / 127.0, s.a > 0u && uniforms.terrainInfo.z > 0.0);
  return vec4f(select(0.0, select(1.0, 0.74, s.r == 1u), farm), select(0.0, 1.0, s.r == 2u),
    siteAmount, select(0.0, 1.0, s.r == 4u && s.a > 0u));
}

fn coverAt(uv: vec2f) -> vec4f {
  let cell = 1.0 / vec2f(textureDimensions(surfaceTexture));
  let p = uv / cell - 0.5;
  let a = (floor(p) + 0.5) * cell;
  return mix(mix(groundCover(a), groundCover(a + vec2f(cell.x, 0.0)), fract(p.x)),
    mix(groundCover(a + vec2f(0.0, cell.y)), groundCover(a + cell), fract(p.x)), fract(p.y));
}

fn cultivation(coverage: vec4f, fertility: f32, elevation: f32, slope: f32, bank: f32, track: f32) -> f32 {
  let arable = (1.0 - smoothstep(0.08, 0.3, slope)) * (1.0 - smoothstep(18.0, 34.0, elevation))
    * (1.0 - smoothstep(0.36, 0.82, bank)) * (1.0 - smoothstep(0.23, 0.73, track));
  let landUse = coverage.x * (1.0 - smoothstep(0.04, 0.59, abs(coverage.z)));
  return arable * smoothstep(0.12, 0.43, fertility) * landUse;
}

fn pavingAmount(c: vec4f) -> f32 {
  let street = c.w * (1.0 - smoothstep(0.02,0.64,-c.z));
  return max(street, smoothstep(0.04, 0.64, c.z));
}

fn courtyard(pos: vec2f, radius: f32) -> vec3f {
  let course = vec2f(dot(pos, vec2f(.9063,.4226)),dot(pos,vec2f(-.4226,.9063)));
  let brick = detailMap(course, 6, 6.46, radius) - 0.5;
  return vec3f(.9063*brick.x-.4226*brick.y, .4226*brick.x+.9063*brick.y, brick.b);
}
`;
