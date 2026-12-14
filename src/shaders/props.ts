import { foliageWgsl } from './foliage';
import { commonWgsl } from './common';
import { M, sceneryPalette } from './scenery-materials';

export const propShader = commonWgsl + sceneryPalette + foliageWgsl + /* wgsl */ `
struct InstanceRecord { a: vec4f, b: vec4f };
struct InstanceParams { count: u32, kind: u32, enabled: u32, padding: u32 };
@group(1) @binding(0) var<storage, read> instances: array<InstanceRecord>;
@group(1) @binding(1) var<uniform> instanceParams: InstanceParams;
@group(1) @binding(2) var<storage, read> visibleInstances: array<u32>;

struct PropVertexInput {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) materialPart: f32,
};

struct PropVertexOutput {
  @builtin(position) position: vec4f,
  @location(0) worldPosition: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) visibility: f32,
  @location(4) opacity: f32,
  @location(5) local: vec3f,
  @location(6) @interpolate(flat) material: u32,
  @location(7) @interpolate(flat) seed: f32,
  @location(8) localNormal: vec3f,
  @location(9) spray: vec3f,
};

fn spin(p: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(p.x * c - p.y * s, p.x * s + p.y * c);
}

fn spinY(p: vec3f, angle: f32) -> vec3f {
  return vec3f(spin(p.xz, angle), p.y).xzy;
}

fn isLeaf(id: u32) -> bool {
  return (id >= ${M.leaves}u && id <= ${M.moss}u) || id == ${M.undergrowth}u || id == ${M.frond}u;
}

fn townColor(id: u32, region: u32, seed: f32) -> vec3f {
  var color = paint[id];
  let roof = id == ${M.roof}u || id == ${M.tile}u;
  if (roof) {
    if (region == 2u || (region == 0u && seed < 0.21)) { color = paint[${M.slate}u]; }
    if (region == 4u && seed > 0.42) { color = paint[${M.zinc}u]; }
    if (region == 5u) { color = mix(paint[${M.slate}u], paint[${M.copper}u], seed * 0.42); }
    color *= vec3f(0.82, 0.72, 0.65) + seed * vec3f(0.42, 0.71, 0.76);
  }
  if (id == ${M.render}u || id == ${M.plaster}u) {
    let tint = array<vec3f, 6>(vec3f(0.93,0.84,0.79), vec3f(1.02,0.92,0.75),
      vec3f(0.68,0.47,0.35), vec3f(1.01,0.93,0.81), vec3f(0.96,1.08,1.19), vec3f(1.04,1.04,1.07));
    color *= mix(tint[region], vec3f(1.07,1.09,1.18), seed);
    if (region == 1u && seed < 0.24) { color = mix(color, paint[${M.clay}u], 0.76); }
    if (region == 4u && seed < 0.32) { color = mix(color, paint[${M.copper}u], 0.58); }
    if (region == 0u && seed < 0.18) { color = mix(color, paint[${M.brick}u], 0.72); }
  }
  if (id == ${M.shutter}u && seed > 0.71) { color = mix(color, paint[${M.eave}u], 0.86); }
  return color * (0.92 + seed * 0.15);
}

@vertex
fn propVertex(input: PropVertexInput, @builtin(instance_index) index: u32) -> PropVertexOutput {
  let count = instanceParams.count;
  let visible = visibleInstances[index];
  let copyOffset = f32(i32(visible / count) - 1) * uniforms.map.x;
  let record = instances[visible % count];
  let centre = record.a.xy;
  let kind = instanceParams.kind;
  let id = u32(input.materialPart + 0.5) & 63u;
  let rig = u32(input.materialPart + 0.5) >> 6u;
  var ground = record.b.w;
  if (kind != 1u && kind != 5u) { ground = max(0.7, heightAt(centre / uniforms.map.xy)); }
  var angle = record.b.y;
  var size = vec3f(record.a.zw, record.b.x);
  var local = input.position;
  var normal = input.normal;
  var seed = fract(record.b.z);
  var color = paint[id];
  var spray = vec3f(0.);
  if (kind == 0u) {
    angle = record.b.x;
    size = vec3f(record.a.z);
    size.y *= clamp(record.b.y, 0.75, 1.3);
    seed = clamp(record.b.w, 0.0, 1.0);
    if (isLeaf(id)) {
      let mixColor = mix(vec3f(0.72,0.84,0.92), vec3f(1.14,0.98,0.73), seed);
      let crown = smoothstep(.44,5.77,local.y);
      let golden = smoothstep(.74,.97,seed)*select(0.,.79,id==${M.lightLeaf}u||id==${M.leaves}u);
      color = mix(color, paint[${M.yellowLeaf}u], golden);
      color *= mixColor * mix(.67,1.11,crown);
    }
    if(rig>=8u){
      let code=rig-8u;
      let tile=vec2f(f32(code&1u),f32((code>>1u)&1u));
      let uv=vec2f(f32((code>>2u)&15u),f32((code>>6u)&15u))/15.;
      spray=vec3f((tile+.014+.972*uv)*.5,1.);
      color*=mix(.76,1.17,uv.y);
    }
  } else {
    color = townColor(id, min(u32(floor(record.b.z)), 5u), seed);
    if (rig == 1u) {
      let spinAngle = seed * 5.2 + uniforms.scene.x * (0.44 + uniforms.weather.x * 0.23);
      let blade = spin((local.xy - vec2f(0.0,1.0)) * size.xy, spinAngle);
      local = vec3f(blade / size.xy + vec2f(0.0,1.0), local.z);
      normal = vec3f(spin(normal.xy / size.xy, spinAngle) * size.xy, normal.z);
    }
    if (rig == 2u) {
      let wave = sin(11.0 * local.x - uniforms.scene.x * 4.7 + seed * 5.3);
      local.z += wave * (0.035 + uniforms.weather.x * 0.029) / size.z;
    }
    if (rig == 3u) {
      let pivot = vec2f(-0.415, -0.286);
      let v = (local.xz - pivot) * size.xz;
      let wind = windAt(centre);
      let angleWind = atan2(wind.y, wind.x) - angle;
      let wave = uniforms.scene.x * 4.9 - v.x * 1.4 + seed * 5.3;
      let flutter = vec2f(0.0, v.x * 0.069 * sin(wave));
      local = vec3f(spin(v + flutter, angleWind) / size.xz + pivot,
        local.y + v.x * (sin(wave * 0.83) * 0.04 + uniforms.weather.x * 0.084) / size.y).xzy;
      normal = spinY(normal / size, angleWind) * size;
    }
    if (rig == 4u) {
      local.x += 0.076 * sin(uniforms.scene.x * 0.32 + seed * 6.28);
    }
    if (rig >= 5u && rig <= 7u) {
      let beat = uniforms.scene.x * 0.52 + 3.71 * seed;
      let shift = sin(beat) * 1.25;
      let sign = select(-1.0, 1.0, rig == 5u);
      let k = select(0.0, sign * clamp(1.12 - local.y * 8.77, 0.0, 1.0), rig != 6u);
      local.x += (shift + sin(beat * 10.0) * 0.235 * k * abs(cos(beat))) / size.x;
      local.y += max(0.0, cos(beat * 10.0) * k * cos(beat)) * 0.114 / size.y;
    }
  }
  if (id == ${M.road}u) {
    // Restore design space even on a compacted runway.
    spray = vec3f(local.xz * vec2f(52.,select(22.,23.,size.z>size.x*.433)),0.);
  }
  local *= size;
  normal = normalize(normal / size);
  var offset = spinY(local, angle);
  if (kind == 0u && local.y > 0.0 && id != ${M.granite}u && id != ${M.block}u) {
    let sway = windAt(centre);
    let wave = dot(centre, vec2f(0.49,0.071)) - uniforms.scene.x * 1.64;
    let bend = min(1.0, local.y * 0.14);
    let ripple = select(0.0, (.015+.038*spray.z)*sin(wave*2.71+local.x*1.15+local.z*.82), isLeaf(id));
    offset += vec3f(sway * bend * ((0.039 + 0.061 * sin(wave)) * bend + ripple), 0.0).xzy;
  }
  if(id == ${M.verge}u && local.y < 0.) {
    let edge = heightAt((centre+offset.xz)/uniforms.map.xy);
    offset.y = min(-.12,edge-ground-.29);
    normal = normalize(vec3f(normal.x,normal.y/max(.63,-offset.y*1.83),normal.z));
  }
  let p = vec3f(centre + vec2f(copyOffset,0.0), ground).xzy + offset;
  let maxRange = min(sceneryRange(),select(3250.0, 3020.0, kind == 0u));
  var out: PropVertexOutput;
  out.position = uniforms.viewProjection * vec4f(p, 1.0);
  out.worldPosition = p;
  out.normal = spinY(normal, angle);
  out.color = color;
  out.visibility = 1.0 - smoothstep(maxRange * 0.76, maxRange, distance(uniforms.camera.xyz, p));
  out.opacity = 1.0;
  out.local = local;
  out.material = id;
  out.seed = seed;
  out.localNormal = normal;
  out.spray = spray;
  return out;
}

fn courses(st: vec2f, tile: bool) -> f32 {
  let row = floor(st.y);
  let line = fract(st * vec2f(1.0,1.0) + vec2f(0.5 * (row - floor(row / 2.0) * 2.0), 0.0));
  let seam = min(abs(line - 0.5), vec2f(0.5));
  let recess = smoothstep(0.401, 0.499, max(seam.x, seam.y));
  let variation = noiseHash(floor(st) + vec2f(4.66, 0.47));
  let shape = select(0.0, 0.094 * sin(line.x * 6.28) + 0.14 * line.y, tile);
  return 0.94 + variation * 0.12 + shape - recess * select(0.19, 0.34, tile);
}

@fragment
fn propFragment(input: PropVertexOutput) -> @location(0) vec4f {
  let spray=leafMask(input.spray);
  if (input.visibility < 0.02 || input.opacity < 0.03) { discard; }
  let id = input.material;
  let p = input.worldPosition;
  let n = normalize(input.normal);
  let view = normalize(uniforms.camera.xyz - p);
  let surface = abs(input.localNormal);
  let st = select(select(input.local.xy, input.local.zy, surface.x > surface.z), input.local.xz, surface.y > 0.63);
  let footprint = texelFootprint(p);
  let detail = 1.0 - smoothstep(0.043, 0.19, footprint);
  let leaf = isLeaf(id);
  var color = input.color;
  var emission = vec3f(0.0);
  var extra = vec3f(0.0);
  let litShade = lightAt(n, p);
  var shade = litShade;
  let day = uniforms.lighting.x;
  if (leaf) {
    let needle = id == ${M.needle}u || id == ${M.bluePine}u;
    let layer = select(2, 3, needle);
    if(input.spray.z>.5){
      let vein=mix(vec3f(.76,.88,1.03),vec3f(1.2,1.03,.69),spray.g);
      color *= clamp(.15+spray.r*1.52,.46,1.57)*vein;
      color = mix(color,vec3f(.2,.25,.23),.095);
      color = mix(color,paint[${M.bark}u]*.84,spray.b);
    } else {
      // Rotate the projection away from the crown poles.
      let foliage=detailMap(input.local.xz+input.local.y*vec2f(.47,.69),layer,1.31,footprint);
      color *= clamp(.27+foliage.g*1.49,.47,1.12);
      color*=mix(.81,1.19,smoothstep(.04,.31,footprint));
    }
    let translucent = max(0.0, dot(view, -uniforms.sunTime.xyz));
    let edge = pow(clamp(1.0 - dot(n, view), 0.0, 1.0), 2.42);
    shade = max(litShade, mix(vec3f(0.34, 0.40, 0.47), vec3f(0.0), day));
    let lightWrap=clamp(.65+n.y*.35,0.,1.);
    let bleed=day*input.spray.z*lightWrap*(1.-spray.b);
    shade+=vec3f(.093,.096,.073)*bleed;
    if(needle){shade+=vec3f(.053,.081,.099)*day;}
    extra = (.021 + .076*translucent) * edge * vec3f(1.0, .86, .36) * day;
    extra+=bleed*translucent*translucent*vec3f(.13,.092,.04);
    extra+=bleed*vec3f(.031,.024,.01)*smoothstep(.42,.93,spray.r);
  } else {
    let wet = uniforms.weather.x;
    let brick = id == ${M.brick}u || id == ${M.block}u;
    let tiled = id == ${M.tile}u || id == ${M.roof}u || id == ${M.slate}u;
    let window = id == ${M.window}u || id == ${M.deepGlass}u || id == ${M.glass}u;
    let timber = id == ${M.bark}u || id == ${M.wood}u || id == ${M.oak}u || id == ${M.fence}u;
    if (detail > 0.001 && !window) {
      let patina = detailMap(st + input.seed * 5.4, 9, 6.62, footprint);
      let slab = id == ${M.concrete}u;
      let strip = id == ${M.road}u;
      let earth = id == ${M.turf}u || id == ${M.verge}u;
      if (earth) {
        let grass = detailMap(st + input.local.y * vec2f(.32,.68),0,4.76,footprint);
        let coverNoise = detailMap(st+input.seed*36.,9,12.61,footprint).b;
        let cover = clamp(.52 + .85 * (grass.b-.44) + .62 * (coverNoise-.31), 0., 1.);
        let soil = vec3f(.64,.484,.284);
        color = mix(color, mix(soil, color * vec3f(.88,1.016,.86),cover) *
          (.86 + (grass.b-.38)*.75 + .23*patina.r),detail);
      } else if (slab || strip || id == ${M.granite}u) {
        // Low-contrast aggregate. The large patch map alone reads as
        // pits in a slab, particularly under a low afternoon sun.
        let sand = detailMap(st,1,1.19,footprint);
        let grain = (sand.b-.44)*.42 + (patina.b-.37)*.205;
        var weathering = 1.073 + grain;
        if(slab && n.y > .83) {
          let cell = st / vec2f(3.12,2.78) + .5;
          let gap = abs(fract(cell)-.5);
          let joint = smoothstep(.482-.16*footprint,.498,max(gap.x,gap.y));
          weathering *= .958+.093*noiseHash(floor(cell)+input.seed)-joint*.232;
        }
        if(strip && n.y > .83) {
          let uv = abs(input.spray.xy-vec2f(0.,6.3));
          // Weathered wheel paths fade by the time the aircraft turns.
          let rubber = detailMap(input.spray.xy*vec2f(.37,3.8),9,4.3,footprint).b;
          let contact = smoothstep(5.,17.,uv.x)*(1.-smoothstep(19.,23.,uv.x));
          let tracks = 1.-smoothstep(.017,.47,abs(uv.y-.89)+rubber*.21);
          let shoulder = smoothstep(2.94,3.71,uv.y);
          weathering *= 1.02 - (.05+.27*contact)*tracks*(.51 +rubber*.89) + .23*shoulder;
          weathering -= .07 * smoothstep(.484,.5,abs(fract(uv.x/4.28)-.5));
        }
        color *= mix(1., weathering, detail);
      } else {
        color *= 1.0 + detail * (patina.b - 0.51) * 0.45;
      }
      if (timber) {
        color *= mix(1.0, 0.69 + detailMap(st, 4, 2.1, footprint).r * 0.79, detail);
      }
      if (tiled || brick || id == ${M.paving}u || id == ${M.stone}u || id == ${M.chalk}u) {
        let scale = select(select(vec2f(1.23,2.52),vec2f(2.62,5.01),id == ${M.brick}u), vec2f(3.21,2.61), tiled);
        color *= mix(1.0, courses(st * scale, tiled), detail);
      }
      if (id == ${M.zinc}u || id == ${M.shutter}u) {
        color *= 1.0 - smoothstep(0.72,0.98,fract(st.x * 6.1)) * 0.21 * detail;
      }
    }
    if (window) {
      let cell = floor(input.local * vec3f(0.47,0.42,0.49));
      let occupied = smoothstep(0.28,0.39,noiseHash(cell.xy + cell.zy + input.seed));
      let glass = pow(1.0 - max(dot(n,view),0.0), 2.1);
      color = mix(color, vec3f(0.56,0.72,0.76), 0.09 + glass * 0.52);
      emission = vec3f(1.0,0.57,0.21) * (uniforms.lighting.z + uniforms.lighting.y * 0.41) * occupied;
    }
    if (id == ${M.lamp}u) { emission = vec3f(1.0, 0.65, 0.23) * (0.35 + uniforms.lighting.z); }
    if (id == ${M.iron}u || id == ${M.zinc}u || id == ${M.brass}u || id == ${M.ochre}u || id == ${M.copper}u || window) {
      let spec = pow(max(0.0, dot(n, normalize(view + uniforms.sunTime.xyz))), 31.0);
      extra += vec3f(0.43,0.36,0.26) * spec * day * (1.0 - wet);
    }
    extra += wetSurfaceSheen(n, p);
  }
  let groundContact = mix(0.71, 1.0, smoothstep(-0.15, 1.13, input.local.y));
  color *= groundContact * mix(vec3f(1.0),vec3f(0.68,0.76,0.82),uniforms.weather.x * 0.53);
  let fog = mapFog(p.xz);
  let scene = atmosphere(color * shade + extra + emission, p);
  let result = mix(applyCampaignFog(scene, p.xz), worldFogColor(), fog);
  return vec4f(result, input.visibility * input.opacity * (1.0 - fog));
}
`;
