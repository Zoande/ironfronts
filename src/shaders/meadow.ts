import { commonWgsl } from './common';
import { MEADOW_LAYER, MEADOW_RADIUS, MEADOW_RANGE } from './foliage';
import { groundMaterials } from './ground-materials';

export const meadowShader = commonWgsl + groundMaterials + /* wgsl */ `
struct Stem {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
  @location(2) tint: vec3f,
  @location(3) petal: vec3f,
  @location(4) @interpolate(flat) pattern: u32,
};

@vertex fn growth(@location(0) anchor: vec4f, @builtin(vertex_index) vertex:u32) -> Stem {
  var result: Stem;
  result.position=vec4f(-4.,-4.,-4.,1.);
  let focus=uniforms.camera.xyz + uniforms.interaction.y * normalize(vec3f(
    uniforms.viewProjection[0].w,uniforms.viewProjection[1].w,uniforms.viewProjection[2].w));
  let origin=anchor.xyz;
  let clip=uniforms.viewProjection*vec4f(origin,1.);
  let fade=(1.-smoothstep(32.,${MEADOW_RADIUS.toFixed(1)},distance(focus.xz,origin.xz))) *
    (1.-smoothstep(74.,${MEADOW_RANGE}.0,uniforms.interaction.y));
  if(fade<.035 || clip.w<.4 || any(abs(clip.xy)>vec2f(clip.w+4.))) {return result;}
  let uv=origin.xz/uniforms.map.xy;
  let road=navigationAt(uv);
  if(road.g>.593 || road.b>.24 || road.a>.28){return result;}
  let surface=surfaceAt(uv);
  let seed=anchor.w;
  let r=fract(seed*179.13);
  let h=fract(seed*738.712);
  let grouping=coverAt(uv);
  let paved=pavingAmount(grouping);
  let arid=surface.g==1u || surface.g==7u;
  let cold=surface.g==6u || surface.g==8u;
  let stone=surface.r==2u;
  let bank=bankAt(uv);
  if(surface.a==0u || paved>.27 || (stone && r<.86) || bank>.897){return result;}
  let field=wrappedUv(uv)*uniforms.map.xy;
  let farm=farmlandUv(field)*268.;
  let division=detailMap(farm,5,268.,.22);
  let palette=detailMap(farm,8,268.,.20);
  let mottle=detailMap(field,9,38.,.22);
  let fertility=detailMap(field,9,382.,.22).g + (detailMap(field,9,87.,.22).r-.5)*.27;
  let cover=cultivation(grouping,fertility,origin.y,length(terrainNormal(uv).xz),bank,road.g);
  let plot=cover>.46;
  let boundary=plot && division.r>.33;
  let wheat=plot && division.b>.49 && division.b<.88 && !boundary;
  let orchard=plot && division.b>.88 && !boundary;
  let flowers=!plot && !arid && !cold && mottle.r>.575 && r>.39;
  let verge=smoothstep(.015,.18,road.g)*(1.-smoothstep(.39,.61,road.g));
  let scrub=clamp(.17+mottle.g*.65+verge*.58+grouping.z*.16,0.,1.);
  let density=select(scrub*select(1.,.51,arid||cold),1.,plot);
  if(r>density){return result;}

  var pattern=select(0u,1u,wheat);
  if(flowers){pattern=2u;}
  if(boundary || orchard || (arid && r<.21)){pattern=3u;}
  let size=select(.248+.28*mottle.g+.31*verge,.43,plot);
  let head=select(size,select(.585,.865,boundary),wheat || orchard || boundary);
  let height=head*(.77+.47*h)*fade;
  let width=select(.712+verge*.29,1.29,plot)*(.8+.41*fract(seed*132.))*sqrt(fade);
  let blade=vertex/6u;
  let row=select(.276,1.847,division.g>.5);
  let angle=select(seed*35.68+f32(blade)*2.1,row+(r-.5)*.51+f32(blade)*.064,plot && !boundary);
  let crosswise=vec2f(cos(angle),sin(angle));
  let corners=array<vec2f,6>(vec2f(0.,0.),vec2f(1.,0.),vec2f(0.,1.),vec2f(0.,1.),vec2f(1.,0.),vec2f(1.,1.));
  let st=corners[vertex%6u];
  let phase=dot(origin.xz,vec2f(-.51,-.186));
  let breeze=windAt(origin.xz)*(.098+.123*sin(uniforms.sunTime.w*2.7+phase))*
    select(1.,.37,pattern==3u);
  let across=vec2f(-crosswise.y,crosswise.x);
  let spread=select(-1.,1.,blade==1u);
  let drift=across*width*spread*(.172+.145*h);
  let offset=crosswise*(st.x-.5)*width+drift + height*st.y*(breeze + across*(r-.5)*.93);
  let root=vec3f(origin.x+offset.x,origin.y+mix(-.12,height,st.y),origin.z+offset.y);
  result.world=root;
  result.position=uniforms.viewProjection*vec4f(root,1.);
  result.uv=st;
  result.pattern=pattern;
  var tint=mix(vec3f(.234,.326,.124),vec3f(.692,.582,.236),mottle.x);
  if(cold || arid){tint=mix(vec3f(.36,.375,.235),vec3f(.793,.68,.432),mottle.y);}
  if(grouping.z<-.25){tint*=vec3f(.59,.79,.53);}
  if(plot){tint=palette*vec3f(.968,.91,.761);}
  if(boundary){tint=mix(vec3f(.143,.268,.111),vec3f(.345,.421,.141),mottle.y);}
  result.tint=tint*mix(.78,1.09,h)*mix(.64,1.19,st.y);
  let petal=select(vec3f(.966,.18,.061),vec3f(.992,.938,.75),mottle.g>.48);
  result.petal=select(vec3f(.995,.763,.319),petal,flowers);
  return result;
}

@fragment fn blade(input: Stem)->@location(0) vec4f {
  let slot=vec2f(f32(input.pattern&1u),f32(input.pattern>>1u));
  let uv=(slot+input.uv)*.5;
  let foot=length(dpdx(uv))*length(dpdy(uv));
  let lod=clamp(.5*log2(max(.01,262144.*foot))-.67,0.,4.);
  let mask=textureSampleLevel(materialTexture,materialSampler,uv,${MEADOW_LAYER},lod);
  let ends=1.-smoothstep(.231,.489,abs(input.uv.x-.5));
  let alpha=mask.a*ends;
  if(alpha<.106){discard;}
  let paint=mask.rgb/max(.001,mask.a);
  let tint=input.tint*mix(vec3f(.795,.93,1.),vec3f(1.19,1.09,.73),paint.g);
  let color=mix(tint,input.petal,paint.b)*(.41+paint.r*1.019);
  let n=vec3f(0.,1.,0.);
  let light=lightAt(n,input.world);
  let wet=1.-uniforms.weather.x*.17;
  let scene=atmosphere(color*light*wet,input.world);
  return vec4f(mix(applyCampaignFog(scene,input.world.xz),worldFogColor(),mapFog(input.world.xz)),min(.96,alpha*1.29));
}
`;
