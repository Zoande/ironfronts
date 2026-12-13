/** Offscreen catalogue light stage. These shaders are bundled only into the
 * on-demand worker. One depth tile is shared by the two comparison panes. */
export const turntableVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float paint;
layout(location=3) in float ao;
uniform vec4 materials[64];
uniform vec4 view;
uniform vec4 framing;
uniform vec3 props;
uniform highp int pass;
out vec3 local;
out vec3 n;
out vec3 lightUV;
out float shelter;
flat out vec4 surface;
const vec3 light = normalize(vec3(-.57,.96,.49));
vec3 turn(vec3 p) {
  return vec3(p.x*view.x-p.z*view.y, p.y, p.z*view.x+p.x*view.y);
}
vec3 shadowClip(vec3 p) {
  vec3 right = normalize(cross(vec3(0,1,0),light));
  return vec3(dot(right,p),dot(cross(light,right),p),-dot(light,p))*props.x;
}
void main() {
  vec3 p = turn(position);
  local = position;
  n = turn(normal);
  surface = materials[int(paint)];
  shelter = ao;
  vec3 clip = shadowClip(p);
  lightUV = clip*.5+.5;
  if (pass == 0) {
    gl_Position=vec4(clip,1.);
    return;
  }
  if (pass == 1) {
    p -= (p.y-props.y+props.z)*light/light.y;
  }
  vec2 q = vec2(p.x,p.y*view.z-p.z*view.w);
  gl_Position = vec4(q*framing.xy+framing.zw,-(p.z*view.z+p.y*view.w)*props.x*.68,1.);
}`;

export const turntableFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 local;
in vec3 n;
in vec3 lightUV;
in float shelter;
flat in vec4 surface;
uniform vec4 view;
uniform vec3 props;
uniform highp int pass;
uniform sampler2DShadow sunlight;
out vec4 color;
const vec3 light = normalize(vec3(-.57,.96,.49));

float hash(vec3 p) {
  p = fract(p*.1031);
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float shade(float facing) {
  vec3 lookup = lightUV - vec3(0,0,.00063+.00195*(1.-facing));
  vec2 r = vec2(.00067,.00028);
  return .25*(texture(sunlight,lookup+vec3(r,0))+texture(sunlight,lookup-vec3(r,0))
              +texture(sunlight,lookup+vec3(-r.y,r.x,0))+texture(sunlight,lookup+vec3(r.y,-r.x,0)));
}
void main() {
  if (local.y < props.y) discard;
  if (pass == 0) { color = vec4(1); return; }
  if (pass == 1) {
    color = vec4(.008,.010,.009,.29);
    return;
  }
  vec3 normal = normalize(n);
  vec3 eye = vec3(0,view.w,view.z);
  float facing = max(0.,dot(normal,light));
  float visibility = facing > .01 ? shade(facing) : 0.;
  float sun = visibility*facing;
  float gloss = surface.w;
  vec3 reflected = reflect(-eye,normal);
  vec3 halfVector = normalize(light+eye);
  float spec = pow(max(dot(normal,halfVector),0.),mix(9.,121.,gloss));
  float rim = pow(1.-clamp(dot(normal,eye),0.,1.),3.);
  vec3 bounce = mix(vec3(.26,.205,.152),vec3(.445,.574,.72),.5+.5*normal.y);
  vec3 sky = vec3(.51,.68,.84) * smoothstep(-.1,.89,reflected.y);
  float strip = pow(max(dot(reflected,normalize(vec3(.79,.48,-.284))),0.),14.);
  float grain = hash(floor(local*props.x*347.));
  float mottle = hash(floor(local*props.x*84.)+.71);
  vec3 albedo = surface.rgb*(.945+.074*grain+.036*mottle);
  vec3 fill = vec3(.99,.901,.757)*sun*1.22;
  float edge = max(0.,dot(normal,normalize(vec3(.72,.49,-.65))));
  vec3 lit = albedo*albedo*(fill+bounce*max(.21,shelter)+vec3(.33,.45,.54)*edge);
  lit += vec3(1.,.876,.65)*spec*(.026+.46*gloss*gloss)*visibility;
  lit += (sky*(.134+.27*rim)+vec3(.74,.884,1.)*strip)*gloss*gloss*shelter;
  lit += (.019+gloss*.084)*rim*vec3(.89,.94,1.)*shelter;
  // A soft shoulder preserves highlights in pale paint and brass.
  lit = lit/(.847+lit*.37);
  color = vec4(sqrt(clamp(lit,0.,1.)),1.);
}`;
