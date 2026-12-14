import { Sculpt, type V, mix, plus, sides } from './sculpt';
import { P } from './paints';

export interface Hull {
  length: number;
  beam: number;
  deck: number;
  bow: number;
  stern: number;
  paint: number;
  rail: number;
  top: number;
  bluff?: number;
  opening?: number;
  rake?: number;
  forecastle?: number;
}

const ramp = (t: number,a: number,b: number) => Math.min(1,Math.max(0,(t-a)/(b-a)));
export function freeboard(h: Hull, u: number) {
  const step=(h.forecastle??0)*ramp(u,.327,.414);
  return h.deck + step + h.bow * ramp(u,.475,.936)**1.11 + h.stern * ramp(-u,.79,.987);
}
export function waist(h: Hull,u: number) {
  const stern = Math.sqrt(1-.866*ramp(-u,.61,1)**2);
  const nose = 1-.974*ramp(u,h.bluff ?? .37,1)**1.61;
  return h.beam*.5*stern*nose;
}
export function railPoint(h: Hull,s: number,t: number,offset=0): V {
  return [s*(waist(h,t)-.056),freeboard(h,t)+offset,t*h.length*.5];
}

export function rail(m: Sculpt, a: V, b: V, height=.393, paint=P.steel, posts=3) {
  if (m.far) return;
  for(let i=0;i<posts;i++) {
    const v=mix(a,b,i/posts);
    m.rod(v,plus(v,[0,height,0]),.019,paint,4);
  }
  m.rod(plus(a,[0,height,0]),plus(b,[0,height,0]),.022,paint,4);
  if(m.fine) m.rod(plus(a,[0,height*.46,0]),plus(b,[0,height*.46,0]),.012,paint,3);
}

export function porthole(m: Sculpt, x: number, y: number, z: number, radius: number, rim=P.worn) {
  const s = x<0 ? -1 : 1;
  if (m.fine) m.rod([x-s*.03,y,z],[x+s*.017,y,z],radius,rim,9);
  if (m.mid) m.rod([x+s*.013,y,z],[x+s*.029,y,z],radius*.727,P.soot,m.n(9,5,4));
}

/** Keel, red boot top, flare, rubbing strake, rail cap, timber planking.
 * Every deck section has a matching hull section, even when the bow rises. */
