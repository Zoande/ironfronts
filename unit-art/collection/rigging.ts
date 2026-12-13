import { Sculpt, type V, plus, mix, sides } from './sculpt';
import { P } from './paints';
import { type Hull, launchBoat, pennant, freeboard, waist, rail } from './shipwright';

export interface Spar {
  y:number;
  z:number;
  height:number;
  beam:number;
  legs:1|3|4;
  tilt:number;
  platform:number;
  braceDepth?:number;
  ensign?:boolean;
  modern?:boolean;
}

export function light(m:Sculpt,p:V,angle:number,k=1) {
  m.place(p,[0,angle,0],()=>{
    m.rod([0,0,0],[0,.172,0],.081,P.iron,7);
    m.rod([0,.239,-.169],[0,.239,.123],.152,P.ship,9);
    m.rod([0,.239,.11],[0,.239,.155],.167,P.iron,9);
    m.rod([0,.239,.154],[0,.239,.168],.137,P.nickel,8);
    if(m.fine)for(const s of sides)m.beam([.167*s,.023,0],[.167*s,.282,0],.051,.045,P.hull);
  },k);
}

export function mast(m:Sculpt,s:Spar) {
  const {height:h,y,z,beam:w,legs,platform:k,tilt}=s;
  const p=(u:number,x=0,dz=0):V=>[x*w,y+h*u,z-u*tilt+dz];
  m.rod(p(0),p(.717),legs===1?.086:.118,P.iron,m.n(9,6,4),.065);
  m.rod(p(.674),p(1),.059,P.navy,m.n(8,5,4),.035);
  if(legs>1) for(const side of sides) {
    const low=p(0,side*.244,-w*.184);
    if(s.braceDepth) {
      const heel=plus(low,[0,-s.braceDepth,.156]);
      m.rod(heel,low,.085,P.ship,m.n(9,5,4),.074);
      m.beam(heel,p(.225),.073,.092,P.steel);
    }
    const high=p(.768,side*.021);
    m.rod(low,high,.073,P.ship,m.n(9,5,4),.049);
    if(legs===4)m.rod(p(0,side*.226,w*.177),high,.078,P.steel,m.n(8,5,4),.054);
    if(m.mid) for(let j=0;j<4;j++){
      const a=mix(low,high,.25*j),b=mix(low,high,.249*(j+1));
      m.beam(a,p(.188*(j+1)),.029,.031,P.steel);
      m.beam(b,p(.188*j),.032,.033,P.iron);
    }
  }
  if(k>0) {
    const at=p(.427);
    m.place(at,[0,0,0],()=>{
      m.panels([[-.167,k*.643,k*.681,.129],[0,k*1.065,k*.886,.181],[.17,k,k*.821,.154]],
        [P.navy,P.ship]);
      m.rod([0,.156,0],[0,.182,0],k*.399,P.iron,m.n(13,8,6));
      if(m.mid) {
        light(m,[k*.244,.145,0],.96,.736);
        light(m,[-k*.244,.145,0],-.96,.736);
        m.box([0,.039,k*.414],[k*.346,.094,.061],P.owner);
      }
    });
  }
  for(const d of [0,1]) {
    const t=d===1?.839:.686;
    const r=d===1?.357:.489;
    m.beam(p(t,-r),p(t,r),.058,.061,P.iron);
    for(const side of sides) {
      m.rod(p(t,r*side),p(t+.128),.022,P.steel,4);
      if(!m.fine) continue;
      m.rod(p(t,r*side),p(.065,r*.622*side,-.144),.009,P.iron,3);
      if(!d && s.ensign) {
        const a=p(t,r*.784*side),b=p(.034,r*.597*side);
        m.rod(a,b,.012,P.worn,3);
        for(let l=0;l<3;l++) {
          const u=mix(a,b,.116+.127*l),v=plus(u,[0,-.139,0]);
          const fly:V=[.037*side,-.046,-.264];
          const cloth=[u,v,plus(v,fly),plus(u,fly)];
          const color=(side>0?[P.ochre,P.ivory,P.owner]:[P.bone,P.scarlet,P.gold])[l];
          m.face(cloth,color);m.face(cloth.reverse(),color);
        }
      }
    }
  }
  if(s.ensign)pennant(m,p(.974),Math.min(1.071,w*.351));
  m.rod(p(.984),p(1.012),.067,P.worn,6);
  if(s.modern) {
    const a=p(.91,0,.082);
    m.box(a,[w*.331,.254,.067],P.hull);
    if(m.mid) for(let j=-4;j<=4;j++) m.box(plus(a,[w*.036*j,0,.041]),[.024,.278,.043],P.ship);
  }
  return p(.893);
}

