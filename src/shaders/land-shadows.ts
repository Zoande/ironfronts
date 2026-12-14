import { actorSupportWgsl, SUPPORT } from './actor-support';
import { aircraftMotionWgsl } from './aircraft-motion';
import { commonWgsl } from './common';
import { TROOP_MODEL_SCALE } from './land-animation-constants';

const COLUMNS = 4;
const ROWS = 20;
export const WAKE_VERTICES = COLUMNS * ROWS * 6;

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
  @location(3) water:vec3f,
};
@vertex fn landShadowVertex(@builtin(vertex_index) vertex:u32,@builtin(instance_index) instance:u32)->ShadowOut {
  let unit=units[instance%params.count];
  let kind=u32(unit.a.w);
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
  let radii=array<vec2f,4>(vec2f(.75,.75),vec2f(2.25,3.7),vec2f(2.9,4.7),vec2f(2.15,2.4));
  let corner=corners[vertex%6u];
  let ship=kind==5u||(kind>=9u&&kind<=12u);
  let family=select(select(kind,0u,kind==7u),2u,kind==8u||kind==6u);
  var local=corner*radii[min(family,3u)]*${TROOP_MODEL_SCALE};
  let travel=select(0.0,clamp((uniforms.sunTime.w-unit.d.w)/max(.0001,unit.d.z),0.0,1.0),unit.d.z>0.0);
  if(unit.anchor.x==${SUPPORT.chassis}.){local=corner*unit.anchor.yz*vec2f(1.59,1.31);}
  let river=unit.anchor.x==${SUPPORT.river}.;
  let watercraft=river || unit.anchor.x==${SUPPORT.vessel}.;
  let halfLength=max(1.,unit.anchor.z);
  let breadth=unit.anchor.y/halfLength;
  var current=vec2f(0.);
  if(ship){
    // Sweep strips around the recent stern track. The first tangent is
    // locked to the keel. With no history this is a straight, tapered V.
    let index=vertex/6u;
    let across=(f32(index%${COLUMNS}u)+corner.x*.5+.5)/${COLUMNS}.*2.-1.;
    let longitudinal=(f32(index/${COLUMNS}u)+corner.y*.5+.5)/${ROWS}.;
    let aft=mix(-1.089,4.26,longitudinal);
    let extent=.179+.295*(aft+1.089);
    let width=extent*across;
    var path=vec2f(0.,aft);
    var side=vec2f(1.,0.);
    if(aft>.25){
      let course=mix(unit.first,unit.last,travel);
      let t=(aft-.25)/4.01;
      let p0=vec2f(0.,.25);
      let p1=vec2f(0.,1.587);
      // A long shoulder curve carries the bow wave into the prop wash.
      // Ease toward the old bearing without folding the inner bank over.
      let p2=vec2f(select(mix(course.z*.396,course.x,.34),course.z*.396,river),mix(1.587,course.y,.85));
      let a=mix(p0,p1,t);
      let b=mix(p1,p2,t);
      let c=mix(p2,course.zw,t);
      let d=mix(a,b,t);
      let e=mix(b,c,t);
      path=mix(d,e,t);
      let tangent=normalize(e-d+vec2f(0.,.001));
      side=normalize(mix(side,vec2f(tangent.y,-tangent.x),smoothstep(.0,.91,t)*.84));
    }
    current=vec2f(width,aft);
    let flare=select(1.,1.-.72*smoothstep(-.23,1.53,aft),river);
    local=(path+side*width*flare)*halfLength;
  }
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
  let seaSurface=.44+oceanWaveHeight(xz,1.0-bankAt(xz/uniforms.map.xy));
  var grade=select(roadSurfaceAt(xz/uniforms.map.xy)+.035,seaSurface,ship);
  if (sortie) {
    grade=max(grade,seaSurface+.035);
    if((u32(unit.b.z)&16u)==0u){grade=mix(max(grade,pose.x+.02),grade,smoothstep(.0,.08,flight.z));}
  }
  if (river) { grade=pose.x+.061; }
  if (attached) {
    grade=select(SEA_LEVEL+oceanWaveHeight(origin,1.-bankAt(origin/uniforms.map.xy)),pose.x,unit.anchor.w>.5)+unit.anchor.z+.012;
  }
  if (crossing) { grade=crossingGrade(unit,pose)+.024-local.y*sin(pose.w); }
  if (unit.anchor.x==${SUPPORT.apron}.) { grade=pose.x+.012; }
  output.position=uniforms.viewProjection*vec4f(xz.x,grade,xz.y,1);
  output.uv=select(corner,current,ship);
  output.water=vec3f(xz,breadth);
  output.alpha=select(.32,0.0,ship)*(1.0-smoothstep(1500.0,1900.0,uniforms.interaction.y))
    *(1.0-mapFog(xz));
  if(crossing){output.alpha*=1.-smoothstep(.0,.47,pose.z);}
  if(aircraft){output.alpha*=1.0-.52*flight.z;}
  if(kind==18u){output.alpha=0.0;}
  output.ship=select(select(0.0,1.0,ship),2.,river);
  if(sortie){output.ship=3.;}
  if(ship){
    let wake=select(0.,unit.anchor.w,watercraft);
    output.alpha=wake*(1.-smoothstep(230.,655.,uniforms.interaction.y))*(1.-mapFog(xz));
  }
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
  if(input.ship>.5) {
    // Foam belongs to the observed ship and ends exactly at the bank.
    let xz=input.water.xy;
    let water=select(1.-landAt(xz/uniforms.map.xy),waterwayAt(xz/uniforms.map.xy),input.ship>1.5);
    if(input.alpha<.004 || water<.59){discard;}
    let time=uniforms.scene.x;
    let aft=input.uv.y;
    let beam=input.water.z;
    let radius=texelFootprint(vec3f(xz.x,SEA_LEVEL,xz.y));
    let age=max(0.,aft-.85);
    let side=input.uv.x;
    let sea=detailMap(marineUv(xz,vec2f(.712,.702),10.79),11,10.79,radius);
    let churn=detailMap(input.uv*vec2f(15.,14.)-vec2f(.041,time*2.33),11,7.58,radius);
    let eddy=sea.g*.58+churn.g*.42-.5;
    let across=abs(side+eddy*(.046+.079*age));
    let rim=beam*.878*smoothstep(-1.051,-.626,aft);
    let spread=rim+max(0.,aft+.896)*.174;
    let lobe=spread-across;
    let border=.042+.019*max(0.,aft)+.078*abs(eddy);
    let whitecap=1.-smoothstep(.007,border,abs(lobe));
    let lace=smoothstep(.22,.72,.24*sea.r+.65*churn.r+.43*churn.g);
    let curl=.5+.5*sin(lobe*51.+time*2.04+eddy*4.44);
    let falloff=1.-smoothstep(.48,4.255,aft);
    let starts=smoothstep(-1.065,-.946,aft);
    let shoulder=(1.-smoothstep(.0,.181+.075*age,abs(lobe)))*curl*curl;
    let keel=beam*(.85-.24*smoothstep(0.,1.,aft))*smoothstep(-1.088,-.39,aft);
    let contact=(1.-smoothstep(.004,.038,abs(across-keel)))*(1.-smoothstep(.54,1.,aft));
    let stern=.53*beam+.084*age;
    let wash=(1.-smoothstep(.017,stern*.73+.034,abs(across-stern*.72)))*
      smoothstep(.62,1.088,aft)*(1.-smoothstep(.96,4.19,aft));
    let froth=(.893*whitecap+.351*shoulder)*falloff + .67*wash + .372*contact;
    let energy=(.52+.71*lace+eddy*.41)*starts*input.alpha;
    let dark=vec3f(.28,.479,.509);
    let lit=vec3f(.829,.949,.96);
    let seaLight=mix(vec3f(.32,.44,.621),vec3f(1.),uniforms.lighting.x);
    let tint=mix(dark,lit,clamp(froth+.176+lace*.35,0.,1.))*seaLight;
    return vec4f(tint,min(.891,froth*energy));
  }
  let alpha=(1.0-smoothstep(.15,1.0,length(input.uv)))*input.alpha;
  return vec4f(.025,.035,.025,alpha);
}
`;
