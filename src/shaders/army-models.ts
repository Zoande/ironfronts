import { aircraftMotionWgsl } from './aircraft-motion';
import { commonWgsl } from './common';

/** Procedural close-range army models plus their screen-facing per-kind counters. */
export const armyModelShader = commonWgsl + aircraftMotionWgsl + /* wgsl */ `
struct ArmyModel { a: vec4f, b: vec4f, c: vec4f, d: vec4f };
struct ArmyModelParams { count: u32, mode: u32, pad0: u32, pad1: u32 };
@group(1) @binding(0) var<storage, read> armyModels: array<ArmyModel>;
@group(1) @binding(1) var<uniform> armyModelParams: ArmyModelParams;

fn unpackModelRgb(packed: f32) -> vec3f {
  let v = u32(packed + 0.5);
  return vec3f(f32((v >> 16u) & 255u), f32((v >> 8u) & 255u), f32(v & 255u)) / 255.0;
}

struct ModelOut {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) color: vec3f,
  @location(2) alpha: f32,
};

// Six staggered canvas sacks. Each section settles individually onto the ground.
fn fieldworkVertex(vertex:u32,model:ArmyModel,copyOffset:f32)->ModelOut {
  let bag=vertex/192u;
  let strip=(vertex%192u)/48u;
  let sector=(vertex%48u)/6u;
  let corner=array<vec2u,6>(vec2u(0,0),vec2u(0,1),vec2u(1,0),vec2u(0,1),vec2u(1,1),vec2u(1,0))[vertex%6u];
  let ring=strip+corner.y;
  let radii=array<f32,5>(.01,.92,1.0,.90,.01);
  let heights=array<f32,5>(0.0,.12,.43,.70,.80);
  let angle=f32(sector+corner.x)*.78539816;
  let r=radii[ring];
  let top=bag>=3u;
  let settle=clamp((uniforms.sunTime.w-model.b.x-.14*f32(bag))/.43,0.,1.);
  let c=cos(angle);let s=sin(angle);
  let bow=sin(f32(bag)*2.71)*.14;
  let off=vec2f((f32(bag%3u)-1.)*1.52+select(0.,.42,top),bow+select(0.,-.12,top));
  let local=off+r*vec2f(sign(c)*pow(abs(c),.52)*.85,sign(s)*pow(abs(s),.52)*.63);
  let h=heights[ring]+select(0.,.73,top)+sin(settle*3.14159)*.32;
  let heading=model.b.w;
  let rotation=mat2x2f(cos(heading),sin(heading),-sin(heading),cos(heading));
  let xz=model.a.xy+rotation*(local+vec2f(0,(1.-settle)*.9));
  let pos=vec3f(xz.x+copyOffset,heightAt(xz/uniforms.map.xy)+h+.04,xz.y);
  let normalXZ=rotation*vec2f(c*.55,s);
  var out:ModelOut;
  out.position=uniforms.viewProjection*vec4f(pos,1.);
  out.normal=normalize(vec3f(normalXZ.x,select(select(-.5,.1,strip>0u),1.9,strip>=2u),normalXZ.y));
  out.color=mix(vec3f(.43,.34,.21),vec3f(.62,.54,.35),fract(f32(bag)*.618+model.a.x*.13));
  out.alpha=model.b.y*smoothstep(0.,.28,settle)*(1.-mapFog(xz));
  return out;
}

// A single scenery instance. Six vertices per face, up to 32 timber parts.
fn transferProp(vertex:u32,m:ArmyModel,copy:f32)->ModelOut {
  let part=vertex/36u;let face=(vertex/6u)%6u;
  let uv=array<vec2f,6>(vec2f(-1,-1),vec2f(-1,1),vec2f(1,-1),vec2f(-1,1),vec2f(1,1),vec2f(1,-1))[vertex%6u];
  let signFace=select(-1.,1.,face%2u==1u);
  var v=vec3f(signFace,uv.x,uv.y);var normal=vec3f(signFace,0,0);
  if(face/2u==1u){v=vec3f(uv.x,signFace,uv.y);normal=vec3f(0,signFace,0);}
  if(face/2u==2u){v=vec3f(uv.x,uv.y,signFace);normal=vec3f(0,0,signFace);}
  var size=vec3f(0);var off=vec3f(0);var tint=vec3f(.38,.25,.135);
  let cargoBox=m.a.z==3.;
  let length=m.a.w;
  if(cargoBox){
    if(part==0u){size=vec3f(.57,.40,.44);}
    if(part==1u||part==2u){size=vec3f(.04,.415,.45);off.x=select(-.32,.32,part==2u);tint=vec3f(.17,.18,.15);}
    if(part==3u){size=vec3f(.55,.045,.045);off=vec3f(0,.29,-.445);tint=vec3f(.60,.43,.24);}
  } else {
    let beach=m.a.z==2.;let width=select(3.65,3.10,beach);
    if(part<18u){
      let t=(f32(part)+.5)/18.;off=vec3f(0,mix(m.b.x,2.6,t)-.14,-length*t);
      size=vec3f(width,.14,length/36.-.018);
      tint+=vec3f(fract(f32(part)*.618)*.085);
    } else if(part<26u){
      let t=f32((part-18u)/2u)/3.;
      let top=mix(m.b.x,2.6,t)+select(.45,.05,beach);
      size=vec3f(.16,max(.4,(top+1.)*.5),.18);
      off=vec3f(select(-width,width,part%2u==1u),top-size.y,-t*length);
      tint=vec3f(.24,.19,.13);
    } else if(part<28u && !beach){
      size=vec3f(.15,.16,length*.48);off=vec3f(select(-width,width,part==27u),0,-length*.5);
    } else if(part<31u && !beach){
      let n=f32(part-28u);
      size=vec3f(.65,.52,.57);off=vec3f(width+1.1,m.b.x+.52,-.65-n*1.35);
      tint=vec3f(.55,.38,.20);
    }
  }
  var local=off+v*size;
  if(!cargoBox && part>=26u && part<28u){local.y=mix(m.b.x,2.6,clamp(-local.z/max(.1,length),0.,1.))+.38+v.y*.13;}
  let c=cos(m.b.w);let sn=sin(m.b.w);let rotation=mat2x2f(c,sn,-sn,c);
  let base=m.a.xy+select(vec2f(0),m.c.xy*clamp((uniforms.sunTime.w-m.c.z)/.46,0.,1.),cargoBox);
  let xz=base+rotation*local.xz;
  var handHeight=heightAt(base/uniforms.map.xy);
  if(cargoBox && m.c.w>=0.){handHeight=mix(m.c.w,m.d.x,clamp((uniforms.sunTime.w-m.c.z)/.46,0.,1.));}
  let y=local.y+select(0.,handHeight+1.85,cargoBox);
  let n=rotation*normal.xz;
  var out:ModelOut;
  out.position=uniforms.viewProjection*vec4f(xz.x+copy,y,xz.y,1.);
  out.color=tint;out.normal=vec3f(n.x,normal.y,n.y);
  out.alpha=m.b.y*(1.-mapFog(xz));return out;
}

@vertex
fn armyModelVertex(@builtin(vertex_index) vertexIndex: u32, @builtin(instance_index) instanceIndex: u32) -> ModelOut {
  let copyIndex = instanceIndex / armyModelParams.count;
  let model = armyModels[instanceIndex % armyModelParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  if(model.a.z>0.){return transferProp(vertexIndex,model,copyOffset);}
  return fieldworkVertex(vertexIndex,model,copyOffset);
}

@fragment
fn armyModelFragment(input: ModelOut) -> @location(0) vec4f {
  if (input.alpha < 0.01) { discard; }
  let light = 0.34 + max(dot(normalize(input.normal), normalize(vec3f(-0.45, 0.82, -0.34))), 0.0) * 0.66;
  return vec4f(input.color * light, input.alpha);
}

struct CountOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) color: vec3f,
  @location(2) @interpolate(flat) count: f32,
  @location(3) alpha: f32,
};

@vertex
fn armyKindCountVertex(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> CountOut {
  let copyIndex = instanceIndex / armyModelParams.count;
  let model = armyModels[instanceIndex % armyModelParams.count];
  let copyOffset = f32(i32(copyIndex) - 1) * uniforms.map.x;
  let travel = select(0.0, clamp((uniforms.sunTime.w - model.d.w) / max(model.d.z, 0.0001), 0.0, 1.0), model.d.z > 0.0);
  let aircraft = (model.a.w>=14.0 && model.a.w<=16.0)||model.a.w==19.;
  var flight=vec4f(0);
  if(aircraft){flight=aircraftMotion(u32(model.b.z),model.c.y,model.c.z);}
  let worldXZ = mix(model.a.xy, model.d.xy, travel) + vec2f(copyOffset, 0.0) + select(vec2f(0),flight.xy,aircraft);
  let worldPosition = vec3f(worldXZ.x, heightAt(worldXZ / uniforms.map.xy) + 17.0, worldXZ.y);
  let clip = uniforms.viewProjection * vec4f(worldPosition, 1.0);
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[vertexIndex];
  var output: CountOut;
  output.uv = corner;
  output.color = unpackModelRgb(model.a.z);
  output.count = model.b.x;
  output.alpha = transferOpacity(model.b.y,uniforms.sunTime.w-model.d.w) * (1.0 - smoothstep(1500.0, 1900.0, uniforms.interaction.y)) * (1.0 - mapFog(worldPosition.xz));
  let pixelCenter = vec2f(23.0, 1.0);
  // viewport.z (backing-store scale) holds the count badge at a constant CSS
  // size so it doesn't grow when the graphics preset lowers the render scale.
  let pixelOffset = (pixelCenter + corner * vec2f(10.5, 8.0)) * 2.0 * uniforms.viewport.z / uniforms.viewport.xy;
  output.position = clip + vec4f(pixelOffset * clip.w, -0.0002 * clip.w, 0.0);
  return output;
}

fn countGlyphBit(glyph: i32, col: i32, row: i32) -> f32 {
  if (col < 0 || col > 2 || row < 0 || row > 4) { return 0.0; }
  var mask = 0u;
  switch glyph {
    case 0: { mask = 0x7B6Fu; } case 1: { mask = 0x2492u; }
    case 2: { mask = 0x73E7u; } case 3: { mask = 0x79E7u; }
    case 4: { mask = 0x49EDu; } case 5: { mask = 0x79CFu; }
    case 6: { mask = 0x7BCFu; } case 7: { mask = 0x24A7u; }
    case 8: { mask = 0x7BEFu; } default: { mask = 0x79EFu; }
  }
  return select(0.0, 1.0, (mask & (1u << u32(row * 3 + col))) != 0u);
}

fn countGlyph(glyph: i32, p: vec2f, offsetX: f32) -> f32 {
  let local = vec2f((p.x - offsetX) / 0.31, p.y / 0.55);
  if (abs(local.x) > 1.2 || abs(local.y) > 1.2) { return 0.0; }
  // 3x3 supersample so the digits get a soft edge instead of blocky aliasing.
  var acc = 0.0;
  for (var sy = -1; sy <= 1; sy += 1) {
    for (var sx = -1; sx <= 1; sx += 1) {
      let s = local + vec2f(f32(sx) * 0.10, f32(sy) * 0.06);
      acc += countGlyphBit(glyph, i32(floor((s.x * 0.5 + 0.5) * 3.0)), i32(floor((0.5 - s.y * 0.5) * 5.0)));
    }
  }
  return acc / 9.0;
}

@fragment
fn armyKindCountFragment(input: CountOut) -> @location(0) vec4f {
  if (input.count < 1.0 || input.alpha < 0.01 || abs(input.uv.x) > 0.94 || abs(input.uv.y) > 0.86) { discard; }
  let count = i32(clamp(input.count + 0.5, 1.0, 99.0));
  var glyph = 0.0;
  if (count < 10) {
    glyph = countGlyph(count, input.uv, 0.0);
  } else {
    glyph = countGlyph(count / 10, input.uv, -0.34) + countGlyph(count % 10, input.uv, 0.34);
  }
  let edge = max(abs(input.uv.x), abs(input.uv.y));
  let base = mix(vec3f(0.08, 0.09, 0.07), input.color * 0.42, smoothstep(0.3, 0.95, edge));
  return vec4f(mix(base, vec3f(0.98, 0.96, 0.86), clamp(glyph, 0.0, 1.0)), input.alpha * 0.96);
}
`;
