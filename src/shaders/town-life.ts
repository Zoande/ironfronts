import { commonWgsl } from './common';

export const GULL_VERTICES = 42;

export const townLifeShader = commonWgsl + /* wgsl */ `
struct LifeOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) tint: vec3f,
  @location(2) @interpolate(flat) motion: vec4f,
  @location(3) @interpolate(flat) center: vec3f,
};

@vertex
fn lifeVertex(@builtin(vertex_index) n: u32, @location(0) pos: vec4f, @location(1) motion: vec4f) -> LifeOutput {
  let m = uniforms.viewProjection;
  var out: LifeOutput;
  out.motion = motion;
  out.center = pos.xyz;
  if (motion.w < 1.5) {
    let corners = array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
    let st = corners[n];
    let right = normalize(vec3f(m[0][0],m[1][0],m[2][0]));
    let up = normalize(vec3f(m[0][1],m[1][1],m[2][1]));
    out.position = m * vec4f(pos.xyz + (right*st.x + up*st.y)*pos.w, 1.);
    out.uv = st;
    let rim = dot(right*st.x + up*st.y,uniforms.sunTime.xyz);
    let lamp = vec3f(.13,.17,.23) + uniforms.lighting.x*vec3f(.782,.759,.694)
      + uniforms.lighting.y*vec3f(.45,.24,.14);
    out.tint = lamp*(.935 + st.y*.106 + rim*.132 - motion.w*(.287-.19*motion.x));
  } else {
    // Primary feathers lag behind the beating arm. Both wings bank
    // inward as the gull wheels around the harbour.
    var p:vec3f;
    var tone=1.;
    if (n < 36u) {
      let side=select(-1.,1.,n>=18u);
      let j=n % 18u;
      let edge=array<u32,6>(0u,1u,0u,0u,1u,1u)[j%6u];
      let arm=j/6u + array<u32,6>(0u,0u,1u,1u,0u,1u)[j%6u];
      let u=array<f32,4>(.02,.37,.605,.908)[arm];
      let fore=array<f32,4>(.11,.164,.062,-.219)[arm];
      let chord=array<f32,4>(.246,.239,.142,.006)[arm];
      let beat=motion.z;
      let y=array<f32,4>(0.,.079+beat*.274,.058+beat*.5,-.041+beat*.736)[arm];
      p=vec3f(fore-chord*f32(edge),y-.213*side*u,side*u*(1.-beat*beat*.32));
      tone=select(.903,.247,arm==3u);
    } else {
      p=array<vec3f,6>(vec3f(.287,.012,0.),vec3f(-.152,0.,-.092),vec3f(-.152,0.,.092),
        vec3f(-.081,0.,0.),vec3f(-.31,.04,.108),vec3f(-.31,.04,-.108))[n-36u];
    }
    let h=vec2f(cos(motion.x),sin(motion.x));
    let rel=vec3f(h*p.x+vec2f(-h.y,h.x)*p.z,p.y).xzy;
    out.uv=vec2f(0.);
    out.tint=vec3f(1.,.989,.947)*tone*(.43+.64*uniforms.lighting.x);
    out.position=m*vec4f(pos.xyz+rel*pos.w,1.);
  }
  return out;
}

@fragment
fn lifeFragment(input: LifeOutput) -> @location(0) vec4f {
  let p = input.center;
  let motion = input.motion;
  var alpha = motion.y * (1.-mapFog(p.xz));
  var color = input.tint;
  if (motion.w < 1.5) {
    let phase=vec2f(motion.z,1.-motion.z);
    let curl=textureSampleLevel(materialTexture,materialSampler,input.uv*.282+phase,9,1.14).rgb-.5;
    let r=length(input.uv+curl.rg*.307);
    alpha *= (1.-smoothstep(.064,.983,r)) * (.88+curl.b*.719);
    color *= 1.+curl.g*.291;
  }
  if (alpha < .005) { discard; }
  return vec4f(applyCampaignFog(atmosphere(color,p),p.xz),alpha);
}
`;
