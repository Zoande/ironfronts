/** Additional poses are renderer-local. Keep the 16-float movement record
 * used by combat events, losses and the flat map unchanged. The last three
 * vec4s are an attachment and two samples at the movement endpoints. */
export const POSE_SIZE = 12;
export const INSTANCE_SIZE = 16 + POSE_SIZE;
export const SUPPORT = { ground: 0, apron: 1, ramp: 2, cargo: 3, flight: 4, vessel: 5, chassis: 6, river: 7 } as const;

export const actorSupportWgsl = /* wgsl */ `
struct Actor {
  a: vec4f, b: vec4f, c: vec4f, d: vec4f,
  anchor: vec4f, first: vec4f, last: vec4f,
};
fn actorHeading(actor:Actor) -> f32 {
  let age=uniforms.sunTime.w-actor.d.w;
  let phase=select(smoothstep(0.0,.42,age),clamp(age/max(.001,actor.d.z),0.,1.),
    actor.anchor.x==${SUPPORT.flight}.);
  let turn=actor.b.w-actor.c.w;
  return actor.c.w+(turn-6.2831853*round(turn/6.2831853))*phase;
}
fn crossingGrade(actor:Actor, pose:vec4f) -> f32 {
  return pose.x + pose.y * oceanWaveHeight(actor.anchor.yz, 1.-bankAt(actor.anchor.yz/uniforms.map.xy));
}
fn deckSway(center:vec2f, docked:bool) -> vec2f {
  let t=uniforms.scene.x;
  // Share one pivot between a hull and everything it carries. Mooring
  // restricts rotation, while the assembly still rises with the tide.
  let sea=(1.0-bankAt(center/uniforms.map.xy));
  let swell=select(.13+.87*sea,0.,docked);
  return vec2f(sin(t*.85+center.x*.046)*.018,sin(t*.61+center.y*.071)*.009)*swell;
}
`;
