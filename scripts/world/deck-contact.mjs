import { clamp, wrap } from './raster.mjs';

// The navigation texture is coarser than a lane. Simply taking the highest
// sample inside a brush moves the start of a ramp several metres upstream.
// Project each texel onto the nearest part of the grade, then fit those
// sparse texels to the four-tap interpolation used by actors in both views.
export function deckContact({ plans, field, width, height, m, n, ground }) {
  const support = new Map(), samples = [];
  const key = (x,z) => clamp(z,0,height-1)*width + wrap(x,width);
  const reach = 2.5 + .52 * Math.max(m,n);
  for (const path of plans.values()) {
    for (let k=1; k<path.length; k++) {
      const a=path[k-1], b=path[k];
      if (a.deck<=a.y && b.deck<=b.y) continue;
      const dx=b.x-a.x, dz=b.z-a.z;
      const len2=Math.max(.0001,dx*dx+dz*dz);
      const x0=Math.ceil((Math.min(a.x,b.x)-reach)/m-.5);
      const z0=Math.ceil((Math.min(a.z,b.z)-reach)/n-.5);
      const x1=Math.floor((Math.max(a.x,b.x)+reach)/m-.5);
      const z1=Math.floor((Math.max(a.z,b.z)+reach)/n-.5);
      for (let z=z0;z<=z1;z++) for (let x=x0;x<=x1;x++) {
        const u=(x+.5)*m, v=(z+.5)*n;
        const t=clamp(((u-a.x)*dx+(v-a.z)*dz)/len2,0,1);
        const d2=(a.x+t*dx-u)**2 + (a.z+t*dz-v)**2;
        if (d2>reach*reach) continue;
        const i=key(x,z);
        const other=support.get(i);
        if (other && other.d2 < d2) continue;
        const deck=a.deck+(b.deck-a.deck)*t;
        const lift=clamp(deck-Math.max(.73,ground(u,v)),0,10);
        support.set(i,{lift, d2, correction:0, weight:0});
      }
    }
  }

  for (const path of plans.values()) {
    for (const p of path) {
      const u=p.x/m-.5, v=p.z/n-.5;
      const x=Math.floor(u), z=Math.floor(v), a=u-x, b=v-z;
      const taps=[];
      let sum=0;
      for (const [dx,dz,w] of [[0,0,(1-a)*(1-b)], [1,0,a*(1-b)], [0,1,(1-a)*b], [1,1,a*b]]) {
        const cell=support.get(key(x+dx,z+dz));
        if (cell && w>0) {
          taps.push([cell,w]);
          cell.weight+=w;
        } else sum+=w*(field[2*key(x+dx,z+dz)]-128)/12.7;
      }
      if (!taps.length) continue;
      const target=clamp(p.deck-Math.max(.73,p.y),0,10);
      samples.push({target,sum,taps});
    }
  }

  // Relax symmetrically so reversing a road cannot move the contact patch.
  // Leave unsupported verges at their original projected height.
  for (let pass=0; pass<6; pass++) {
    for (const {target,sum,taps} of samples) {
      let measured=sum;
      for (const [cell,w] of taps) measured+=cell.lift*w;
      if (measured<=0 && target===0) continue;
      for (const [cell,w] of taps) cell.correction+=w*(target-measured);
    }
    for (const cell of support.values()) {
      cell.lift=clamp(cell.lift+cell.correction/Math.max(.15,cell.weight),0,10);
      cell.correction=0;
    }
  }
  for (const [i,{lift}] of support) field[2*i]=128+Math.round(lift*12.7);
}
