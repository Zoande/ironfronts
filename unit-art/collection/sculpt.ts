import { mat4 } from 'gl-matrix';
import { pigment } from './paints';

export type V = [number, number, number];
export type Detail = 0 | 1 | 2;
export type Slice = [station: number, width: number, depth: number, cut?: number, offset?: number, side?: number];
export interface Bone { name: string; at: V; parent: number }
export interface Belt {
  links: number;
  advance: number;
  sample: (link: number) => {point:V; pitch:number};
}
export interface Carving {
  belt?: Belt;
  vertices: Float32Array; // xyz / smooth or face normal / enamel swatch
  indices: Uint16Array | Uint32Array;
  weights: Uint8Array; // one rigid bone per vertex
  bones: Bone[];
  palette: number[];
  size: V;
  stride: number;
  sockets: Record<string, V>;
}
export const TAU = Math.PI * 2;
export const sides = [-1, 1] as const;
export const sub = (a: V, b: V): V => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
export const plus = (a: V, b: V): V => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
export const mul = (a: V, k: number): V => [a[0]*k, a[1]*k, a[2]*k];
export const mix = (a: V, b: V, t: number) => plus(a, mul(sub(b, a), t));
const cross = (a: V, b: V): V => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
export const unit = (a: V): V => mul(a, 1 / Math.max(1e-10, Math.hypot(...a)));
function vec(m: mat4, a: V, w: number): V {
  const [x,y,z] = a;
  return [m[0]*x + m[4]*y + m[8]*z + m[12]*w, m[1]*x + m[5]*y + m[9]*z + m[13]*w,
    m[2]*x + m[6]*y + m[10]*z + m[14]*w];
}

/** Campaign miniature workshop. Model metres, Y up, nose along +Z. Bones
 * and attachment points are specified in the same space as the geometry.
 * Lower detail designs keep the same skeleton, silhouette and contacts. */
export class Sculpt {
  private vertices: number[] = [];
  private indices: number[] = [];
  private weights: number[] = [];
  private bones: Bone[] = [{ name: 'Root', at: [0,0,0], parent: -1 }];
  private sockets: Record<string,V> = {};
  private bone = 0;
  private matrix = mat4.create();
  readonly fine: boolean;
  readonly mid: boolean;
  readonly far: boolean;
  stride = 1;
  belt?: Belt;
  constructor(readonly lod: Detail) {
    this.fine = lod === 0;
    this.mid = lod !== 2;
    this.far = lod === 2;
  }
  n(fine: number, middle: number, far: number) {
    return this.fine ? fine : this.mid ? middle : far;
  }

  place(at: V, turn: V, draw: () => void, scale = 1) {
    const saved = this.matrix;
    const m = this.matrix = mat4.translate(mat4.create(), saved, at);
    if (turn[1]) mat4.rotateY(m,m,turn[1]);
    if (turn[0]) mat4.rotateX(m,m,turn[0]);
    if (turn[2]) mat4.rotateZ(m,m,turn[2]);
    if (scale !== 1) mat4.scale(m,m,[scale,scale,scale]);
    draw();
    this.matrix = saved;
  }

  socket(name: string, at: V) {
    this.sockets[name] = vec(this.matrix, at, 1);
  }

  joint(name: string, at: V, draw?: () => void) {
    const parent = this.bone;
    if (this.bones.some(b => b.name === name)) throw Error('Duplicate joint ' + name);
    this.bone = this.bones.length;
    this.bones.push({ name, at: vec(this.matrix, at, 1), parent });
    if (draw) draw();
    this.bone = parent;
  }

  private vertex(pos: V, normal: V, paint: number) {
    const id = this.weights.length;
    this.vertices.push(...vec(this.matrix, pos, 1), ...unit(vec(this.matrix, normal, 0)), paint);
    this.weights.push(this.bone);
    return id;
  }

  /** Combine a reusable detail mesh or sub-rig in the current transform.
   * Authored sub-rigs have bind translations in the parent's basis. */
  include(model:Carving,prefix:string) {
    const first=this.weights.length, firstJoint=this.bones.length;
    const saved=this.bone;
    if(firstJoint+model.bones.length>256) throw Error('Exceeded the rigid joint budget');
    for(const bone of model.bones) this.bones.push({
      name:prefix+bone.name, at:vec(this.matrix,bone.at,1), parent:bone.parent<0?saved:firstJoint+bone.parent,
    });
    const v=model.vertices;
    for(let i=0;i<model.weights.length;i++){
      const j=i*7;
      this.bone=firstJoint+model.weights[i];
      this.vertex([v[j],v[j+1],v[j+2]],[v[j+3],v[j+4],v[j+5]],v[j+6]);
    }
    for(const i of model.indices)this.indices.push(first+i);
    for(const [name,at] of Object.entries(model.sockets)) this.socket(prefix+name,at);
    this.bone=saved;
  }

  /** A convex leaf. Supply an exterior point direction to orient mirrored
   * parts such as wings and panels without duplicating their back faces. */
  face(points: V[], paint: number, out?: V) {
    const clean = points.filter((p, i) => Math.hypot(...sub(p,points[(i+1)%points.length])) > 1e-6);
    if (clean.length < 3) return;
    let n = cross(sub(clean[1],clean[0]), sub(clean[2],clean[0]));
    if (Math.hypot(...n) < 1e-10) return;
    if (out && n[0]*out[0]+n[1]*out[1]+n[2]*out[2] < 0) {
      clean.reverse();
      n = mul(n, -1);
    }
    const a = this.weights.length;
    for (const p of clean) this.vertex(p, n, paint);
    for (let i=2; i<clean.length; i++) this.indices.push(a,a+i-1,a+i);
  }

