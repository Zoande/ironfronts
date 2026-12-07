/** The mesh, ground shadow and formation badge sample the same patrol path. */
export const aircraftMotionWgsl = /* wgsl */ `
fn aircraftMotion(flags:u32, phase:f32, changed:f32) -> vec4f {
  let previous=(flags>>8u)&7u;
  let t=smoothstep(0.0,1.35,uniforms.sunTime.w-changed);
  let flying=mix(f32(previous!=0u),f32((flags&128u)!=0u),t);
  let patrol=mix(f32(previous==2u),f32((flags&64u)!=0u),t);
  let orbit=uniforms.sunTime.w*.44+phase*6.2831853;
  return vec4f(vec2f(cos(orbit),sin(orbit))*18.0*patrol,flying,patrol);
}
`;
