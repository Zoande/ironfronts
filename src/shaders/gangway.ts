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
  if(m.a.z==5.){
    // Timber loading apron. Independently striped bays lie on the two
    // sides of the through lane, with fenders, mooring posts and lights.
    let side=select(-1.,1.,part%2u==1u);
    let far=part%4u>=2u;
    if(part<40u){
      size=vec3f(9.359,.15,.194);
      off=vec3f(0.,-.15,.20+f32(part)*.4);
      tint=oak*(.87+.246*fract(f32(part)*.61803));
    }else if(part<60u){
      let u=f32((part-40u)/2u)/9.;
      size=vec3f(.22,1.66,.214);
      off=vec3f(9.*side,-1.47,.29+u*15.42);
      tint=frame;
    }else if(part<64u){
      size=vec3f(.184,.233,7.99);
      off=vec3f(select(9.34,4.41,far)*side,-.355,8.);
      tint=iron;
    }else if(part<80u){
      let col=f32((part-64u)/2u);
      size=vec3f(.128,.25,.71);
      off=vec3f(side*9.39,-.059,1.+2.*col);
      tint=select(iron,stripe,far);
    }else if(part<96u){
      let col=f32((part-80u)/2u);
      size=vec3f(.061,.012,.482);
      off=vec3f(side*4.52,.012,1.+2.*col);
      tint=ivory;
    }else if(part<100u){
      size=vec3f(2.94,.014,.078);
      off=vec3f(side*5.96,.014,select(.59,15.41,far));
      tint=stripe;
    }else if(part<104u){
      size=vec3f(.095,.963,.096);
      off=vec3f(side*8.935,.953,select(.266,15.734,far));
      tint=frame;
    }else if(part<108u){
      size=vec3f(.171,.21,.172);
      off=vec3f(side*8.935,2.073,select(.266,15.734,far));
      tint=vec3f(.976,.76,.306);
    }else{
      size=vec3f(.256,.057,.257);
      off=vec3f(side*8.935,2.34,select(.266,15.734,far));
      tint=iron;
    }
    local=off+v*size+vec3f(0,m.b.x,0);
  }else if(m.a.z==4.){
    // Dockhand and handcart. The grade follows the same hinge and wave
    // sample as the boards. Distance drives the steps even when backing up.
    let phase=fract(m.c.w+clamp(time-m.c.z,0.,.46)*m.d.x);
    let wave=oceanWaveHeight(m.c.xy,1.-bankAt(m.c.xy/uniforms.map.xy))*(1.-m.d.z);
    let ramp=m.a.w;
    let slope=(m.b.z+wave-m.b.x)/ramp;
    let run=smoothstep(.062,.44,min(phase,1.-phase));
    let along=mix(1.79,ramp-.923,run);
    let trip=sin(phase*6.283185);
    let travel=smoothstep(.31,.77,abs(trip));
    let walk=sin(4.108*along)*travel;
    let shade=smoothstep(.13,.21,phase)*(1.-smoothstep(.82,.93,phase));
    let leave=smoothstep(.424,.487,phase);
    let receive=smoothstep(.515,.58,phase);
    let cargo=select(1.-leave+smoothstep(.933,.999,phase),receive*(1.-smoothstep(.914,.988,phase)),m.d.y>.5);
    let side=select(-1.,1.,part%2u==1u);
    let skin=vec3f(.683,.449,.312);
    let coat=vec3f(.133,.24,.335);
    let vest=vec3f(.791,.376,.098);
    let blue=vec3f(.106,.151,.208);
    let bob=.043*abs(walk);
    let lean=.062*trip*travel;
    if(part==0u){size=vec3f(.602,.079,.724);off.y=.397;tint=frame;}
    else if(part<5u){
      let front=select(-.47,.47,part>2u);
      size=vec3f(.086,.192,.184);
      off=vec3f(side*.52,.193,front);tint=iron;
      let a=along*5.31;
      let hub=mat2x2f(cos(a),sin(a),-sin(a),cos(a));
      v=vec3f(v.x,hub*v.yz);normal=vec3f(normal.x,hub*normal.yz);
      size.y=.151;size.z=.151;
    }else if(part<7u){size=vec3f(.039,.305,.048);off=vec3f(side*.355,.702,.642);tint=frame;}
    else if(part==7u){size=vec3f(.46,.036,.059);off=vec3f(0,1.004,.693);tint=oak;}
    else if(part<16u){
      let top=part>=12u;
      let y=select(.773,1.202,top);
      if(part==8u||part==12u){size=select(vec3f(.541,.29,.573),vec3f(.47,.137,.377),top);tint=select(oak,stripe,top);}
      else if(part==11u||part==15u){size=vec3f(.013,.05,.09);off.x=select(.541,.47,top);tint=ivory;}
      else {size=select(vec3f(.034,.3,.584),vec3f(.034,.149,.388),top);off.x=side*.311;tint=iron;}
      off.y=y;
      let slide=select(-.85,.85,m.d.y>.5);
      off.z=slide*(1.-cargo)*shade;
      off.y=.476+(off.y-.476)*cargo;
      size*=vec3f(smoothstep(0.,.25,cargo),cargo,smoothstep(0.,.25,cargo));
    }else{
      // Moving knees and boots, hand positions locked to the push bar.
      let stride=walk*side;
      let baseY=1.002+bob;
      if(part<18u){size=vec3f(.094,.211,.116);off=vec3f(side*.127,.64+bob*.5,stride*.077);tint=blue;}
      else if(part<20u){size=vec3f(.081,.199,.084);off=vec3f(side*.127,.311+bob,stride*.246);tint=coat;}
      else if(part<22u){size=vec3f(.09,.07,.159);off=vec3f(side*.127,.078+max(0.,stride)*.082,stride*.32-.055);tint=iron;}
      else if(part==22u){size=vec3f(.211,.239,.147);off=vec3f(0,baseY,-lean);tint=coat;}
      else if(part==23u){size=vec3f(.223,.135,.158);off=vec3f(0,baseY+.083,-lean);tint=vest;}
      else if(part==24u){size=vec3f(.126,.143,.122);off=vec3f(0,baseY+.368,-.045-lean);tint=skin;}
      else if(part==25u){size=vec3f(.142,.071,.149);off=vec3f(0,baseY+.511,-.051-lean);tint=blue;}
      else if(part==26u){size=vec3f(.133,.016,.076);off=vec3f(0,baseY+.479,-.194-lean);tint=iron;}
      else if(part==27u){size=vec3f(.221,.022,.159);off=vec3f(0,baseY+.074,-lean);tint=ivory;}
      else if(part<30u){size=vec3f(.075,.079,.197);off=vec3f(side*.252,baseY+.053,-.173-lean*.5);tint=coat;}
      else{size=vec3f(.064,.061,.084);off=vec3f(side*.252,1.021,-.408);tint=skin;}
      off.z+=1.105;
    }
    local=off+v*size;
    local.z-=along;
    local.y+=m.b.x-local.z*slope+.006;
  }else if(parcel){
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
    let wave=oceanWaveHeight(m.c.xy,1.-bankAt(m.c.xy/uniforms.map.xy))*abs(m.d.z);
    let slope=(m.b.z+wave-m.b.x)/ramp;
    let hinge=max(0.,ramp-min(8.47,.69*ramp));
    let side=select(-1.,1.,part%2u==1u);
    let width=select(2.628,2.596,beach);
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
