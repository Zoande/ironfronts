import { Sculpt, type V, type Slice, sides, plus, mix } from './sculpt';
import { groundPitch } from './attitude';
import { P } from './paints';
import { fin, wing, type Wing } from './wings';
import { cockpit, radial, propeller, landingGear } from './aviation';

type Cut=[length:number,beam:number,depth:number,ground:number,fin:number,tail:number,
  span:number,chord:number,height:number,sweep:number,rise:number,style:Wing['style'],blades:number,base:number,trim:number];
const shapes:Cut[]=[
  [4.689,.364,.416,1.016,.724,1.869,5.806,1.009,.901,.091,.064,'linen',2,P.green,P.linen],
  [4.834,.391,.418,1.058,.768,2.088,6.167,1.026,.949,.176,.144,'linen',2,P.green,P.buff],
  [5.016,.413,.446,1.106,.84,2.24,6.672,1.373,.831,.236,.127,'clipped',2,P.laurel,P.buff],
  [5.318,.411,.483,1.142,.907,2.311,6.88,1.567,-.228,.255,.261,'clipped',3,P.darkOlive,P.gold],
  [5.459,.408,.512,1.179,.947,2.382,7.058,1.637,-.204,.299,.394,'clipped',3,P.laurel,P.ivory],
  [5.691,.442,.499,1.24,1.004,2.492,7.287,1.693,-.223,.235,.427,'elliptic',3,P.darkOlive,P.scarlet],
  [5.893,.431,.461,1.253,.99,2.584,7.334,1.774,-.157,.316,.436,'elliptic',4,P.laurel,P.scarlet],
  [6.127,.449,.438,1.273,1.078,2.753,7.63,1.861,-.124,.577,.467,'taper',4,P.alloy,P.scarlet],
];
export function fighterCut(n:number) {
  const [length,r,h,y,tail,plane,span,chord,height,sweep,rise,style,blades,base,trim]=shapes[n-1];
  const stagger=n<3,open=n===1,high=n<4,fast=n>=5,bubble=n>=7;
  const finAt=length*-.408;
  const tailY=h*(bubble?.119:.317);
  const canopyZ=open?-.272:n===2?-.191:n===3?-.304:n===4?.113:n===5?.166:n===6?.199:n===7?.227:.34;
  const foil:Wing={span,chord,rise,sweep,style,thickness:stagger?.124:fast?.184:.17,color:base,
    underside:P.bone,ribs:high,patch:high||n===8?undefined:n===4?P.green:P.moss,lights:true};
  const wingZ=stagger?.741:n===3?.563:.44;
  const paint=n>6?P.steel:P.sage;
  return {n,length,r,h,y,tail,plane,height,blades,base,trim,stagger,open,high,fast,bubble,
    finAt,tailY,canopyZ,foil,wingZ,paint};
}
type Pattern=ReturnType<typeof fighterCut>;

function airframe(m:Sculpt,p:Pattern,packed:boolean) {
  const {n,r,h,length:L,base,trim,fast,bubble,finAt,tailY,tail,canopyZ:z,open,high,paint}=p;
  const rows:Slice[]=[
    [-L*.491,r*.056,h*.083,tailY],[-L*.455,r*.173,h*.238,tailY],
    [finAt,r*.29,h*(bubble?.312:.383),tailY*.816],
    [-L*.292,r*.449,h*(bubble?.433:.551),tailY*.609],
    [-L*.228,r*.616,h*(bubble?.526:.749),tailY*.399],
    [-L*.102,r*.834,h*(bubble?.778:.955),tailY*.177],
    [L*.014,r*.994,h],[L*.124,r,h],[L*.251,r*.953,h*.914,-.018],
    [L*.347,r*(fast?.782:.927),h*(fast?.766:.857),.013],
    [L*.412,r*(fast?.541:.859),h*(fast?.562:.816),.038],
    [L*.434,r*.441,h*.479,.048],
  ];
  const seg=m.n(26,16,8);
  m.oval(rows,base,'z',seg);
  const ring=(i:number,u:number,reach=.006):V=>{
    const [a,b,c,o]=rows[i];
    return [(b+reach)*Math.cos(u),(c+reach)*Math.sin(u)+(o??0),a];
  };
  for(let i=1;i<rows.length;i++)for(let j=0;j<seg;j++){
    const a=2*Math.PI*j/seg,b=2*Math.PI*(j+1)/seg;
    const k=Math.sin((a+b)*.5);
    const stripe=i===4||i===5;
    const underside=k<-.317 && !stripe;
    if(!stripe&&!underside)continue;
    const x=ring(i-1,a),u=ring(i-1,b),v=ring(i,b),t=ring(i,a);
    const out:V=[Math.cos((a+b)*.5),k,0];
    const color=i===5?P.owner:P.ivory;
    if(stripe && i===5 && m.mid) {
      const c=mix(x,t,.59),d=mix(u,v,.59);
      m.face([x,u,d,c],color,out);
      m.face([c,d,v,t],P.ivory,out);
    } else m.face([x,u,v,t],underside?(n===8?P.fog:P.bone):color,out);
  }
  const nose=L*.435;
  if(!fast)m.place([0,0,nose],[0,0,0],()=>radial(m,r*1.14,base,trim));else {
    m.oval([[nose-.169,r*.72,h*.695,.029],[nose-.037,r*.593,h*.491,.048],
      [nose+.058,r*.397,h*.321,.063]],trim,'z',seg);
    m.oval([[L*.21,.119,.076,-h*.703],[L*.33,.186,.157,-h*.656],[L*.361,.162,.123,-h*.689]],
      base,'z',m.n(16,10,6));
    m.box([0,-h*.694,L*.362],[.213,.094,.027],P.soot,.011);
    for(const s of sides) {
      const a:V=[s*r*.962,.041,nose-.903],b:V=[s*r*.785,.041,nose-.447];
      if(m.mid) m.beam(a,b,.073,.102,P.iron);
      if(m.fine)for(let j=0;j<6;j++) {
        const u=mix(a,b,(j+.33)/6);
        m.rod(u,plus(u,[s*.059,.031,-.052]),.043,P.rust,8,.032);
        m.rod(plus(u,[s*.051,.023,-.049]),plus(u,[s*.069,.028,-.057]),.029,P.soot,7);
      }
    }
  }
  const hub:V=[0,fast?.072:0,nose+.121];
  if(!packed)propeller(m,hub,p.y-.162,p.blades,trim,P.bone,'');
  else m.rod(plus(hub,[0,0,-.196]),hub,.103,P.steel,9);
  // Raised fairing behind early cockpits, cut away for later all-round vision.
  if(n>=2&&!bubble){
    m.oval([[-L*.364,.078,.073,.416*h],[-.472,.187,.219,.708*h],
      [z-.316,.248,.291,.762*h]],paint,'z',m.n(12,9,6));
  }
  const canopyY=open?h*.894:high?h*.808:bubble?h*.701:h*.773;
  const canopyW=open?r*.743:high?r*.687:bubble?r*.791:r*.701;
  const canopyH=open?.238:high?.352:bubble?.452:.371;
  cockpit(m,[0,canopyY,z],[canopyW,canopyH,open?.38:high?.583:bubble?.741:.656],
    open?'open':high?'touring':bubble?'bubble':'coupe',fast?P.cadet:paint,!packed);
  m.place([0,tailY-.062,finAt],[0,0,0],()=>{
    fin(m,[.092,tail,L*(n<3?.163:n<6?.179:.192)],n,base,P.owner);
  });
  const point:V=[0,tailY+tail-.046,finAt-.209];
  if(m.mid&&!packed){
    const y=high?.703:.761;
    const a:V=[0,y,z-.863];
    m.rod(plus(a,[0,-.647,.11]),a,.017,P.iron,5);
    m.rod(a,point,.005,P.iron,3);
  }
  m.socket('Tail',point);
  m.socket('Cockpit',[0,canopyY+canopyH*.59,z]);
}