export function shipBoats(m:Sculpt,h:Hull,z:number,k:number,raised=0) {
  const y=h.deck+raised, x=(h.beam*.499-.324*k);
  for(const s of sides) {
    const a=s*x;
    // Pairs of visible chocks under the boat and curved davits above it.
    for(const d of sides) {
      const t=z+d*k*.592;
      m.beam([a*.887,h.deck-.022,t],[a,y+.217,t],k*.156,k*.166,P.navy);
      if(m.mid) {
        m.rod([a-s*.415*k,y+.031,t],[a-s*.394*k,y+.898*k,t],.035,P.steel,5);
        m.rod([a-s*.394*k,y+.898*k,t],[a,y+.986*k,t],.041,P.ship,6);
      }
    }
    launchBoat(m,a,y+.182,z,k);
  }
}

export function deckDetail(m:Sculpt,h:Hull,size:number,level:number) {
  const a=h.length*.5;
  const y=freeboard(h,-.921);
  const post:V=[0,y,-.921*a];
  m.rod(post,plus(post,[0,1.254,0]),.043,P.steel,6);
  pennant(m,plus(post,[0,1.18,0]),.931,'Pennant.Stern');
  if(m.far)return;
  // Enamel stripe on the fan tail and recessed deck fittings.
  const length=waist(h,-.846)*1.571;
  const rear:V=[0,freeboard(h,-.846)+.023,-.846*a];
  m.box(rear,[length,.044,.284],P.owner);
  m.box(plus(rear,[0,.025,0]),[length*.542,.012,.072],P.ivory);
  for(const s of sides) {
    const x=(h.beam*.5-.231)*s;
    for(const q of [-.526,.478]){
      const z=q*a;
      const base=freeboard(h,q);
      m.box([x*.936,base+.161,z],[.312,.31,.63],P.ship,.024);
      m.box([x*.936,base+.318,z],[.364,.086,.636],P.navy,.025);
      if(m.fine) {
        for(const t of sides) m.rod([x*.936,base+.307,z+t*.165],[x*.936,base+.377,z+t*.165],.117,P.iron,8);
      }
    }
    const base=freeboard(h,.714);
    const bow=waist(h,.714)*.673;
    m.rod([bow*s,base+.021,a*.714],[bow*s,base+.166,a*.714],.121,P.iron,8);
    if(m.fine) {
      const colors=[P.navy,P.iron,P.cadet];
      // The angled dazzle panels live on the sides, clear of the rail.
      const columns=size>1.3 ? 5:3;
      for(let j=0;j<columns;j++) {
        const u=(j-(columns-1)*.5)*.177;
        const edge=(t:number,up:boolean):V=>{
          const top=freeboard(h,t),z=t*a;
          return [s*(waist(h,t)*(up?.991:.952)+.011),up?top-.281:.309,z];
        };
        const v=u+.054+(j%2)*.037;
        const tip=u+((level+j)%2===0?.092:-.076);
        const shade=colors[(j+level)%3];
        m.face([edge(u,false),edge(v,false),edge(tip+.043,true),edge(tip,true)],shade,[s,0,0]);
      }
    }
  }
}

export function lookout(m:Sculpt,p:V,width:number,yard:number,style:number) {
  m.place(p,[0,0,0],()=>{
    m.rod([0,-.087,0],[0,.17,0],.267,P.navy,m.n(10,6,4));
    m.panels([[.133,width*.692,.589,.112],[.238,width,.771,.171],[.566,width,.746,.147],
      [.637,width*.871,.689,.124]],[P.steel,P.ship,P.navy]);
    m.box([0,.417,.368],[width*.533,.14,.035],P.glass);
    m.beam([-yard,.293,0],[yard,.293,0],.111,.131,P.iron);
    for(const s of sides) {
      m.box([s*yard,.39,0],[.162,.306,.441],P.fog,.051);
      if(m.mid)m.box([s*yard,.436,.222],[.116,.107,.079],P.sky);
    }
    if(style>3 && m.mid) {
      const n=style>5?5:3;
      for(let j=0;j<n;j++) {
        const a:V=[width*((j+.5)/n-.5),.628,-.147];
        m.rod(a,plus(a,[0,.241,0]),.021,P.iron,5);
      }
      rail(m,[-width*.39,.641,-.234],[width*.39,.641,-.234],.171,P.ship,4);
    }
  });
}
