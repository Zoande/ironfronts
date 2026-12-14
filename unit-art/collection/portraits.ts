import { Sculpt, type V, type Slice, sides, plus, TAU } from './sculpt';
import { P } from './paints';

export type Cover = 'cap'|'field'|'beret'|'watch'|'brim'|'steel'|'deep'|'canvas'|'net'|'liner';

export interface Dress {
  cover:Cover;
  coat:number;
  trousers:number;
  trim:number;
  leather:number;
  brim:number;
  scarf?:number;
  beard?:number;
  rolled?:boolean;
  greatcoat?:boolean;
  leggings?:number;
  gloves?:boolean;
  bulky?:boolean;
}

/** All head details share the same local datum at the base of the neck.
 * The eyes and lips are recessed into planes of the face rather than
 * painted onto the equipment atlas, so features follow the head turn. */
export function portrait(m:Sculpt,d:Dress) {
  const close=m.fine, mid=m.mid;
  const n=m.n(18,10,7);
  m.oval([[-.063,.073,.068,-.016],[.045,.065,.067,0],[.088,.083,.086,.011]],P.cheek,'y',n);
  m.oval([[.032,.042,.044,.061],[.046,.072,.077,.037],[.073,.092,.098,.017],
    [.116,.107,.116,.009],[.158,.104,.119,-.002],[.187,.107,.116,-.006],
    [.219,.096,.103,-.012],[.243,.056,.076,-.013]],P.skin,'y',n);
  m.oval([[.061,.072,.047,-.045],[.1,.105,.083,-.033],
    [.178,.113,.103,-.026],[.203,.107,.11,-.016],[.228,.079,.089,-.005]],P.hair,'y',n);
  if(mid) {
    for(const s of sides) {
      m.ball([s*.105,.126,.003],[.021,.036,.021],P.cheek,8,4);
      m.ball([s*.107,.164,.042],[.008,.036,.019],P.hair,6,3);
      if(close) m.ball([s*.119,.13,.009],[.009,.022,.011],P.shade,7,5);
      const a:V=[s*.018,.16,.118], b:V=[s*.061,.165,.099];
      m.beam(a,b,.011,.014,P.brows);
      m.rod(b,[s*.077,.157,.088],.007,P.hair,5,.004);
      m.ball([s*.042,.144,.108],[.011,.009,.008],P.brows,m.n(9,6,4),m.n(5,3,2));
      if(close) {
        m.ball([s*.042-.002,.147,.116],[.0024,.0024,.0024],P.ivory,5,3);
        m.rod([s*.019,.144,.114],[s*.066,.149,.095],.0037,P.hair,5);
        m.rod([s*.017,.106,.129],[s*.027,.098,.121],.008,P.cheek,6);
      }
    }
    m.oval([[.095,.019,.011,.122],[.107,.021,.018,.126],[.127,.014,.017,.117],
      [.17,.011,.012,.109]],P.skin,'y',9);
    m.rod([-.027,.074,.114],[.026,.074,.114],.004,P.crease,6);
    if(d.beard!==undefined) for(const s of sides) {
      m.rod([0,.09,.128],[s*.032,.086,.116],.011,d.beard,7,.009);
      m.rod([s*.032,.086,.116],[s*.045,.072,.108],.009,d.beard,6,.005);
    }
    if(d.cover==='beret'||d.cover==='field') {
      m.rod([.074,.167,.072],[.051,.193,.097],.015,P.hair,6,.027);
      m.rod([.057,.18,.091],[.022,.19,.114],.013,P.hair,6,.019);
    }
  }
  switch(d.cover) {
    case 'field': case 'beret': case 'cap': case 'watch': clothCap(m,d);break;
    default: helmet(m,d);
  }
}

