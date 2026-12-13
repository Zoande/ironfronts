import { commonWgsl } from './common';

// The horizon sits at far depth. Early depth testing leaves the sky
// under the land, buildings, and aircraft. Overhead views skip this pass.
export const skyShader = commonWgsl + /* wgsl */ `
struct Sky {
  @builtin(position) clip: vec4f,
  @location(0) ray: vec3f,
};

@vertex fn skyVertex(@builtin(vertex_index) n: u32) -> Sky {
  let p = vec2f(f32((n<<1u)&2u),f32(n&2u))*2.-1.;
  let inv=uniforms.inverseViewProjection;
  let far=inv*vec4f(p,1.,1.);
  // Keep the homogeneous coordinate until after removing the world
  // translation. Otherwise the sky jumps when the world copy changes.
  return Sky(vec4f(p,1.,1.),far.xyz-uniforms.camera.xyz*far.w);
}

fn stars(ray:vec3f)->f32 {
  // Octahedral coordinates keep the star field attached to the sky even
  // when the camera rolls past an axis. A soft core stays subpixel.
  let p=ray.xz*811./dot(abs(ray),vec3f(1));
  let cell=floor(p);
  let seed=noiseHash(cell);
  let at=vec2f(noiseHash(cell+83.),noiseHash(cell+41.))*.48+.26;
  let d=distance(fract(p),at);
  let size=.12+.19*seed;
  return smoothstep(.96,.999,seed)*(1.-smoothstep(.012,size,d))*.84;
}

@fragment fn skyFragment(input:Sky)->@location(0) vec4f {
  let ray=normalize(input.ray);
  let alt=ray.y;
  let rain=uniforms.weather.x;
  let day=uniforms.lighting.x;
  let twilight=uniforms.lighting.y;
  let night=uniforms.lighting.z;
  let sun=uniforms.sunTime.xyz;
  let horizon=horizonLight(ray);
  let t=smoothstep(.0,.285,alt);
  let highDay=mix(vec3f(.164,.402,.674),vec3f(.298,.252,.382),twilight);
  let highNight=vec3f(.014,.028,.091);
  let upper=mix(mix(highNight,highDay,day),vec3f(.282,.329,.398)*(.35+.65*day),rain);
  let sky=mix(horizon,upper,pow(t,.415));
  let light=mix(vec3f(1.,.945,.768),vec3f(1.,.529,.219),twilight);
  let sunAngle=length(ray-sun);
  let glow=.108/(.086+sunAngle*1.72)+.45*exp(-sunAngle*19.);
  var disk=light*glow*day + vec3f(1.,.985,.858)*(1.-smoothstep(.015,.017,sunAngle));
  disk *= smoothstep(-.04,.006,sun.y);
  if(night>.004){
    let moon=normalize(vec3f(.842,.133,-.478));
    let r=length(ray-moon);
    let shadow=length(ray-normalize(moon+vec3f(.009,.013,.008)));
    let lit=1.-smoothstep(.013,.015,r);
    let crescent=lit*(.18+.82*smoothstep(.011,.0135,shadow));
    disk+=night*vec3f(.739,.863,1.)*(crescent+.24*exp(-r*22.)+
      stars(ray)*smoothstep(.018,.19,alt));
  }
  var skyColor=sky+disk*(1.-rain*.977);

  // The cumulus banks and high veil are separate cloud decks. They move
  // with the same wind and at the same scale as shadows on the ground.
  let drift=vec2f(2.84,1.06)*uniforms.sunTime.w;
  let flow=uniforms.camera.xz-drift;
  let cloud=flow+ray.xz*(150.-min(114.,uniforms.camera.y))/max(.062,alt+.069);
  let pixel=max(.38,uniforms.viewport.w*59./max(.007,(alt+.069)*(alt+.069)));
  let mass=detailMap(marineUv(cloud,vec2f(1.,0.),1840.),9,1840.,pixel);
  let edge=detailMap(marineUv(cloud-drift*.33,vec2f(1.,0.),650.),9,650.,pixel);
  let plume=detailMap(marineUv(cloud+22.*(edge.xy-.5),vec2f(1.,0.),184.),9,184.,pixel);
  let shred=detailMap(marineUv(cloud+(edge.rg-.5)*34.,vec2f(1.,0.),96.),9,96.,pixel);
  let density=mass.r*.54+edge.g*.238+plume.r*.139+shred.g*.083;
  let lift=detailMap(marineUv(cloud+sun.xz*33.,vec2f(1.,0.),284.),9,284.,pixel).g;
  let roll=clamp(.28+.62*lift+plume.g*.34-.39*density,.18,1.);
  let storm=density+rain*.239;
  let cover=smoothstep(.498,.642,storm);
  let scallop=smoothstep(.4,.68,storm)*(1.-smoothstep(.55,.78,storm));
  let backlight=exp(-sunAngle*2.88);
  let sunbeam=.42*twilight*backlight+.68*twilight*scallop;
  let edgeDay=mix(vec3f(.975,.983,1.),vec3f(1.,.486,.212),sunbeam);
  let silver=mix(vec3f(.143,.186,.286),edgeDay,min(1.,day+twilight*.71));
  let baseDay=mix(vec3f(.538,.642,.745),vec3f(.436,.289,.332),twilight);
  let base=mix(vec3f(.062,.085,.173),baseDay,day);
  var bank=mix(base,silver,clamp(.03+scallop*.623+(roll-.5)*.68+(edge.r-.5)*.293,0.,1.));
  bank+=light*backlight*(.249+.26*scallop)*day;
  bank=mix(bank,vec3f(.352,.397,.448)*(.43+.61*day)*(1.26-density*.52),rain*.866);
  let cirrus=detailMap(marineUv(flow,vec2f(1.,0.),1524./.28)*.28+ray.xz*(121./max(.057,alt+.043))*vec2f(.4,1.86),9,1524.,pixel);
  let veil=smoothstep(.49,.85,cirrus.g+(plume.r-.5)*.22);
  skyColor=mix(skyColor,silver,veil*.321*smoothstep(.01,.136,alt));
  skyColor=mix(skyColor,bank,cover*smoothstep(-.01,.087,alt)*.98);
  // Blend into clear colour under the horizon at the edges of bounded
  // scenarios. No change to polar shelves or the atlas background.
  let limited=mix(uniforms.sky.rgb,skyColor,smoothstep(-.156,-.072,alt));
  let farView=smoothstep(917.,1850.,uniforms.interaction.y);
  return vec4f(mix(limited,uniforms.sky.rgb,farView),1.);
}
`;
