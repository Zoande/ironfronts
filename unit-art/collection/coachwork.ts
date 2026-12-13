import { Sculpt, type V, type Slice, sides, TAU, plus, mix } from './sculpt';
import { P } from './paints';

export function tyre(m: Sculpt, x: number, y: number, z: number, r: number, w: number, paint: number, spokes=false) {
  const s = x<0 ? -1 : 1, n = m.n(spokes ? 24 : 20,12,7);
  const a = w/2;
  const rows: Slice[] = (m.far ? [[-1,1],[1,1]] : [[-1,.73],[-.72,.965],[.72,.965],[1,.73]])
    .map(([u,k]) => [x+a*u,r*k,r*k,y,z]);
  m.oval(rows,P.tyre,'x',n);
  const at = (u: number, rho=0, angle=0): V => [x+s*u*a,y+r*rho*Math.cos(angle),z+r*rho*Math.sin(angle)];
  const disc = (u: number, v: number, rad: number, color: number, steps=n) =>
    m.rod(at(u),at(v),rad*r,color,steps);
  disc(.93,1.04,.612,m.far ? paint : P.worn);
  if (!m.mid) return;
  disc(1.03,1.084,.542,spokes ? P.soot : paint);
  if (spokes) {
    for(let i=0; i<(m.fine ? 14 : 8);i++) {
      const t=TAU*i/(m.fine ? 14 : 8);
      m.rod(at(1.31,.1,t),at(1.086,.56,t+.09),.022*r,P.steel,4);
    }
  } else {
    disc(1.074,1.108,.397,P.undercoat);
    disc(1.104,1.12,.333,paint);
  }
  disc(1.074,1.28,.208,P.iron,m.n(10,6,5));
  disc(1.27,1.323,.142,P.steel,6);
  if (!m.fine) return;
  if (!spokes) for(let i=0;i<6;i++) {
    const t=i*TAU/6;
    m.rod(at(1.1,.274,t),at(1.18,.274,t),.036*r,P.nickel,5);
    m.rod(at(1.07,.464,t+.24),at(1.097,.464,t+.24),.055*r,P.iron,5);
  }
  for(let i=0;i<n;i++) {
    const t=TAU*(i+.5)/n;
    if (spokes) {
      m.beam(at(-.67,.955,t),at(.67,.955,t+.064),r*.095,r*.11,P.tread);
    } else for(const sign of sides) {
      m.beam(at(sign*.03,.956,t),at(sign*.845,.936,t+.136),r*.119,r*.142,P.tread);
    }
  }
}

export function runningGear(m: Sculpt, axles: number[], half: number, r: number, w: number,
  paint: number, spokes=false, prefix='') {
  m.stride = TAU*r;
  axles.forEach((z,i) => {
    const y = r;
    m.joint(prefix+'Axle.'+(i+1), [0,y,z], () => {
      for (const s of sides) tyre(m,s*half,y,z,r,w,paint,spokes);
      if (m.mid) m.rod([-half,y,z],[half,y,z],.086,P.iron,6);
    });
    if (m.mid) for (const s of sides) {
      const x=s*(half-w*.67);
      m.beam([x,y+.026,z-.38],[x,y+.14,z+.38],.096,.092,P.iron);
    }
  });
}

export function fender(m: Sculpt, x: number, y: number, z: number, r: number, w: number,
  paint: number, stripe=false) {
  const n=m.n(13,8,4);
  const at = (i: number, d: number, k: number): V => {
    const t = -.16+3.46*i/n;
    return [x+w*d, y+Math.sin(t)*k, z+Math.cos(t)*k];
  };
  for (let i=0;i<n;i++) {
    const q = i+1, k = r+.065;
    m.face([at(i,-.5,k),at(i,.5,k),at(q,.5,k),at(q,-.5,k)],paint);
    for(const s of sides) m.face([at(i,s*.5,k),at(i,s*.5,r),at(q,s*.5,r),at(q,s*.5,k)],paint,[s,0,0]);
    if (m.mid) m.face([at(i,-.5,r),at(q,-.5,r),at(q,.5,r),at(i,.5,r)],P.iron);
    if (stripe) m.face([at(i,-.16,k+.006),at(i,.16,k+.006),at(q,.16,k+.006),at(q,-.16,k+.006)],P.ivory);
    if (m.fine) m.rod(at(i,Math.sign(x)*.5,k),at(q,Math.sign(x)*.5,k),.012,P.worn,5);
  }
}

