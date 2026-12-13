import { frameWgsl } from './common';

/** No temporal accumulation. A changed visibility mask, interrupted flight
 * or camera cut must never inherit an image from the previous observation. */
export const resolveShader = frameWgsl + /* wgsl */ `
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var depths: texture_depth_2d;
@group(0) @binding(3) var linearTap: sampler;
@group(1) @binding(0) var illumination: texture_2d<f32>;

struct ScreenVertex {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
};

@vertex fn screenVertex(@builtin(vertex_index) id: u32) -> ScreenVertex {
  let uv = vec2f(f32((id << 1u) & 2u), f32(id & 2u));
  return ScreenVertex(vec4f(uv * vec2f(2,-2) + vec2f(-1,1), 0, 1), uv);
}

fn luma(c: vec3f) -> f32 { return dot(c, vec3f(.257,.65,.093)); }
fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(image,linearTap,uv,0).rgb; }
fn pixel(uv: vec2f) -> vec2i {
  return vec2i(clamp(uv*uniforms.viewport.xy,vec2f(0),uniforms.viewport.xy-1.));
}
fn rawDepth(uv: vec2f) -> f32 {
  return textureLoad(depths,pixel(uv),0);
}
fn depthAt(uv: vec2f) -> f32 {
  // With a perspective projection the inverse homogeneous W is the
  // camera-space depth. No second copy of the camera clip distances.
  let inv=uniforms.inverseViewProjection;
  return 1./max(.00001,inv[2].w*rawDepth(uv)+inv[3].w);
}

// Compare opposite slopes. A tilted roof or hillside by itself should
// contribute no obscurance. Fade out at real depth discontinuities.
fn horizon(origin:f32, uv:vec2f, radius:f32, reach:f32) -> f32 {
  let h=origin-depthAt(uv);
  return h*inverseSqrt(radius*radius+h*h)*(1.-smoothstep(.26*reach,reach,abs(h)));
}
fn ridge(uv:vec2f, origin:f32, dir:vec2f, span:f32, reach:f32) -> f32 {
  let radius=span*origin*uniforms.viewport.w*.81;
  let shift=dir*span/uniforms.viewport.xy;
  let a=horizon(origin,uv+shift,radius,reach);
  let b=horizon(origin,uv-shift,radius,reach);
  return max(0.,a+b-.088);
}
fn contact(uv:vec2f, distance:f32) -> f32 {
  let radius=clamp(1.46*uniforms.viewport.y/distance,5.,24.);
  let reach=clamp(distance*.067,1.35,7.);
  let edge=ridge(uv,distance,vec2f(1,0),radius*.228,reach)
          +ridge(uv,distance,vec2f(0,1),radius*.228,reach);
  let wider=ridge(uv,distance,vec2f(.707,.707),radius*.55,reach)
          +ridge(uv,distance,vec2f(-.707,.707),radius*.55,reach)
          +ridge(uv,distance,vec2f(.924,-.383),radius,reach)
          +ridge(uv,distance,vec2f(.383,.924),radius,reach);
  return min(.32,.058*edge+.043*wider);
}

// Trace a short reflected ray in camera depth. Only accept opaque samples
// from this exact frame. The offscreen sky is already in the water BRDF.
fn harbourReflection(uv:vec2f, depth:f32) -> vec4f {
  let ndc=vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),depth,1.);
  let world=uniforms.inverseViewProjection*ndc;
  let p=world.xyz/world.w;
  let incident=normalize(p-uniforms.camera.xyz);
  if (incident.y<-.93 || incident.y>-.027) { return vec4f(0); }
  let t=uniforms.sunTime.w;
  let swell=sin(dot(p.xz,vec2f(3.41,4.27))+t*1.41);
  let chop=sin(dot(p.xz,vec2f(-5.41,9.43))-t*1.82);
  let wind=(.011+.016*uniforms.weather.x);
  let n=normalize(vec3f(wind*(swell+chop),1.,wind*(swell-chop)));
  let dir=reflect(incident,n);
  let begin=ndc/world.w;
  let shift=uniforms.viewProjection*vec4f(dir,0.);
  let reach=select(12,17,uniforms.weather.y>2.5);
  var last=0.;
  for (var i=1;i<=reach;i++) {
    let fraction=f32(i)/f32(reach);
    let at=.18+fraction*4.4+fraction*fraction*27.;
    let q=begin+at*shift;
    let st=q.xy/q.w*vec2f(.5,-.5)+.5;
    if(any(st<vec2f(0))||any(st>vec2f(1))){break;}
    let diff=q.w-depthAt(st);
    if(diff>.012 && diff<.74+at*.24 && textureLoad(image,pixel(st),0).a > .74) {
      var front=last;
      var back=at;
      for(var j=0;j<3;j++){
        let mid=.5*(front+back);
        let r=begin+shift*mid;
        let here=r.xy/r.w*vec2f(.5,-.5)+.5;
        if(depthAt(here)<r.w){back=mid;}else{front=mid;}
      }
      let hit=begin+shift*back;
      let coord=hit.xy/hit.w*vec2f(.5,-.5)+.5;
      let dist=hit.w-depthAt(coord);
      let valid=1.-smoothstep(.38,1.47+.044*at,abs(dist));
      let boundary=min(coord,1.-coord);
      let mask=smoothstep(.0,.042,min(boundary.x,boundary.y))*(1.-smoothstep(8.,31.,back));
      let amount=(.36+.44*incident.y*.67)*mask*valid*(1.-uniforms.weather.x*.3);
      let shade=tap(coord)*vec3f(.78,.88,.92);
      return vec4f(shade*amount,amount);
    }
    last=at;
  }
  return vec4f(0.);
}

fn radiance(color:vec3f) -> vec3f {
  let warm=max(0.,color.r-color.b);
  let value=luma(color)+.37*warm;
  let gate=.45+.27*uniforms.lighting.x;
  return color*max(0.,value-gate);
}

@fragment fn localLight(input:ScreenVertex) -> @location(0) vec4f {
  let uv=input.uv;
  let depth=rawDepth(uv);
  let distance=depthAt(uv);
  let close=1.-smoothstep(320.,940.,distance);
  let base=textureLoad(image,pixel(uv),0);
  var occlusion=0.;
  var spec=vec4f(0.);
  if(close>.001 && depth<1.) {
    if(base.a<.45){
      if(distance<280.) {
        spec=harbourReflection(uv,depth)*(1.-smoothstep(143.,280.,distance));
      }
    } else {
      occlusion=contact(uv,distance)*close;
    }
  }
  let px=1./uniforms.viewport.xy;
  let a=vec2f(1.11,2.38)*px;
  let b=vec2f(-2.38,1.11)*px;
  var glow=radiance(tap(uv))*1.6;
  glow+=radiance(tap(uv+a))+radiance(tap(uv-a))+radiance(tap(uv+b))+radiance(tap(uv-b));
  glow+=.56*(radiance(tap(uv+2.8*a))+radiance(tap(uv-2.8*a))+radiance(tap(uv+2.8*b))+radiance(tap(uv-2.8*b)));
  glow*=.026+uniforms.lighting.z*.148+uniforms.lighting.y*.05;
  return vec4f(glow+spec.rgb,1.-occlusion-spec.a);
}

// Luma-guided edge resolve inspired by FXAA. Follow the edge tangent for
// long stair steps and mix a little neighborhood coverage into fine wires.
fn resolveEdge(uv:vec2f) -> vec3f {
  let px=1./uniforms.viewport.xy;
  let c=tap(uv);
  let u=tap(uv-px*vec2f(0,1));let d=tap(uv+px*vec2f(0,1));
  let l=tap(uv-px*vec2f(1,0));let r=tap(uv+px*vec2f(1,0));
  let vc=luma(c);
  let vu=luma(u);let vd=luma(d);
  let vl=luma(l);let vr=luma(r);
  let lower=min(vc,min(min(vu,vd),min(vl,vr)));
  let upper=max(vc,max(max(vu,vd),max(vl,vr)));
  let span=upper-lower;
  if(span<max(.038,upper*.097)) { return c; }
  let nw=luma(tap(uv-px));
  let ne=luma(tap(uv+vec2f(px.x,-px.y)));
  let sw=luma(tap(uv+vec2f(-px.x,px.y)));
  let se=luma(tap(uv+px));
  let across=vec2f(2.*(vr-vl)+ne+se-nw-sw,2.*(vd-vu)+sw+se-nw-ne);
  let along=vec2f(-across.y,across.x);
  let step=px*along/(max(abs(along.x),abs(along.y))+.00001);
  let a=.5*(tap(uv+step*.46)+tap(uv-step*.46));
  let b=.5*(tap(uv+step*1.52)+tap(uv-step*1.52));
  let wide=.68*a+.32*b;
  let edge=select(wide,a,luma(wide)>upper||luma(wide)<lower);
  let near=.25*(u+d+l+r);
  let coverage=smoothstep(.22,.96,abs(vc-luma(near))/span);
  let subpixel=mix(edge,near,.04+coverage*.39);
  let edgeStrength=mix(.66,.84,smoothstep(.15,.43,span));
  let blend=1.-smoothstep(2280.,3100.,uniforms.interaction.y);
  return mix(c,subpixel,edgeStrength*blend);
}

fn develop(rgb:vec3f, uv:vec2f) -> vec3f {
  let local=1.-smoothstep(780.,2780.,uniforms.interaction.y);
  let night=uniforms.lighting.z;
  let luminance=luma(rgb);
  let soft=rgb*rgb*(3.-2.*rgb);
  let pigment=mix(vec3f(luminance),rgb,.933);
  // A soft toe lifts the deepest shadows. Keep the warm side of sunset
  // intact while letting silhouettes pick up a little of the blue skylight.
  let shade=1.-smoothstep(.06,.68,luminance);
  let sky=vec3f(.006,.026,.037)*shade;
  let film=mix(pigment,soft,.14)+sky+vec3f(.018,.009,-.008)*(1.-shade);
  let p=uv*2.-1.;
  let exposure=(1.006+night*.046)*(1.-.058*smoothstep(.16,1.94,dot(p,p)));
  return mix(rgb,film*exposure,local);
}

@fragment fn edges(input:ScreenVertex) -> @location(0) vec4f {
  let base=resolveEdge(input.uv);
  return vec4f(develop(base,input.uv),1.);
}

@fragment fn compose(input:ScreenVertex) -> @location(0) vec4f {
  let base=resolveEdge(input.uv);
  let light=textureSampleLevel(illumination,linearTap,input.uv,0);
  let t=1.-smoothstep(760.,1350.,uniforms.interaction.y);
  let color=mix(base,base*light.a+light.rgb,t);
  let highlight=max(color-vec3f(.828),vec3f(0));
  let exposed=color-highlight+highlight/(1.+highlight*1.83*t);
  return vec4f(develop(exposed,input.uv),1.);
}
`;