  /** Section order is counterclockwise as seen from the final station. */
  skin(rings: V[][], paint: number | number[], smooth = false, caps = true) {
    const last = rings.length - 1, n = rings[0].length;
    const color = (i: number) => typeof paint === 'number' ? paint : paint[Math.min(paint.length-1, i)];
    const base = this.weights.length;
    if (smooth && typeof paint === 'number') {
      for (let k=0; k<=last; k++) for (let i=0; i<n; i++) {
        const a = rings[k][(i+n-1)%n], b = rings[k][(i+1)%n];
        const c = rings[Math.max(0,k-1)][i], d = rings[Math.min(last,k+1)][i];
        this.vertex(rings[k][i],cross(sub(b,a),sub(d,c)),paint);
      }
    }
    for (let k=0; k<last; k++) for (let i=0; i<n; i++) {
      const j = (i+1)%n;
      if (smooth && typeof paint === 'number') {
        const a=base+k*n+i, b=base+k*n+j;
        this.indices.push(a,b,b+n, a,b+n,a+n);
      } else {
        this.face([rings[k][i],rings[k][j],rings[k+1][j],rings[k+1][i]],color(k));
      }
    }
    if (caps) {
      this.face(rings[0].slice().reverse(),color(0));
      this.face(rings[last],color(last-1));
    }
  }

  panels(rows: Slice[], paint: number | number[], along: 'x'|'y'|'z'='y') {
    const clipped = rows.some(r => !!r[3]);
    const rings = rows.map(([p,w,d,cut=0,o=0,x=0]) => {
      const a=w/2, b=d/2, t=Math.min(cut,a*0.98,b*0.98);
      const outline = clipped ? [[a,-b+t],[a,b-t],[a-t,b],[-a+t,b],[-a,b-t],[-a,-b+t],[-a+t,-b],[a-t,-b]]
        : [[a,-b],[a,b],[-a,b],[-a,-b]];
      return outline.map(([u,v]): V => along==='y' ? [x+u,p,o-v] : along==='z' ? [x+u,o+v,p] : [p,o+v,x-u]);
    });
    this.skin(rings,paint);
  }

  box(at: V, size: V, paint: number, radius = 0) {
    const [x,y,z] = at, [w,h,d] = size;
    const r = this.fine ? Math.min(w*.28,h*.28,d*.28,radius) : 0;
    const lo=y-h/2, hi=y+h/2;
    if (r>0) {
      this.panels([[lo,w-r*1.6,d-r*1.6,r*.35,z,x],[lo+r,w,d,r,z,x],
        [hi-r,w,d,r,z,x],[hi,w-r*1.6,d-r*1.6,r*.35,z,x]],paint);
    } else this.panels([[lo,w,d,0,z,x],[hi,w,d,0,z,x]],paint);
  }

  rod(a: V, b: V, r: number, paint: number, n=this.n(10,6,4), end=r, caps=true) {
    const axis = unit(sub(b,a));
    const u = unit(cross(axis,Math.abs(axis[1])>.95 ? [0,0,1] : [0,1,0]));
    const v = cross(axis,u);
    const ring = (c: V, radius: number) => Array.from({length:n}, (_,i) => {
      const t = TAU*i/n;
      return plus(c,plus(mul(u,Math.cos(t)*radius),mul(v,Math.sin(t)*radius)));
    });
    this.skin([ring(a,r),ring(b,end)],paint,n>5,caps);
  }

  beam(a: V, b: V, width: number, height: number, paint: number) {
    const axis = unit(sub(b,a));
    const u = mul(unit(cross(axis,Math.abs(axis[1])>.985 ? [0,0,1] : [0,1,0])),width*.5);
    const v = mul(unit(cross(axis,u)),height*.5);
    const ring = (c: V) => [plus(plus(c,u),v),plus(sub(c,u),v),sub(sub(c,u),v),sub(plus(c,u),v)];
    this.skin([ring(a),ring(b)],paint);
  }

  /** Elliptical sections. Each row is station, two radii, vertical (or
   * longitudinal) offset, lateral offset. */
  oval(rows: Slice[], paint: number, axis: 'x'|'y'|'z'='y', n=this.n(16,10,6), smooth=true) {
    const rings = rows.map(([p,w,h=w,o=0,x=0]) => Array.from({length:n}, (_,i): V => {
      const a = w*Math.cos(i*TAU/n), b = h*Math.sin(i*TAU/n);
      return axis==='y' ? [x+a,p,o-b] : axis==='z' ? [x+a,o+b,p] : [p,o+b,x-a];
    }));
    this.skin(rings,paint,smooth);
  }

  ball(at: V, radii: V, paint: number, n=this.n(12,8,5), bands=this.n(7,4,3)) {
    const [x,y,z]=at, [w,h,d]=radii;
    const rows = Array.from({length:bands+1}, (_,i): Slice => {
      const t=(i/bands-.5)*Math.PI*.966;
      return [y+h*Math.sin(t), w*Math.cos(t), d*Math.cos(t), z, x];
    });
    this.oval(rows,paint,'y',n);
  }

  finish(): Carving {
    const indices = this.weights.length >= 65536 ? Uint32Array.from(this.indices) : Uint16Array.from(this.indices);
    return { belt:this.belt, vertices: Float32Array.from(this.vertices), indices, weights: Uint8Array.from(this.weights),
      bones: this.bones, stride: this.stride, sockets: this.sockets, palette: pigment, size: [1,1,1] };
  }
}