export function baggage(m: Sculpt, at: V, size: V, paint=P.ochre, strap=P.belt) {
  const [x,y,z]=at, [w,h,d]=size;
  m.box(at,size,paint,.051);
  if (!m.mid) return;
  const wide=w>d;
  for (const s of sides) {
    const k=wide ? x+w*s*.285 : x;
    const t=wide ? z : z+d*s*.285;
    m.box([k,y,t],wide ? [.044,h+.023,d+.022] : [w+.022,h+.023,.044],strap);
    if (m.fine) m.box([k,y+h*.51+.018,t],[.067,.023,.064],P.brass,.006);
  }
}

export function blanket(m: Sculpt, a: V, b: V, r: number, paint=P.canvas) {
  m.rod(a,b,r,paint,m.n(11,7,5));
  if (!m.mid) return;
  for (const t of [.18,.83]) m.rod(mix(a,b,t-.025),mix(a,b,t+.025),r*1.065,P.belt,8);
  if (m.fine) for(const [p,q] of [[a,b],[b,a]]) {
    m.rod(p,mix(p,q,-.017),r*.77,P.ochre,10);
    m.rod(p,mix(p,q,-.025),r*.48,P.linen,9);
    m.rod(p,mix(p,q,-.03),r*.3,P.earth,8);
  }
}

export function studs(m: Sculpt, a: V, b: V, n: number, size=.022, paint=P.worn) {
  if (!m.fine) return;
  for (let i=0;i<n;i++) m.ball(mix(a,b,i/Math.max(1,n-1)),[size,size,size],paint,5,2);
}

export function lamp(m: Sculpt, x: number, y: number, z: number, r: number, cage=false) {
  m.rod([x,y,z-r*1.16],[x,y,z],r*.72,P.iron,m.n(11,7,4),r);
  m.rod([x,y,z],[x,y,z+r*.28],r,P.brass,m.n(12,7,4));
  m.rod([x,y,z+r*.28],[x,y,z+r*.39],r*.83,P.headlamp,m.n(12,7,4),r*.74);
  if (!m.fine) return;
  m.ball([x,y,z+.38*r],[r*.64,r*.64,.21*r],P.ivory,8,4);
  if (cage) for (const u of [-.61,0,.61]) {
    const bottom: V = [x+u*r,y-r,z+.72*r];
    m.rod(bottom,plus(bottom,[0,2*r,0]),.009,P.iron,5);
  }
}

/** Enamel outline, recessed split glazing and a bright upper reflection. */
export function windscreen(m: Sculpt, bottom: V, top: V, width: number, paint: number, posts=1) {
  const at = (s: number, t: number, dz=0) => plus(mix(bottom,top,t),[width*s,0,dz]);
  m.face([at(-.5,0),at(.5,0),at(.5,1),at(-.5,1)],P.glass);
  if (!m.mid) return;
  m.face([at(-.49,.62,.006),at(.49,.8,.006),at(.49,1,.006),at(-.49,1,.006)],P.sky);
  for (const s of sides) m.beam(at(s*.5,0),at(s*.5,1),.044,.045,paint);
  for(const t of [0,1]) m.beam(at(-.52,t),at(.52,t),.053,.046,paint);
  for(let i=1;i<=posts;i++) {
    const u=i/(posts+1)-.5;
    m.rod(at(u,0,.012),at(u,1,.012),.016,paint,5);
  }
  if(m.fine) for(const s of sides) {
    m.rod(at(.405*s,.074,.032),at(.172*s,.34,.031),.008,P.steel,5);
    m.rod(at(.321*s,.197,.044),at(.108*s,.423,.043),.011,P.soot,4);
  }
}