export function launch(m: Sculpt, h: Hull) {
  const gap = (h.opening ?? 0)*2/h.length;
  const stations = m.fine ? [-1,-.988,-.96,-.923,-.875,-.819,-.77,-.7,-.61,-.54,-.47,-.4,-.33,-.25,-.16,-.08,0,
    .08,.16,.25,.33,.4,.47,.54,.61,.68,.735,.79,.835,.89,.928,.969,1] :
    m.mid ? [-1,-.97,-.9,-.8,-.675,-.5,-.28,0,.25,.47,.6,.722,.834,.94,1] :
      [-1,-.91,-.76,-.38,0,.472,.705,.891,1];
  if(h.forecastle) {
    if(m.fine)stations.splice(stations.indexOf(.33),2,.327,.414);
    else {
      stations.push(.327,.414);
      stations.sort((a,b)=>a-b);
    }
  }
  if(gap) {
    for(const s of sides) {
      const match = stations.findIndex(t=>Math.abs(t-s*gap)<.025);
      if (match>=0) stations[match]=s*gap;
      else stations.push(s*gap);
    }
    stations.sort((a,b)=>a-b);
  }
  const station = (t: number, sign: number): V[] => {
    const x=waist(h,t)*sign;
    const z=h.length*.5*t, deck=freeboard(h,t);
    const dz=(h.rake??.55)*ramp(Math.abs(t),.67,1)*Math.sign(t);
    const water= [x*.912,.015,z-dz*.88] as V;
    const stripe= [x*.935,.183,z-dz*.795] as V;
    const parts: V[] = [[0,-1.15,z-dz*1.7],[x*.552,-.89,z-dz*1.4],water,stripe,
      [x*.988,deck-.285,z-dz*.039],[x,deck-.171,z],[x,deck-.047,z],[x,deck,z],[x*.934,deck,z],[0,deck,z]];
    return m.far ? [parts[0],parts[2],parts[3],parts[5],parts[7],parts[9]] : parts;
  };
  const colors = m.far ? [P.rust,P.scarlet,h.paint,h.rail,h.top] :
    [P.rust,P.rust,P.scarlet,h.paint,h.paint,P.iron,h.rail,h.rail,h.top];
  for (const sign of sides) {
    for(let i=0;i+1<stations.length;i++) {
      const t=stations[i], u=stations[i+1];
      const row=station(t,sign), next=station(u,sign);
      for(let j=0;j<colors.length;j++) {
        const quad=[row[j],row[j+1],next[j+1],next[j]];
        m.face(sign===1 ? quad : quad.reverse(),colors[j]);
      }
      if (!i) m.face(row,h.paint,[0,0,-1]);
      if (i===stations.length-2) m.face(next,h.paint,[0,0,1]);
      if(m.far) continue;
      const p=railPoint(h,sign,t),q=railPoint(h,sign,u);
      if (sign<0 || !gap || u<=-gap || t>=gap) {
        m.beam(p,q,.075,.059,h.rail);
        if(m.fine || (t>-.72 && t<.725))
          rail(m,p,q,.342,P.steel,Math.ceil((q[2]-p[2])/(m.fine?.85:2.1)));
      } else if (t===-gap || u===gap) {
        m.beam(p,q,.105,.041,P.gold);
      }
      if(m.fine) {
        if(Math.abs(t)<.88) {
          m.rod(row[5],next[5],.041,P.navy,5);
          const shade=t>0 ? P.navy : P.iron;
          m.beam(row[4],row[3],.017,.02,shade);
        }
        // Deck plank seams taper toward the stem.
        for(let l=1;l<7;l++) {
          const a=mix(row[8],row[9],l/7), b=mix(next[8],next[9],l/7);
          m.beam(a,b,.017,.017,P.varnish);
        }
      }
    }
    if(!m.mid) continue;
    for(const u of [-.78,-.63,.67,.769]) {
      const [x,y,z]=railPoint(h,sign,u);
      const k=x*.836;
      m.box([k,y+.043,z],[.34,.075,.447],P.iron);
      for(const d of sides) {
        m.rod([k,y+.065,z+d*.132],[k,y+.231,z+d*.132],.068,P.iron,6,.086);
        m.rod([k,y+.228,z+d*.132],[k,y+.257,z+d*.132],.098,P.worn,6);
      }
    }
    if(m.fine) {
      const n = Math.round(h.length*.71);
      for(let i=0;i<n;i++) {
        const u=(i/(n-1)-.5)*1.26;
        if(gap && sign>0 && Math.abs(u)<=gap) continue;
        const x=waist(h,u)*sign;
        porthole(m,x*.983,freeboard(h,u)-.421,u*h.length*.5,.087,P.steel);
      }
      // Paired hanging anchors and a windlass.
      const [x,y,z]=railPoint(h,sign,.787);
      const at: V=[x,y-.384,z];
      m.ball(at,[.101,.132,.136],P.worn,8,4);
      m.rod(at,[x,y-.743,z-.151],.049,P.iron,5);
      for(const a of sides) m.beam([x,y-.746,z-.151],[x,y-.604,z-.151+a*.21],.071,.051,P.iron);
      m.rod([sign*.38,y,z],[sign*.38,y+.21,z],.146,P.iron,8);
      m.beam([sign*.38,y+.174,z],[sign*.074,freeboard(h,.937)+.032,h.length*.467],.047,.042,P.iron);
    }
  }
  m.socket('Bow',[0,0,h.length*.5]);
  m.socket('Stern',[0,0,-h.length*.5]);
  m.socket('Wake.L',[-h.beam*.353,0,-h.length*.442]);
  m.socket('Wake.R',[h.beam*.353,0,-h.length*.442]);
  m.joint('Propeller',[0,-.52,-h.length*.465],()=>{
    if(!m.mid) return;
    const z=-h.length*.465;
    m.rod([0,-.52,z+.53],[0,-.52,z-.21],.115,P.brass,8);
    for(let i=0;i<3;i++) m.place([0,-.52,z],[0,.12,i*2.0944],() =>
      m.ball([0,.253,0],[.107,.249,.056],P.brass,6,3));
  });
  m.stride = 5.4;
}

export function funnel(m: Sculpt, y: number, z: number, height: number, radius: number,
  paint: number, lean=.04, suffix='') {
  const a = (t: number): V => [0,y+t*height,z-lean*t*height];
  const n = m.n(20,12,7);
  m.rod(a(0),a(1),radius,paint,n,radius*.92);
  m.rod(a(0),a(.136),radius*1.16,P.iron,n,radius*1.03);
  m.rod(a(.779),a(1.039),radius*.97,P.hull,n);
  m.rod(a(.719),a(.789),radius*.96,P.ivory,n);
  m.rod(a(1.031),a(1.046),radius*.784,P.soot,n);
  if(m.mid) {
    for(const t of [.217,.702,.971]) m.rod(a(t),a(t+.026),radius*1.022,P.iron,n);
    if(m.fine) for (const s of sides) {
      const rod = (t:number) => plus(a(t),[s*.126,0,radius]);
      m.rod(rod(.12),rod(.978),.017,P.steel,5);
      for(let i=0;i<8;i++) m.beam(rod(.21+i*.087),plus(rod(.21+i*.087),[-s*.126,0,0]),.022,.025,P.worn);
    }
  }
  m.socket('Funnel'+suffix,a(1.05));
}

