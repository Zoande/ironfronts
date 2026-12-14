import { actorSupportWgsl, SUPPORT } from './actor-support';
import { aircraftMotionWgsl } from './aircraft-motion';
import { commonWgsl } from './common';
import { LAND_FIRE_PERIODS } from './land-animation-constants';

/** Skinned, textured land model. Animation palettes are baked from the GLB at load time. */
export const landModelShader = commonWgsl + actorSupportWgsl + aircraftMotionWgsl + /* wgsl */ `
struct ArmyModelParams { count: u32, mode: u32, pad0: u32, pad1: u32 };
@group(1) @binding(0) var<storage, read> armyModels: array<Actor>;
@group(1) @binding(1) var<uniform> armyModelParams: ArmyModelParams;

struct Mount {pivot:vec4f, joints:vec4f};
struct LandAnimationParams {
  clips: array<vec4u, 8>,
  jointCount: u32,
  campaign: u32,
  firstLink: u32,
  pastLinks: u32,
  sizing: vec4f,
  turret: vec4f,
  mounts:array<Mount,3>,
};
@group(2) @binding(0) var<storage, read> animationFrames: array<mat4x4f>;
@group(2) @binding(1) var<uniform> animationParams: LandAnimationParams;
@group(2) @binding(2) var landMaterials: texture_2d_array<f32>;
@group(2) @binding(3) var landSampler: sampler;

fn landSkin(state: u32, phase: f32, joints: vec4u, weights: vec4f) -> mat4x4f {
  let clip = animationParams.clips[state];
  let continuous = select(fract(phase)*f32(clip.y),clamp(phase,0.0,.9999)*f32(clip.y+clip.w-1u),state==6u||state==5u);
  let frame = u32(floor(continuous));
  let next = (frame + 1u) % (clip.y+clip.w);
  let a = (clip.x + frame) * animationParams.jointCount;
  let b = (clip.x + next) * animationParams.jointCount;
  if(weights.x>.9995){return animationFrames[a+joints.x]*(1.0-fract(continuous))+animationFrames[b+joints.x]*fract(continuous);}
  let first = animationFrames[a+joints.x]*weights.x + animationFrames[a+joints.y]*weights.y
    + animationFrames[a+joints.z]*weights.z + animationFrames[a+joints.w]*weights.w;
  let second = animationFrames[b+joints.x]*weights.x + animationFrames[b+joints.y]*weights.y
    + animationFrames[b+joints.z]*weights.z + animationFrames[b+joints.w]*weights.w;
  return first * (1.0-fract(continuous)) + second * fract(continuous);
}

fn unpackLandRgb(packed: f32) -> vec3f {
  let value = u32(packed + 0.5);
  return vec3f(f32((value >> 16u) & 255u), f32((value >> 8u) & 255u), f32(value & 255u)) / 255.0;
}

struct LandOut {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
  @location(2) ownerColor: vec3f,
  @location(3) alpha: f32,
  @location(4) @interpolate(flat) selected: f32,
  @location(5) worldPosition: vec3f,
  @location(6) @interpolate(flat) colorLayer: i32,
  @location(7) occlusion: f32,
  @location(8) aboveHatch: f32,
};

@vertex
fn landModelVertex(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) joints: vec4u,
  @location(4) weights: vec4f,
  @location(5) sky: vec4f,
  @builtin(instance_index) instanceIndex: u32,
) -> LandOut {
  let copyIndex = instanceIndex / armyModelParams.count;
  let model = armyModels[instanceIndex % armyModelParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let flags = u32(model.b.z + 0.5);
  let moving = (flags & 2u) != 0u;
  let retreating = (flags & 4u) != 0u;
  let kind = u32(model.a.w + .5);
  let ship = kind == 5u || (kind >= 9u && kind <= 12u);
  let aircraft = (kind >= 14u && kind <= 16u) || kind==19u;
  var flight=vec4f(0);
  let sortie=model.anchor.x==${SUPPORT.flight}.;
  if(aircraft && !sortie){flight=aircraftMotion(flags,model.c.y,model.c.z);}
  let humanoid = kind == 0u || kind == 7u;
  let falling=aircraft && (flags&144u)==144u;
  let descent=clamp((uniforms.sunTime.w-model.c.y)/2.0,0.0,1.0);
  if(falling){flight=vec4f(0,0,1.0-descent*descent,0);}
  let engaged = (flags & 8u) != 0u;
  let legTravel = select(0.0, clamp((uniforms.sunTime.w-model.d.w)/max(model.d.z,.0001),0.0,1.0),model.d.z>0.0);
  let attached=model.anchor.x==${SUPPORT.cargo}.;
  let river=model.anchor.x==${SUPPORT.river}. || (attached && model.anchor.w>.5);
  let crossing=model.anchor.x==${SUPPORT.ramp}.;
  let pose=mix(model.first,model.last,legTravel);
  if(sortie){flight.z=select(pose.y,pose.y*(1.-descent*descent),falling);}
  let travelled = model.c.x + distance(model.d.xy,model.a.xy)*legTravel;
  let phase = model.c.y;
  var state = 0u;
  var clock = uniforms.scene.x / 2.0 + phase;
  if (moving) {
    state = select(1u,2u,retreating);
    clock = travelled / max(.01,animationParams.sizing.y*animationParams.sizing.x) + phase;
  } else if (engaged) {
    state = 3u;
    let periods = array<f32,${LAND_FIRE_PERIODS.length}>(${LAND_FIRE_PERIODS.map((value) => value.toFixed(1)).join(',')});
    clock = uniforms.sunTime.w / periods[min(${LAND_FIRE_PERIODS.length-1}u,kind)] + phase;
  }
  if (state==3u && humanoid && u32(floor(clock))%4u==3u) { state=4u; }
  if ((flags & 32u)!=0u){state=5u;clock=clamp((uniforms.sunTime.w-model.c.z)/1.35,0.0,1.0);}
  if((flags&2048u)!=0u){state=3u;clock=clamp(uniforms.sunTime.w-model.c.z+.14,0.0,.95);}
  let dead=(flags&16u)!=0u;
  if(dead){state=6u;clock=(uniforms.sunTime.w-model.c.y)/2.0;}
  var mountPivot=animationParams.turret.xyz;
  var restYaw=0.;
  var mountVertex=f32(joints.x)==animationParams.sizing.z || f32(joints.x)==animationParams.sizing.w;
  if(ship && engaged && !dead && kind!=5u && kind!=11u){
    var delay=0.;
    for(var i=0u;i<3u;i++){
      let m=animationParams.mounts[i];
      if(f32(joints.x)==m.joints.x || f32(joints.x)==m.joints.y){
        mountVertex=true;mountPivot=m.pivot.xyz;restYaw=m.pivot.w;delay=m.joints.z*.20;
      }
    }
    if(mountVertex){
      let periods=array<f32,4>(10.,4.,6.,7.);
      clock=(uniforms.sunTime.w-delay)/periods[clamp(kind,9u,12u)-9u]+phase;state=3u;
    }
  }
  // Keep the tow coupled right through the ramp and the sea passage.
  let inTransit=(attached||crossing) && (kind==3u||kind==13u);
  if(inTransit){state=1u;clock=travelled/max(.01,animationParams.sizing.y*animationParams.sizing.x)+phase;}
  var skin=landSkin(state,clock,joints,weights);
  let previous=(flags>>8u)&7u;
  let wasTravelling=previous==1u||previous==2u;
  let tow=animationParams.campaign==1u && (kind==3u||kind==13u) && animationParams.turret.w>=0.0;
  let shift=tow && !dead && !inTransit && wasTravelling!=moving;
  let duration=select(.3,select(1.27,.55,engaged),shift);
  let progress=clamp((uniforms.sunTime.w-model.c.z)/duration,0.,1.);
  let blend=smoothstep(0.0,1.0,progress);
  if(aircraft){
    // Grounded props stop. In flight, sample each authored clip at its native rate.
    let cruise=animationParams.clips[0];
    let airClock=uniforms.sunTime.w*f32(cruise.z)/f32(cruise.y)+phase;
    skin=landSkin(0u,airClock,joints,weights);
    if(flight.z<1.0){
      let taxiClock=select(0.,airClock,moving || flight.z>.001);
      let parked=landSkin(4u,taxiClock,joints,weights);
      skin=parked*(1.0-flight.z)+skin*flight.z;
    }
    let delta=model.b.w-model.c.w;
    let turn=delta-round(delta/6.2831853)*6.2831853;
    let steering=select(mix(clamp(turn*1.6,-1.0,1.0),1.0,flight.w)*flight.z,pose.z,sortie);
    if(abs(steering)>.001){
      let bank=landSkin(select(1u,2u,steering>0.0),airClock,joints,weights);
      skin=skin*(1.0-abs(steering))+bank*abs(steering);
    }
    if(joints.x>=animationParams.firstLink && joints.x<animationParams.pastLinks) {
      // The bank is inherited from the airframe. Only these joints also
      // fold into their bays, leaving the early fixed-gear shapes intact.
      skin=skin*landSkin(5u,smoothstep(.15,.83,flight.z),joints,weights);
    }
  } else if(shift && progress<1.0){
    // Use the authored uncoupling path in both directions. A direct
    // interpolation would drive the cab straight through the crew.
    let park=landSkin(5u,select(progress,1.-progress,moving),joints,weights);
    let arrive=smoothstep(.83,1.,progress);
    skin=park*(1.-arrive)+skin*arrive;
  } else if(!dead && !inTransit && blend<1.0 && !(joints.x>=animationParams.firstLink && joints.x<animationParams.pastLinks)){
    // Do not crossfade a belt link with a different point on its path.
    var previousClock=uniforms.scene.x/2.0+phase;
    if(previous==1u||previous==2u){previousClock=travelled/max(.01,animationParams.sizing.x*animationParams.sizing.y)+phase;}
    skin=landSkin(previous,previousClock,joints,weights)*(1.0-blend)+skin*blend;
  }
  let skinnedPosition = skin * vec4f(position, 1.0);
  let skinnedNormal = normalize((skin * vec4f(normal, 0.0)).xyz);

  let motion = smoothstep(0.0, 1.0, (uniforms.sunTime.w - model.d.w) / 0.42);
  var heading = actorHeading(model);
  let independentTurret=engaged && (!moving || ship || (flags&2048u)!=0u) && !aircraft && !humanoid && kind != 5u && kind != 11u;
  if(independentTurret){heading=model.c.w;}
  if(aircraft){
    let tangent=uniforms.sunTime.w*.44+phase*6.2831853+3.14159265;
    let turn=tangent-heading;
    heading+=(turn-round(turn/6.2831853)*6.2831853)*flight.w;
  }
  let cosine = cos(heading);
  let sine = sin(heading);
  // Authored metre units; one consistent map scale for every family.
  let scale = animationParams.sizing.x * select(1.,mix(model.anchor.y,model.anchor.z,legTravel),sortie);
  // glTF character forward is +Z; map heading zero points north (-Z).
  var local = vec3f(skinnedPosition.x, skinnedPosition.y, -skinnedPosition.z) * scale;
  var localNormal = vec3f(skinnedNormal.x, skinnedNormal.y, -skinnedNormal.z);
  if(aircraft && !dead && (sortie || (flight.z>0.0 && flight.z<1.0))){
    // Ease into the climb and flare just before the wheels settle.
    let lift=sin(3.14159265*flight.z);
    let pitch=select(select((.13-.29*flight.z)*lift,.22*lift,(flags&128u)!=0u),pose.w,sortie);
    let c=cos(pitch);let s=sin(pitch);
    local=vec3f(local.x,local.y*c-local.z*s,local.y*s+local.z*c);
    localNormal=vec3f(localNormal.x,localNormal.y*c-localNormal.z*s,localNormal.y*s+localNormal.z*c);
  }
  if(falling){
    let angle=descent*.72;
    let roll=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle));
    let tilted=roll*local.xy;
    local=vec3f(tilted.x,tilted.y+local.z*.24*descent,local.z);
    localNormal=vec3f(roll*localNormal.xy,localNormal.z);
  }
  if(aircraft && f32(joints.x)==animationParams.turret.w){
    local*=1.0-smoothstep(.15,.83,flight.z);
  }
  if(independentTurret && mountVertex){
    let pivot=mountPivot*vec3f(1.0,1.0,-1.0)*scale;
    let turn=model.b.w-model.b.x;
    let aim=model.b.x+(turn-round(turn/6.2831853)*6.2831853)*motion;
    let raw=aim-model.c.w-restYaw;
    let delta=select(raw,clamp(atan2(sin(raw),cos(raw)),-2.62,2.62),ship);
    let c=cos(delta);let s=sin(delta);
    var offset=local-pivot;
    if((flags&2048u)!=0u && f32(joints.x)==animationParams.sizing.w){
      let angle=model.c.x;
      let elevate=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle));
      offset=vec3f(offset.x,elevate*offset.yz);
      localNormal=vec3f(localNormal.x,elevate*localNormal.yz);
    }
    local=pivot+vec3f(offset.x*c-offset.z*s,offset.y,offset.x*s+offset.z*c);
    localNormal=vec3f(localNormal.x*c-localNormal.z*s,localNormal.y,localNormal.x*s+localNormal.z*c);
  }
  let origin=mix(model.a.xy,model.d.xy,legTravel);
  if(crossing) {
    let pitch=mat2x2f(cos(pose.w),sin(pose.w),-sin(pose.w),cos(pose.w));
    local=vec3f(local.x,pitch*local.yz);
    localNormal=vec3f(localNormal.x,pitch*localNormal.yz);
  }
  if(ship || attached){
    if(attached) { local+=vec3f(model.anchor.y,model.anchor.z,0); }
    let attitude=deckSway(origin,river || (flags&64u)!=0u);
    let roll=attitude.x;let pitch=attitude.y;
    local=vec3f(local.x*cos(roll)-local.y*sin(roll),local.x*sin(roll)+local.y*cos(roll),local.z);
    localNormal=vec3f(localNormal.x*cos(roll)-localNormal.y*sin(roll),localNormal.x*sin(roll)+localNormal.y*cos(roll),localNormal.z);
    local=vec3f(local.x,local.y*cos(pitch)-local.z*sin(pitch),local.y*sin(pitch)+local.z*cos(pitch));
    localNormal=vec3f(localNormal.x,localNormal.y*cos(pitch)-localNormal.z*sin(pitch),localNormal.y*sin(pitch)+localNormal.z*cos(pitch));
  }
  let chassis=model.anchor.x==${SUPPORT.chassis}.;
  if(chassis){
    let roll=pose.x;
    let pitch=pose.y;
    let bank=mat2x2f(cos(roll),sin(roll),-sin(roll),cos(roll));
    let incline=mat2x2f(cos(pitch),-sin(pitch),sin(pitch),cos(pitch));
    local=vec3f(bank*local.xy,local.z);
    local=vec3f(local.x,incline*local.yz);
    localNormal=vec3f(bank*localNormal.xy,localNormal.z);
    localNormal=vec3f(localNormal.x,incline*localNormal.yz);
  }
  if(humanoid && !dead && model.b.x>0.0){
    let since=uniforms.sunTime.w-(model.b.x-1.0);
    let duck=smoothstep(0.0,.13,since)*(1.0-smoothstep(.22,.62,since));
    local.y*=1.0-.26*duck;
    local.z-=max(local.y,0.0)*.14*duck;
  }
  let rotated = vec3f(local.x * cosine - local.z * sine, local.y, local.x * sine + local.z * cosine);
  let rotatedNormal = normalize(vec3f(
    localNormal.x * cosine - localNormal.z * sine,
    localNormal.y,
    localNormal.x * sine + localNormal.z * cosine,
  ));
  let centerXZ = origin + select(vec2f(0),flight.xy,aircraft);
  var ground = roadSurfaceAt(centerXZ / uniforms.map.xy);
  if((aircraft||(flags&64u)!=0u) && (flags&2097152u)!=0u && !dead){
    let packed=u32(-1.-model.b.x+.25);
    ground=mix(f32(packed%4096u),f32(packed/4096u),legTravel)/16.;
  }
  if(aircraft){
    let clearance=array<f32,3>(1.55,1.98,2.35);
    let parked=select(select(clearance[min(2u,kind-14u)],1.76,kind==19u)*scale,0.,animationParams.campaign==1u);
    ground=max(ground,SEA_LEVEL)+mix(parked,17.0,flight.z);
  }
  if(sortie || model.anchor.x==${SUPPORT.apron}.){ground=pose.x;}
  if(sortie && falling){
    ground=mix(ground,max(SEA_LEVEL,roadSurfaceAt(centerXZ/uniforms.map.xy)),descent*descent);
  }
  if(chassis){ground+=pose.z;}
  if(crossing){ground=crossingGrade(model,pose);}
  if(river){ground=pose.x;}
  else if(ship||attached){ground=SEA_LEVEL+oceanWaveHeight(centerXZ,1.0-bankAt(centerXZ/uniforms.map.xy));}
  let clearance=select(select(.022,.028,aircraft),0.,ship);
  let aboveHatch=rotated.y+clearance-select(0.,pose.z*5.2,crossing);
  let worldPosition = vec3f(centerXZ.x + copyOffset + rotated.x, ground + aboveHatch, centerXZ.y + rotated.z);
  var output: LandOut;
  output.position = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  output.normal = rotatedNormal;
  output.uv = uv;
  output.ownerColor = unpackLandRgb(model.a.z);
  output.alpha = transferOpacity(model.b.y,uniforms.sunTime.w-model.d.w) * (1.0 - smoothstep(1500.0, 1900.0, uniforms.interaction.y))
    * (1.0 - mapFog(worldPosition.xz))
    * select(1.0,1.0-smoothstep(3.0,5.0,uniforms.sunTime.w-model.c.y),dead);
  output.selected = f32(flags & 1u);
  output.worldPosition = worldPosition;
  output.colorLayer=select(select(select(0,3,kind==0u),4,kind==7u),5,kind==19u);
  if (animationParams.campaign==1u) {output.colorLayer=6;}
  output.occlusion=sky.r;
  output.aboveHatch=select(1.,aboveHatch,crossing && pose.z>0.);
  return output;
}

@fragment
fn landModelFragment(input: LandOut) -> @location(0) vec4f {
  let texel = textureSample(landMaterials, landSampler, input.uv, 0);
  if (texel.a < 0.1 || input.alpha < 0.01 || input.aboveHatch < 0.) { discard; }
  // Only the deliberately authored insignia tile takes faction colour.
  let campaign = input.colorLayer==6;
  let tile=floor(input.uv*8.);
  let insignia=select(f32(input.colorLayer==0)*step(.75,input.uv.x)*(1.0-step(.25,input.uv.y)),
    f32(tile.y*8.+tile.x==28.),campaign);
  let simple=input.colorLayer!=0 && !campaign;
  let linearColor=pow(texel.rgb,vec3f(2.2));
  let badge=select(linearColor*input.ownerColor*1.4,pow(mix(input.ownerColor,vec3f(1.),.094),vec3f(2.2)),campaign);
  let albedo = mix(linearColor,badge,insignia)*input.occlusion;
  let material = textureSample(landMaterials,landSampler,input.uv,select(1,0,simple));
  let atlasDetail = textureSample(landMaterials,landSampler,input.uv,select(2,0,simple)).xyz*2.0-1.0;
  let detail=select(atlasDetail,vec3f(0,0,1),simple);
  // Derivative tangent frame avoids another per-vertex stream on every LOD.
  let px=dpdx(input.worldPosition); let py=dpdy(input.worldPosition);
  let tx=dpdx(input.uv); let ty=dpdy(input.uv);
  let n=normalize(input.normal);
  let tangent=normalize(px*ty.y-py*tx.y + vec3f(.000001));
  let bitangent=normalize(-px*ty.x+py*tx.x + vec3f(.000001));
  let normal=normalize(n*detail.z+tangent*detail.x+bitangent*detail.y);
  let light=normalize(uniforms.sunTime.xyz);
  let view=normalize(uniforms.camera.xyz-input.worldPosition);
  let halfVector=normalize(light+view);
  let roughness=select(clamp(material.g,.18,.98),.87,simple);
  let highlight=pow(max(0.0,dot(normal,halfVector)),mix(96.0,5.0,roughness));
  let specular=mix(vec3f(.04),albedo,select(material.b,0.,simple))*highlight*(1.0-roughness)*.6;
  var color=albedo*lightAt(normal, input.worldPosition)+specular*sunVisibility(input.worldPosition, n);
  color += wetSurfaceSheen(input.normal, input.worldPosition) * texel.rgb;
  if (input.selected > 0.5) {
    // At inspection distance keep the enamel, wood grain and national
    // colours legible. Open the rim into a brass wash at strategic zoom.
    let rim=pow(1.-clamp(abs(dot(n,view)),0.,1.),4.6);
    let far=smoothstep(78.,341.,uniforms.interaction.y);
    let edge=vec3f(1.,.693,.229)*(.101+.095*uniforms.lighting.x);
    color+=edge*rim*(.81+.19*n.y);
    color=mix(color,vec3f(1.,.815,.336),.189*far);
  }
  return vec4f(pow(max(color,vec3f(0.0)),vec3f(1.0/2.2)), texel.a * input.alpha);
}
`;
