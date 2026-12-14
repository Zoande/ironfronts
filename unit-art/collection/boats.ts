import { Sculpt, type V, type Slice, sides, plus, mix, TAU } from './sculpt';
import { submarineSize } from './tonnage';
import { pennant, porthole, rail } from './shipwright';
import { P } from './paints';

type Silhouette=[peak:number,cap:number,rise:number,back:number,lean:number,walk:number,fin:number];
const shapes:Silhouette[]=[
  [1.223,.603,.798,.377,.03,.21,1.01],
  [1.367,.664,.901,.432,.06,.33,1.13],
  [1.576,.707,1.219,.654,.044,.384,1.206],
  [1.704,.789,1.266,.855,.038,.461,1.273],
  [1.812,.927,1.358,.931,.065,.445,1.312],
  [1.921,.918,1.372,.774,.168,.401,1.366],
  [2.224,.992,1.516,.743,.407,.338,1.47],
  [2.47,1.004,1.589,.643,.636,.146,1.62],
];

export function submarine(m:Sculpt,n:number) {
  const size=submarineSize(n);
  const a=size.length*.5,w=size.beam*.5,y=size.deck;
  const [length,cap,rise,z,lean,walk,fin]=shapes[n-1];
  const modern=n>=6;
  const paint=modern?P.hull:P.navy;
  const back=n===1?-.506:modern?-.614:n===4?-.717:-.635;
  const near=modern?.666:.747;
  const halves=m.n(13,8,5);
  const profile=(u:number):V=>{
    const f=u<0?Math.sqrt(Math.max(.003,1-Math.max(0,(-u-.229)/.779)**1.883)):
      (modern?Math.sqrt(Math.max(.005,1-Math.max(0,(u-.476)/.524)**2.71)):
        Math.sqrt(Math.max(.006,1-Math.max(0,(u-.371)/.629)**1.536)));
    const pinch=u<0? 1-Math.max(0,-u-.491)**1.219*(modern?1.464:.94):1;
    return [w*f*pinch,(y+.279)*f*pinch,-.279+.068*u];
  };
  const slices=m.fine?[-1,-.971,-.948,-.919,-.873,-.808,-.713,-.606,-.473,-.389,-.223,0,.24,.346,.445,.527,.618,.713,.78,.85,.898,.931,.959,.984,.997,1]:
    m.mid?[-1,-.928,-.853,-.717,-.53,-.34,0,.37,.584,.722,.863,.921,.966,.991,1]:
      [-1,-.857,-.641,-.389,0,.461,.747,.912,.973,1];
  const stripe=(u:number,j:number):V=>{
    const [x,h,c]=profile(u);
    const t=j*Math.PI/halves;
    return [Math.cos(t)*x,Math.sin(t)*h+c,u*a];
  };
  const rings=slices.map(t=>Array.from({length:2*halves},(_,i)=>stripe(t,i)));
  m.skin(rings,paint,true);
  // A thin brass sheer along the join of casing and spindle.
  if(m.mid) for(const side of sides) {
    for(let i=1;i<slices.length;i++) {
      const t=side>0?.104:.896;
      const p=stripe(slices[i-1],t*halves),q=stripe(slices[i],t*halves);
      if(Math.abs(slices[i])<.863) m.rod(p,q,.021,n<=2?P.steel:P.iron,5);
    }
  }
  const ridge=y+(n<2?.026:modern?.073:.147);
  if(n<8) {
    const row=(t:number,d:number,h:number):Slice=>{
      const [,v,c]=profile(t);
      const hi=ridge+h+.009;
      const lo=Math.min(c+v*.591,hi-.172);
      return [t*a,2*d*w,hi-lo,.077,(lo+hi)*.5];
    };
    m.panels([row(back-.081,.087,-.277),row(back,.421,-.02),row(-.41,.551,.003),row(-.116,.575,.012),
      row(.321,.56,.022),row(near-.09,.446,.013),row(near+.041,.044,-.241)],n>3?P.cadet:P.ship,'z');
    if(m.mid) {
      const begin=back*a*.927,end=near*a*.884;
      m.box([0,ridge+.029,(begin+end)*.5],[walk*1.791,.034,end-begin],n<4?P.deck:P.iron);
      for(const s of sides) {
        const k=s*walk*.77;
        m.rod([k,ridge+.043,back*a*.89],[k,ridge+.043,near*a*.831],.021,P.steel,5);
        if(n===2||n===4||n===5) rail(m,[k,ridge+.032,-a*.513],[k,ridge+.046,-a*.226],.249,P.worn,4);
        if(m.fine) for(let j=0;j<20;j++) {
          const t=(j/19-.5)*1.047;
          m.box([s*w*(.56-.075*Math.abs(t)),ridge-.091,t*a],[.061,.091,.156],P.soot);
          if(n<4 && t>begin/a && s===1) m.box([0,ridge+.044,t*a],[walk*1.743,.018,.022],P.iron);
        }
      }
    }
  }
  const base=n===8?y-.023:ridge;
  const top=base+rise;
  const oval=(t:number,k:number,d:number):Slice=>[base+rise*t,cap*k,length*d,z-lean*t**1.713];
  if(n<=3) {
    m.panels([[base-.114,cap*.91,length,.21,z],[base+.219,cap,length*.86,.249,z],
      [top-.211,cap*.86,length*.77,.228,z-lean],[top,cap*.823,length*.722,.21,z-lean]],P.cadet);
    m.box([0,top-.037,z-lean],[cap*1.013,.09,length*.817],P.steel,.036);
  } else {
    m.oval([oval(0,.644,.759),oval(.192,.569,.612),oval(.609,.509,.532),
      oval(.883,n===5?.677:.461,.454),oval(1,n===5?.639:.414,.418)],P.cadet,'y',m.n(19,11,7));
    if(n===8) {
      m.oval([[base-.245,cap*.709,length*.886,z],[base+.023,cap*.651,length*.767,z],
        [base+.262,cap*.581,length*.632,z-.023]],P.cadet,'y',m.n(19,11,7));
    }
    if(n===4) {
      m.panels([[base-.123,cap*.825,3.737,.332,z-1.383],[base+.339,cap*.676,3.113,.28,z-1.487]],
        P.navy);
    }
  }
  m.oval([oval(.884,n===5?.69:.493,.472),oval(.95,n===5?.675:.465,.451)],
    P.iron,'y',m.n(14,9,6));
  const p=z-lean;
  m.rod([0,top-.084,p],[0,top+.033,p],cap*.37,P.undercoat,10);
  if(m.mid) {
    m.rod([0,top+.032,p],[0,top+.089,p],cap*.314,P.steel,12);
    for(const s of sides) {
      m.box([s*cap*.521,top-rise*.498,z-lean*.334],[.04,.201,.404],P.owner,.009);
      m.box([s*cap*.546,top-rise*.498,z-lean*.334],[.023,.047,.259],P.ivory);
      if(m.fine) {
        for(const v of [-.216,0,.216]) porthole(m,cap*.48*s,top-.147,p+v,.072,P.iron);
        for(let i=0;i<5;i++) {
          const t=i*.111;
          m.rod([s*cap*.447,base+.14+t,z-.427],[s*cap*.447,base+.14+t,z-.24],.014,P.worn,5);
        }
      }
    }
  }
  const posts=n===1||n===8?1:n===4||n===5?3:2;
  for(let i=0;i<posts;i++) {
    const x=(i%2===0?1:-1)*.079;
    const stem:V=[x,top-.151,p+.17-i*.263];
    const b=plus(stem,[0,.991-i*.204+(n===5?.17:n===8?-.267:0),0]);
    m.rod(stem,mix(stem,b,.531),.056,P.iron,m.n(9,6,4));
    m.rod(mix(stem,b,.527),b,.034,P.steel,m.n(8,5,4));
    m.rod(b,plus(b,[0,0,.139]),.048,P.iron,m.n(8,5,4));
    if(m.fine && i===0)m.box(plus(b,[0,0,.144]),[.056,.05,.014],P.glint);
    if(i===1)pennant(m,plus(b,[0,-.045,0]),.622);
    if(m.mid && i===0 && n<=4) for(const dir of sides) {
      const end:V=[0,ridge+.138,dir<0?a*back*.871:a*near*.871];
      m.rod(plus(b,[0,-.193,0]),end,.009,P.iron,4);
      m.rod(end,plus(end,[0,-.327,0]),.037,P.steel,6);
    }
  }
  for(const s of sides) {
    for(const u of modern?[-.873,.502]:[-.847,.687]) {
      const x=u<0?fin:fin*(modern?.934:.86);
      const c=profile(u)[2]+(u>0?.32:.044),q=u*a;
      const rows:Slice[]=[[s*.124,1.293,.163,.071,c,q],[s*x*.716,.913,.093,.025,c+.028,q-.104],
        [s*x,.505,.039,.013,c+.062,q-.196]];
      m.panels(s<0?rows.reverse():rows,P.navy,'x');
    }
    if(n>=7) {
      const x=cap*1.011;
      const rows:Slice[]=[[s*.293,.799,.107,.041,top-.481,p],[s*x,.409,.046,.012,top-.437,p-.104]];
      m.panels(s<0?rows.reverse():rows,P.hull,'x');
    }
  }
  m.panels([[-.673,.168,1.321,.062,-a*.873],[.094,.177,1.49,.056,-a*.867],
    [.571,.089,.852,.033,-a*.902]],P.navy);
  for(const q of [-a*.438,a*.499]) {
    const h=n===8?y-.032:ridge+.036;
    m.rod([0,h-.089,q],[0,h+.089,q],.277,P.iron,m.n(12,8,5));
    m.rod([0,h+.082,q],[0,h+.104,q],.233,P.steel,m.n(12,8,5));
    if(m.mid)m.box([0,h+.118,q],[.279,.049,.043],P.worn);
  }
  if(m.mid) {
    // Identification bands wrap the exposed part of the casing.
    for(const dir of sides) {
      const t=dir*(n===8?.689:dir===1?.618:.512);
      for(let j=1;j<halves-1;j++){
        const side=(u:number,k:number):V=>{
          const [x,y,z]=stripe(u,k);
          return [x*1.009,y+.009,z];
        };
        m.face([side(t,j),side(t,j+1),side(t+.014,j+1),side(t+.014,j)],n<3?P.steel:P.bone);
      }
    }
    for(const s of sides) {
      const p:V=[s*.188,top+.011,z-lean+length*.218];
      m.box(p,[.091,.089,.133],P.steel);
      m.box(plus(p,[0,.037,.039]),[.077,.055,.091],s<0?P.scarlet:P.teal);
      if(m.fine && modern) {
        const c:V=[s*cap*.532,top-rise*.397,z-lean*.351];
        m.rod(plus(c,[0,0,-.331]),plus(c,[0,0,.331]),.024,P.steel,5);
      }
    }
  }
  m.joint('Propeller',[0,-.282,-a*.971],()=>{
    for(let i=0;i<4;i++) m.place([0,-.282,-a*.979],[0,0,i*TAU/4],
      ()=>m.ball([0,.216,0],[.091,.232,.057],P.brass,m.n(7,5,4),m.n(3,3,2)));
  });
  m.joint('Muzzle',[0,.015,a*.952]);
  m.socket('Bow',[0,0,a]);
  m.socket('Stern',[0,0,-a]);
  for(const s of sides)m.socket(s<0?'Wake.L':'Wake.R',[s*w*.393,0,-a*.817]);
  m.stride=4.698;
}