export function cabin(m: Sculpt, y: number, z: number, width: number, height: number, depth: number,
  paint: number, roof: number, streamlined=false, bridge=false) {
  const corner = Math.min(width,depth)*(streamlined?.277:.094);
  const a=height*.53, b=height*.875, tilt=streamlined ? -.124 : 0;
  const w=width*.991;
  m.panels([[y,width,depth,corner,z],[y+a,width,depth,corner,z],
    [y+b,w,depth*.983,corner,z+tilt],[y+height,w,depth*.983,corner,z+tilt]],
    [paint,bridge?P.glass:paint,paint]);
  m.panels([[y+height-.023,width+.247,depth+.164,corner,z+tilt],
    [y+height+.106,width+.247,depth+.164,corner,z+tilt]],roof);
  if (!m.mid) return;
  const nf=Math.max(2,Math.round((width-2*corner)/.403));
  const nz=Math.max(2,Math.round((depth-2*corner)/.404));
  for (const sign of sides) {
    for(let i=0;i<=(bridge ? nf : nf-1);i++) {
      const x=(width-2*corner)*((i+(bridge?0:.5))/nf-.5);
      if(bridge) m.beam([x,y+a-.017,z+sign*depth/2],
        [x,y+b+.017,z+tilt+sign*depth*.492],.047,.048,paint);
      else m.box([x,y+height*.643,z+sign*depth/2],[.228,.199,.052],P.glass);
    }
    for(let i=0;i<=(bridge ? nz : nz-1);i++) {
      const v=z+(depth-2*corner)*((i+(bridge?0:.5))/nz-.5);
      if(bridge) m.beam([sign*width/2,y+a-.017,v],[sign*w/2,y+b+.017,v+tilt],.047,.048,paint);
      else porthole(m,sign*width/2,y+height*.614,v,.119);
    }
    if(!m.fine) continue;
    if(bridge) {
      rail(m,[sign*width*.487,y+height+.095,z+tilt-depth*.34],
        [sign*width*.487,y+height+.095,z+tilt+depth*.34],.249,P.worn,3);
      m.box([sign*width*.341,y+height+.131,z+tilt],[.384,.073,.416],paint,.033);
    } else {
      m.box([sign*width/2,y+height*.411,z-depth*.177],[.057,height*.793,.342],P.iron,.024);
      m.box([sign*(width/2+.033),y+height*.391,z-depth*.177],[.042,height*.742,.269],paint);
      m.box([sign*(width/2+.064),y+height*.471,z-depth*.177+.084],[.026,.041,.069],P.brass);
    }
  }
}

export function pennant(m: Sculpt, at: V, size: number, id='Pennant') {
  m.joint(id,at,()=>{
    if(m.far) return;
    const [x,y,z]=at;
    const pt=(d:number,t:number): V => [x+size*(Math.sin(d*9)*.097+d*.116),
      y+size*(Math.sin(d*5)*.064-.1*d-t*.571),z-d*size];
    for(let i=0;i<5;i++) {
      const a=i/5, b=(i+1)/5;
      for(let j=0;j<2;j++) {
        const c=j*.795,d=j===0?.795:1;
        const quad=[pt(a,c),pt(a,d),pt(b,d),pt(b,c)];
        m.face(quad,j===0?P.owner:P.ivory);
        m.face(quad.reverse(),j===0?P.owner:P.ivory);
      }
    }
  });
}

export function launchBoat(m: Sculpt, x: number, y: number, z: number, k=1) {
  m.place([x,y,z],[0,0,0],()=>{
    m.panels([[0,.332,1.52,.141],[.267,.672,2.139,.252]],P.ivory);
    m.panels([[.267,.698,2.163,.262],[.318,.701,2.189,.262]],P.rust);
    m.panels([[.318,.632,2.101,.251],[.395,.471,1.929,.202]],P.canvas);
    if(m.mid) for(const s of sides) {
      m.beam([-.34,.336,s*.59],[.34,.336,s*.59],.092,.147,P.belt);
      m.rod([0,.409,s*.59],[0,.733,s*.675],.017,P.iron,5);
      m.rod([0,.733,s*.675],[-Math.sign(x)*.512,.612,s*.675],.036,P.steel,5);
    }
  },k);
}
