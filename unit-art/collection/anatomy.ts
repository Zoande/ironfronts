import { quat, vec3 } from 'gl-matrix';
import { type V, type Slice, Sculpt, sub, plus, mul, unit } from './sculpt';

export type Side = -1 | 1;
export const pelvis:V=[0,.958,0];
export const neck:V=[0,1.525,.038];
export const ankleHeight=.105;
export const hip=(s:Side):V=>[s*.106,pelvis[1],0];
export const foot=(s:Side):V=>[s*.164,ankleHeight,.116*s-.026];
export const shoulder=(s:Side):V=>[s*.216,1.415,.019];
export const sideName=(s:Side)=>s===1?'.R':'.L';
export const upperLeg=.441, lowerLeg=.44;
export const upperArm=.306, forearm=.298;

/** Intersection of the two limb spheres in a plane defined by a preferred
 * bend. Pick the forward knee and the elbow on the outside of the coat.
 * The bind and the clips use precisely the same segment lengths. */
export function hinge(a:V,b:V,start:number,end:number,pole:V):V {
  const d=unit(sub(b,a));
  const axis=unit(sub(pole,mul(d,vec3.dot(d,pole))));
  const q=Math.max(.001,Math.hypot(...sub(b,a)));
  const l=(q*q+start*start-end*end)/(2*q);
  return plus(plus(a,mul(d,l)),mul(axis,Math.sqrt(Math.max(0,start*start-l*l))));
}
export const knee=(a:V,b:V,s:Side)=>hinge(a,b,upperLeg,lowerLeg,[s*.088,0,1]);
export const elbow=(a:V,b:V,s:Side)=>hinge(a,b,upperArm,forearm,[s*.472,-.854,-.634]);

// Position of the prop in the pose used for portraits and skin binding.
export const hold:V=[.156,1.153,.214];
export const tilt:V=[-.472,-1.088,0];
export function orient(turn:V) {
  const rot=quat.create();
  quat.rotateY(rot,rot,turn[1]);
  quat.rotateX(rot,rot,turn[0]);
  quat.rotateZ(rot,rot,turn[2]);
  return rot;
}
export function rotate(v:V,r:quat):V {
  const out:V=[0,0,0];
  vec3.transformQuat(out,v,r);
  return out;
}
export const palm=(s:Side):V=>s>0?[.008,-.034,0]:[-.014,-.027,.357];
export const hand=(s:Side)=>plus(hold,rotate(palm(s),orient(tilt)));

/** Tailored cross sections along a bone. Distances are fractions of the
 * bone length. The first and last sections extend over the joints. */
export function tailor(m:Sculpt,a:V,b:V,rows:Slice[],paint:number,facets=m.n(13,8,5)) {
  const v=sub(b,a), n=Math.hypot(...v);
  const ang:V=[Math.acos(v[1]/n),Math.atan2(v[0],v[2]),0];
  m.place(a,ang,()=>{
    m.oval(rows.map(([t,x,z,v,w])=>[t*n,x,z,v,w]),paint,'y',facets);
  });
}