export function fighterBody(m:Sculpt,n:number,packed=false) {
  airframe(m,fighterCut(n),packed);
}

export function fighter(m:Sculpt,n:number) {
  const p=fighterCut(n);
  const {y,foil,wingZ:z,height,stagger,high,fast,base,finAt,tailY,plane}=p;
  const pitch=groundPitch('light-fighter',n);
  const heightOverGround=y-(fast?.291:.229);
  m.joint('Airframe',[0,heightOverGround,0],()=>m.place([0,heightOverGround,0],[0,0,0],()=>{
    m.place([0,0,0],[-pitch,0,0],()=>{
      airframe(m,p,false);
      m.place([0,height,z],[0,0,0],()=>wing(m,foil));
      if(stagger)m.place([0,-.285,.421],[0,0,0],()=>wing(m,{...foil,span:foil.span*.885,
        rise:.138,chord:foil.chord*.941,lights:false,color:p.paint},false));
      const tail:Wing={span:plane,chord:p.length*(n<4?.165:.177),sweep:fast?.193:.122,rise:fast?.111:.044,
        color:base,underside:P.bone,style:high?'linen':n===8?'taper':'elliptic',thickness:.103};
      m.place([0,tailY,finAt+.077],[0,0,0],()=>wing(m,tail,false));
      for(const s of sides) {
        const suffix=s<0?'.L':'.R';
        if(high) {
          const k=s*foil.span;
          const b:V=[k*.317,stagger?-.191:-.123,.421];
          const a:V=[k*(stagger?.332:.289),height+.049,z-.068];
          const low=(v:number):V=>stagger?plus(b,[0,0,v]):[s*.241,-.269,.259+v];
          const highAt=(v:number)=>plus(a,[0,0,v]);
          for(const t of sides) {
            m.rod(low(t*.292),highAt(t*.336),stagger?.031:.047,P.iron,7);
            m.rod([s*.23,.21,.576+t*.343],[k*.127,height,z+t*.384],.032,P.steel,6);
            if(m.mid&&stagger) {
              m.rod(low(-t*.292),highAt(t*.33),.009,P.worn,4);
              m.rod(highAt(t*.33),[s*.243,-.201,.471+t*.33],.008,P.steel,4);
            }
          }
        } else {
          const x=s*foil.span*.117;
          const saddle:V=[x,height-.069,z-.071];
          m.ball(saddle,[.195,.132,.52],n>6?P.steel:P.undercoat);
          if(m.mid)m.box(plus(saddle,[0,-.037,.453]),[.178,.08,.108],P.iron,.023);
        }
        m.socket('Tip'+suffix,[s*foil.span*.5,height+foil.rise,z-foil.sweep]);
      }
    });
    landingGear(m,{track:fast?.914:.662,main:.644,tail:finAt+.082,y:heightOverGround,pitch,
      mount:high?-.129:height+.08,aft:tailY-.037,radius:high?.236:.208,
      paint:base,fixed:!fast,spat:n===2||n===4});
  }));
}
