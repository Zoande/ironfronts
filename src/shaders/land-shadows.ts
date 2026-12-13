import { actorSupportWgsl, SUPPORT } from './actor-support';
import { aircraftMotionWgsl } from './aircraft-motion';
import { commonWgsl } from './common';
import { TROOP_MODEL_SCALE } from './land-animation-constants';

/** Soft contact shadows keep the small models grounded without shadow-map draws. */
export const landShadowShader = commonWgsl + actorSupportWgsl + aircraftMotionWgsl + /* wgsl */ `
struct Params { count:u32, mode:u32, pad0:u32, pad1:u32 };
@group(1) @binding(0) var<storage,read> units:array<Actor>;
@group(1) @binding(1) var<uniform> params:Params;
struct ShadowOut {
  @builtin(position) position:vec4f,
  @location(0) uv:vec2f,
  @location(1) alpha:f32,
  @location(2) @interpolate(flat) ship:f32,
};
@vertex fn landShadowVertex(@builtin(vertex_index) vertex:u32,@builtin(instance_index) instance:u32)->ShadowOut {
  let unit=units[instance%params.count];
  let kind=u32(unit.a.w);
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
  let radii=array<vec2f,4>(vec2f(.75,.75),vec2f(2.25,3.7),vec2f(2.9,4.7),vec2f(2.15,2.4));
  let corner=corners[vertex];
  let ship=kind==5u||(kind>=9u&&kind<=12u);
  let family=select(select(kind,0u,kind==7u),2u,kind==8u||kind==6u);
  var local=select(corner*radii[min(family,3u)]*${TROOP_MODEL_SCALE},vec2f(corner.x*6.5,corner.y*12.0+9.0),ship);
  // The new silhouettes have different beam and length at the authored map scale.
  let paintedShip = ship;
  let hulls = array<vec2f,5>(vec2f(3.15,13.65),vec2f(3.20,15.6),vec2f(1.46,12.1),vec2f(1.08,10.4),vec2f(1.96,14.4));
  let hull = hulls[select(0u,clamp(kind,9u,12u)-8u,kind>=9u)];
  if (paintedShip) {
    local = vec2f(corner.x * hull.x * 4.0, mix(-hull.y,hull.y*3.1,corner.y*.5+.5));
  }
  let travel=select(0.0,clamp((uniforms.sunTime.w-unit.d.w)/max(.0001,unit.d.z),0.0,1.0),unit.d.z>0.0);
  let aircraft=(kind>=14u&&kind<=16u)||kind==19u;
  let sortie=unit.anchor.x==${SUPPORT.flight}.;
  let pose=mix(unit.first,unit.last,travel);
  var flight=vec4f(0);
  if(sortie){
    let size=mix(unit.anchor.y,unit.anchor.z,travel);
    let extent=select(select(vec2f(6.6,5.1),vec2f(8.7,6.1),kind==16u),vec2f(5.35,4.52),kind==14u);
    local=corner*extent*size;
    flight.z=pose.y;
    if((u32(unit.b.z)&144u)==144u){flight.z*=1.-travel*travel;}
  } else if(aircraft){flight=aircraftMotion(u32(unit.b.z),unit.c.y,unit.c.z);}
  var heading=actorHeading(unit);
  if (!aircraft && (u32(unit.b.z)&8u)!=0u && kind>0u && kind!=7u && kind!=5u && kind!=11u) { heading=unit.c.w; }
  let offset=vec2f(local.x*cos(heading)-local.y*sin(heading),local.x*sin(heading)+local.y*cos(heading));
  let origin=mix(unit.a.xy,unit.d.xy,travel);
  let attached=unit.anchor.x==${SUPPORT.cargo}.;
  let crossing=unit.anchor.x==${SUPPORT.ramp}.;
  let center=origin+vec2f(f32(i32(instance/params.count)-1)*uniforms.map.x,0)
    + select(vec2f(0.),unit.anchor.y*vec2f(cos(heading),sin(heading)),attached);
  if(sortie){
    let sun=uniforms.sunTime.xyz;
    let falling=(u32(unit.b.z)&144u)==144u;
    let above=max(0.,pose.x-max(SEA_LEVEL,roadSurfaceAt(origin/uniforms.map.xy)))*select(1.,1.-travel*travel,falling);
    flight=vec4f(-sun.xz*min(28.,above/max(.27,sun.y)),flight.zw);
  }
  let xz=center+offset+select(vec2f(0),flight.xy,aircraft);
  var output:ShadowOut;
  let seaSurface=.50+oceanWaveHeight(xz,1.0-bankAt(xz/uniforms.map.xy));
  var grade=select(roadSurfaceAt(xz/uniforms.map.xy)+.035,seaSurface,ship);
  if (sortie) {
    grade=max(grade,seaSurface+.035);
    if((u32(unit.b.z)&16u)==0u){grade=mix(max(grade,pose.x+.02),grade,smoothstep(.0,.08,flight.z));}
  }
  if (attached) { grade=SEA_LEVEL+oceanWaveHeight(origin,1.-bankAt(origin/uniforms.map.xy))+unit.anchor.z+.012; }
  if (crossing) { grade=crossingGrade(unit,pose)+.024-local.y*sin(pose.w); }
  if (unit.anchor.x==${SUPPORT.apron}.) { grade=pose.x+.012; }
  output.position=uniforms.viewProjection*vec4f(xz.x,grade,xz.y,1);
  output.uv=select(corner,local/hull,paintedShip);
  output.alpha=select(.32,0.0,ship)*(1.0-smoothstep(1500.0,1900.0,uniforms.interaction.y))
    *(1.0-mapFog(xz));
  if(crossing){output.alpha*=1.-smoothstep(.0,.47,pose.z);}
  if(aircraft){output.alpha*=1.0-.52*flight.z;}
  if(kind==18u){output.alpha=0.0;}
  output.ship=select(select(0.0,1.0,ship),2.0,paintedShip);
  if(sortie){output.ship=3.;}
  if(ship){output.alpha=select(0.0,.42,(u32(unit.b.z)&2u)!=0u)*(1.0-smoothstep(1500.0,1900.0,uniforms.interaction.y))*(1.0-mapFog(xz));}
  if((u32(unit.b.z)&16u)!=0u){output.alpha*=1.0-smoothstep(3.0,5.0,uniforms.sunTime.w-unit.c.y);}
  output.alpha*=transferOpacity(unit.b.y,uniforms.sunTime.w-unit.d.w);
  return output;
}
@fragment fn landShadowFragment(input:ShadowOut)->@location(0) vec4f {
  if (input.ship>2.5) {
    let v=vec2f(abs(input.uv.x),input.uv.y);
    let body=length((v-vec2f(0.,-.03))*vec2f(6.5,1.1));
    let wings=length((v-vec2f(0.,-.18+v.x*.13))*vec2f(1.11,4.6));
    let tail=length((v-vec2f(0.,.61))*vec2f(2.83,6.7));
    let ink=1.-smoothstep(.42,1.18,min(body,min(wings,tail)));
    return vec4f(.028,.033,.021,input.alpha*ink);
  }
  if (input.ship>1.5) {
    let aft=input.uv.y;
    let across=abs(input.uv.x);
    let wavefront=smoothstep(-1.0,-.55,aft);
    let spread=wavefront*.82+max(0.0,aft+.86)*.62;
    let age=max(0.0,aft-1.0);
    let washWidth=.18+age*.48;
    let t=uniforms.sunTime.w;
    let eddy=valueNoise(input.uv*vec2f(7,22)-vec2f(0,t*2.7));
    let rim=1.0-smoothstep(.04,.24+age*.10,abs(across-spread+.09*(eddy-.5)));
    let crest=.60+.40*sin(22.0*(aft-across*.4)-2.5*t);
    let wash=(1.0-smoothstep(.02,washWidth,across))*smoothstep(.72,1.14,aft);
    let fade=smoothstep(-1.0,-.83,aft)*(1.0-smoothstep(.65,3.10,aft));
    let alpha=(rim*(.52+.48*crest)+wash*(.40+.60*eddy))*fade*(.52+.48*eddy);
    return vec4f(.74,.87,.88,alpha*input.alpha);
  }
  if(input.ship>.5){
    let along=input.uv.y*.5+.5;
    let spread=.13+along*.78;
    let edge=abs(abs(input.uv.x)-spread);
    let foam=1.0-smoothstep(.015,.12,edge);
    let churn=(1.0-smoothstep(.05,.27,abs(input.uv.x)))*(1.0-along)*.65;
    let noise=valueNoise(input.uv*vec2f(30,48)+vec2f(0,-uniforms.sunTime.w*1.8));
    let fade=smoothstep(.02,.18,along)*(1.0-smoothstep(.55,1.0,along));
    return vec4f(.78,.87,.86,(foam+churn)*fade*(.4+.6*noise)*input.alpha);
  }
  let alpha=(1.0-smoothstep(.15,1.0,length(input.uv)))*input.alpha;
  return vec4f(.025,.035,.025,alpha);
}
`;