function clothCap(m:Sculpt,d:Dress) {
  const n=m.n(21,11,7);
  const c=d.brim;
  const lift=d.cover==='field'?.007:0;
  if(d.cover==='watch'){
    m.oval([[.162,.109,.137,-.017],[.199,.129,.15,-.019],[.265,.128,.145,-.026],
      [.32,.098,.109,-.031],[.347,.045,.054,-.032],[.352,.013,.018,-.033]],c,'y',n);
    m.oval([[.169,.124,.141,-.017],[.183,.139,.161,-.016],[.224,.134,.156,-.02],
      [.231,.12,.143,-.019]],d.trim,'y',n);
    if(m.fine) for(let j=0;j<20;j++) {
      const t=TAU*j/20;
      m.rod([.138*Math.sin(t),.181,.16*Math.cos(t)-.016],
        [.134*Math.sin(t),.219,.156*Math.cos(t)-.019],.003,d.brim,4);
    }
  } else {
    m.oval([[.18,.107,.12,-.009],[.189,.123,.14,-.011],[.238,.119,.136,-.01]],
      d.cover==='beret'?P.hair:c,'y',n);
    if(d.cover==='beret') m.oval([[.192,.134,.149,-.007,-.021],[.214,.172,.158,0,-.041],
      [.253,.166,.146,-.006,-.028],[.292,.093,.091,-.011,.011],[.298,.034,.041,-.015,.032]],c,'y',n);
    else {
      m.place([0,.205,.117],[.193,0,0],()=>{
        m.oval([[-.012,.103,.071],[.001,.115,.083],[.012,.094,.069]],d.cover==='field'?c:P.boot,'y',n);
      });
      if(d.cover==='field') m.oval([[.213,.122,.136,-.011],[.226,.128,.141,-.013],
        [.289,.108,.107,-.039],[.299,.076,.094,-.033]],c,'y',n,false);
      else m.oval([[.209,.123,.139,-.008],[.229,.15,.17,.004],[.271,.131,.163,.01],
        [.306,.072,.091,.012],[.311,.018,.022,.018]],c,'y',n);
    }
    if(m.mid && d.cover!=='beret') {
      m.oval([[.188,.124,.142,-.008],[.197,.126,.144,-.007],[.205,.122,.14,-.009]],
        P.belt,'y',n);
      for(const s of sides) m.ball([s*.116,.204,.043],[.008,.011,.011],P.brass,6,3);
    }
  }
  if(m.mid) {
    const z=d.cover==='cap'?.171:d.cover==='beret'?.149:d.cover==='field'?.109:.121;
    m.rod([0,.247+lift,z-.025],[0,.247+lift,z+.004],.022,P.owner,9);
    m.rod([0,.247+lift,z+.001],[0,.247+lift,z+.009],.011,P.gold,6);
  }
}

function helmet(m:Sculpt,d:Dress) {
  const n=m.n(24,12,7);
  const broad=d.cover==='brim',deep=d.cover==='deep',liner=d.cover==='liner';
  const hood=d.cover==='canvas'||d.cover==='net';
  const w=broad?.189:deep?.164:liner?.15:.157;
  const l=broad?.203:liner?.172:.189;
  const h=liner?.319:hood?.351:deep?.344:.336;
  // A cut-away brim just above the brow, descending around the ears.
  const stations:Slice[]=[
    [.158,w*.93,l*.913,-.013,.052],
    [.161,w,l,-.013,.052],
    [.174,w*.995,l*.994,-.013,.051],
    [.194,w*.821,l*.849,-.014,.026],
    [.233,w*.791,l*.806,-.016,.01],
    [h-.051,w*.673,l*.711,-.014,0],
    [h-.018,w*.454,l*.452,-.009,0],
    [h,w*.139,l*.193,-.009,0],
  ];
  if(broad) {
    stations[0][0]+=.021; stations[1][0]+=.021; stations[2][0]+=.021;
    for(const row of stations) row[4]!*=.512;
    stations[3][0]+=.024;
  }
  if(deep||liner) for(let j=0;j<4;j++) {
    stations[j][0]-=.018;
    stations[j][4]!+=.011;
  }
  const rings=stations.map(([y,x,z,o=0,f=0])=>Array.from({length:n},(_,i):V=>{
    const t=i*TAU/n;
    return [Math.sin(t)*x,y+f*Math.max(-.55,Math.cos(t)),Math.cos(t)*z+o];
  }));
  m.skin(rings.slice(0,3),[P.iron,hood?P.cloth:P.darkOlive],false,false);
  m.skin(rings.slice(2),d.brim,true,false);
  m.face(rings[0].slice().reverse(),P.undercoat);
  m.face(rings.at(-1)!,d.brim);
  if(!m.mid) return;
  if(hood||deep) m.oval([[.215,w*.797,l*.818,-.014],[.239,w*.826,l*.829,-.014],
    [.249,w*.796,l*.816,-.014]],d.trim,'y',n);
  for(const s of sides) {
    const chin:V=[s*.047,.034,.078], side:V=[s*.098,.115,.062];
    m.beam([s*.116,.194,.049],side,.015,.013,P.web);
    m.rod(side,chin,.007,P.belt,5);
    m.beam(chin,[0,.027,.077],.015,.011,P.belt);
    if(m.fine) m.rod([s*.084,.09,.07],[s*.094,.091,.073],.009,P.worn,5);
  }
  if(d.cover==='net' && m.fine) {
    const weave=(u:V,v:V)=>m.rod(plus(u,[0,.003,0]),plus(v,[0,.003,0]),.0041,P.darkOlive,4);
    for(let i=0;i<n;i+=2) for(let j=4;j<rings.length-1;j++){
      const index=(i+j)%n;
      weave(rings[j][index],rings[j+1][(index+1)%n]);
      weave(rings[j][index],rings[j+1][(index+n-1)%n]);
    }
  }
  if(liner)for(const s of sides) {
    m.rod([s*.106,.16,-.024],[s*.155,.16,-.024],.064,P.boot,10);
    m.rod([s*.154,.16,-.024],[s*.166,.16,-.024],.047,P.iron,9);
  }
  const z=l*.729;
  m.box([0,.245,z],[.056,.042,.018],P.owner,.009);
  if(m.fine) m.box([0,.244,z+.009],[.035,.009,.006],P.ivory);
}
