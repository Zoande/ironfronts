export const GANGWAY_PARTS = 112;

/** A stationary pile-supported approach and an articulated steel leaf. The
 * leaf and its handrails rotate about the same hinge. All dimensions below
 * are half extents, along negative local Z from shore to the side gate. */
export const gangwayWgsl = /* wgsl */ `
fn transferProp(vertex:u32,m:ArmyModel,copy:f32)->ModelOut {
  let part=vertex/36u;let face=(vertex/6u)%6u;
  let uv=array<vec2f,6>(vec2f(-1,-1),vec2f(-1,1),vec2f(1,-1),vec2f(-1,1),vec2f(1,1),vec2f(1,-1))[vertex%6u];
  let signFace=select(-1.,1.,face%2u==1u);
  var v=vec3f(signFace,uv.x,uv.y);var normal=vec3f(signFace,0,0);
  if(face/2u==1u){v=vec3f(uv.x,signFace,uv.y);normal=vec3f(0,signFace,0);}
  if(face/2u==2u){v=vec3f(uv.x,uv.y,signFace);normal=vec3f(0,0,signFace);}
  let time=uniforms.sunTime.w;
  let t=clamp((time-m.c.z)/.46,0.,1.);
  var heading=m.b.w;
  var base=m.a.xy;
  let beach=m.a.z==2.;
  let parcel=m.a.z==3.;
  let oak=select(vec3f(.47,.353,.236),vec3f(.53,.415,.289),beach);
  let frame=select(vec3f(.187,.229,.25),vec3f(.32,.23,.166),beach);
  let stripe=vec3f(.90,.746,.411);
  let ivory=vec3f(.852,.821,.675);
  let iron=vec3f(.128,.148,.156);
  var tint=oak;
  var size=vec3f(0);
  var off=vec3f(0);
  var local=vec3f(0);
  if(parcel){
    let turn=m.d.y-heading;
    heading+=(turn-6.2831853*round(turn/6.2831853))*smoothstep(0.,.42,time-m.c.z);
    base+=m.c.xy*t;
    let tide=oceanWaveHeight(m.d.zw,1.-bankAt(m.d.zw/uniforms.map.xy));
    let y=mix(m.b.x,m.b.z,t)+mix(m.c.w,m.d.x,t)*tide;
    if(part==0u){size=vec3f(.273,.171,.194);}
    if(part==1u||part==2u){size=vec3f(.024,.179,.20);off.x=select(-.157,.157,part==2u);tint=iron;}
    if(part==3u){size=vec3f(.061,.041,.007);off=vec3f(0,.039,-.194);tint=ivory;}
    local=off+v*size+vec3f(0,y+1.031,-.396);
  }else{
    let ramp=m.a.w;
    let open=mix(m.c.w,m.d.x,t);
    let wave=oceanWaveHeight(m.c.xy,1.-bankAt(m.c.xy/uniforms.map.xy));
    let slope=(m.b.z+wave-m.b.x)/ramp;
    let hinge=max(0.,ramp-min(8.47,.69*ramp));
    let side=select(-1.,1.,part%2u==1u);
    let width=select(2.346,2.184,beach);
    let plank=ramp/36.;
    var fixed=false;
    if(part<36u){
      let z=(f32(part)+.5)*plank;
      off=vec3f(0,-.091,-z);
      size=vec3f(width+.12*max(0.,z-ramp+3.),.091,plank*.5-.006);
      tint=oak*(.89+.204*fract(f32(part)*.618));
    }else if(part<48u){
      let k=(part-36u)/2u;
      let u=f32(k)/5.;
      let z=hinge*u;
      size=vec3f(.125,1.98,.131);
      off=vec3f(side*(width-.16),-2.067,-z);
      tint=vec3f(.239,.178,.128);
      fixed=true;
    }else if(part<52u){
      let front=part>=50u;
      let span=select(hinge,ramp-hinge,front);
      size=vec3f(.143,.158,span*.5);
      off=vec3f(side*(width-.15),-.231,select(0.,-hinge,front)-span*.5);
      tint=frame;
      fixed=!front;
    }else if(part<66u){
      let u=f32((part-52u)/2u)/6.;
      size=vec3f(.047,.399,.051);
      off=vec3f(side*(width-.066),.364,-u*(ramp-2.84));
      tint=frame;
    }else if(part<74u){
      let high=part>=70u;
      let front=part%4u>=2u;
      let span=select(hinge,max(0.,ramp-hinge-2.84),front);
      size=vec3f(.048,select(.025,.046,high),span*.5);
      off=vec3f(side*(width-.066),select(.36,.756,high),select(0.,-hinge,front)-span*.5);
      tint=select(iron,ivory,high);
      fixed=!front;
    }else if(part<78u){
      let front=part>=76u;
      let span=select(hinge,ramp-hinge,front);
      size=vec3f(.064,.012,span*.4999);
      off=vec3f(side*1.874,.009,select(0.,-hinge,front)-span*.5);
      tint=ivory;
      fixed=!front;
    }else if(part<82u){
      let front=part>=80u;
      let span=select(hinge,ramp-hinge,front);
      size=vec3f(.226,.016,span*.499);
      off=vec3f(side*.936,.008,select(0.,-hinge,front)-span*.5);
      tint=oak*.74;
      fixed=!front;
    }else if(part<98u){
      let k=f32((part-82u)/2u);
      size=vec3f(.198,.019,.132);
      off=vec3f(side*2.091,.018,-ramp+.22+.36*k);
      tint=select(iron,stripe,part%4u>=2u);
    }else if(part<100u){
      size=vec3f(.194,.134,.129);
      off=vec3f(side*2.246,.029,-hinge);
      tint=stripe;
      fixed=true;
    }else if(part<102u){
      size=vec3f(.093,.382,.143);
      off=vec3f(side*2.355,-.162,-ramp+.133);
      tint=iron;
    }else if(part<106u){
      let far=part>=104u;
      size=vec3f(.37,.105,.099);
      off=vec3f(side*2.068,-.007,select(-.11,-ramp+.101,far));
      tint=stripe;
      fixed=!far;
    }else if(part<110u){
      let foot=part>=108u;
      size=select(vec3f(.076,.097,.076),vec3f(.101,.032,.101),foot);
      off=vec3f(side*(width-.066),select(.845,.76,foot),-hinge);
      tint=select(mix(vec3f(.843,.234,.067),vec3f(.406,.783,.539),open),frame,foot);
      fixed=true;
    }else{
      size=vec3f(.184,.088,.038);
      off=vec3f(side*2.171,.116,-hinge);
      tint=iron;
      fixed=true;
    }
    local=off+v*size;
    // Rigid supports stay vertical. Line up the timber with the exact load
    // surface under the boots, including changes in the waterline.
    let grade=select(slope,-.004,part>=36u&&part<48u);
    local.y+=m.b.x-off.z*slope-v.z*size.z*grade;
    normal=normalize(normal+vec3f(0,0,grade*normal.y));
    if(!fixed && off.z < -hinge){
      let lift=(1.-open)*.94;
      let rotate=mat2x2f(cos(lift),sin(lift),-sin(lift),cos(lift));
      let pivot=vec2f(m.b.x+hinge*slope,-hinge);
      local=vec3f(local.x,pivot+rotate*(local.yz-pivot));
      normal=vec3f(normal.x,rotate*normal.yz);
    }
  }
  let c=cos(heading);let sn=sin(heading);let rotation=mat2x2f(c,sn,-sn,c);
  let xz=base+rotation*local.xz;
  let n=rotation*normal.xz;
  var out:ModelOut;
  out.world=vec3f(xz.x+copy,local.y,xz.y);
  out.position=uniforms.viewProjection*vec4f(out.world,1.);
  out.color=tint;
  out.normal=vec3f(n.x,normal.y,n.y);
  out.alpha=m.b.y*(1.-mapFog(xz));return out;
}
`;
