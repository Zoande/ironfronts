import { Sculpt, type V, type Slice, sides, plus, mix, TAU } from './sculpt';
import { studs } from './coachwork';
import { P } from './paints';
import { fin, wing, type Wing, section } from './wings';
import { cockpit, radial, propeller, landingGear } from './aviation';
import { groundPitch } from './attitude';

type Pattern=[length:number,radius:number,depth:number,y:number,fin:number,plane:number,
  span:number,width:number,level:number,sweep:number,rise:number,style:Wing['style'],
  hub:number,canopy:number,base:number,trim:number];

const twins:Pattern[]=[
  [5.671,.438,.502,.89,1.116,2.669,7.794,1.696,.113,.129,.143,'linen',.383,.244,P.sage,P.buff],
  [5.931,.454,.538,.941,1.119,2.858,8.137,1.765,.075,.194,.303,'clipped',.398,.202,P.green,P.buff],
  [6.234,.481,.554,1.018,1.197,2.983,8.513,1.914,-.071,.317,.424,'taper',.357,.211,P.laurel,P.gold],
  [6.493,.461,.529,1.009,1.348,3.291,8.721,1.987,-.033,.459,.492,'elliptic',.345,.256,P.spruce,P.ivory],
];
const longRange:Pattern[]=[
  [6.057,.513,.572,1.056,1.136,3.076,8.682,1.924,.372,.128,.096,'linen',.437,.224,P.green,P.bone],
  [6.328,.536,.591,1.083,1.211,3.212,9.169,1.99,.366,.172,.177,'linen',.456,.251,P.green,P.bone],
  [6.627,.539,.606,1.104,.982,3.463,9.526,2.069,.329,.218,.221,'clipped',.452,.249,P.darkOlive,P.buff],
  [6.998,.572,.617,1.122,1.079,3.588,9.883,2.127,.329,.254,.268,'clipped',.469,.203,P.darkOlive,P.buff],
  [7.221,.581,.641,1.186,1.147,3.742,10.36,2.138,.217,.305,.348,'clipped',.341,.208,P.laurel,P.buff],
  [7.584,.608,.669,1.201,1.267,4.14,10.974,2.195,.297,.366,.361,'clipped',.354,.223,P.laurel,P.orange],
  [7.927,.619,.657,1.219,1.68,4.137,11.446,2.286,.159,.413,.493,'taper',.367,.249,P.steel,P.scarlet],
  [8.276,.601,.608,1.281,1.741,4.334,12.027,2.416,.062,.581,.597,'taper',.363,.294,P.fog,P.scarlet],
];

export function bomberCut(n:number,heavy:boolean) {
  const [length,r,h,y,tail,plane,span,chord,height,sweep,rise,style,hub,canopy,base,trim]=(heavy?longRange:twins)[n-1];
  const late=heavy?n>=7:n>=3, four=heavy&&n>=5;
  const doubled=heavy&&n>=3&&n<7;
  const boxy=n===1;
  const finAt=length*(doubled?-.389:-.416);
  const tailY=h*(heavy?.413:.294);
  const metallic=heavy&&late;
  const foil:Wing={span,chord,thickness:heavy?n<4?.322:.275:.228,rise,sweep,style,
    color:base,patch:metallic?P.alloy:heavy?P.green:P.darkOlive,underside:metallic?P.alloy:P.bone,ribs:boxy,lights:true};
  const paint=metallic?P.alloy:heavy?P.darkOlive:P.sage;
  const pitch=groundPitch(heavy?'heavy-bomber':'medium-bomber',n);
  const wingZ=(heavy?.065:.073)*length;
  return {length,r,h,y,tail,plane,height,hub,base,trim,canopy:canopy*length,
    finAt,tailY,foil,paint,n,heavy,boxy,late,four,doubled,metallic,pitch,wingZ};
}
type Spec=ReturnType<typeof bomberCut>;

/** Riveted framework over a glazed nose. The same part appears on the
 * long-hulled patrol boats and on the stepped cabins of the twins. */
export function greenhouse(m:Sculpt,pos:V,size:V,paint:number) {
  const [w,h,d]=size;
  m.place(pos,[0,0,0],()=>{
    const seg=m.n(18,12,8),n=m.n(6,4,3);
    const at=(i:number,j:number):V=>{
      const a=i/seg*TAU,t=j*(1.558/n);
      return [w*Math.cos(a)*Math.cos(t),h*Math.sin(a)*Math.cos(t),d*Math.sin(t)];
    };
    for(let i=0;i<seg;i++) for(let j=0;j<n;j++){
      const a=at(i,j),b=at(i+1,j),c=at(i+1,j+1),p=at(i,j+1);
      const u=Math.sin((i+.5)*TAU/seg);
      const color=u<-.38?paint:u>0?(u>.8?P.glint:P.sky):P.glass;
      m.face([a,b,c,p],color,[Math.cos((i+.5)*TAU/seg),u,1]);
      if(m.mid && i%3===0)m.rod(a,p,.016,paint,5);
      if(m.mid && (j===0||j===n-2))m.rod(a,b,.021,paint,5);
    }
    m.rod([0,0,d-.046],[0,0,d+.013],.047,P.steel,7);
  });
}

function barrel(m:Sculpt,p:Spec) {
  const {length:L,r,h,tailY,boxy,base,metallic,late,heavy,n}=p;
  const ivory=metallic?P.porcelain:P.ivory;
  const hanging=heavy&&n===4;
  const nose=boxy?.471:heavy&&n===8?.412:late?.449:hanging?.406:.43;
  const rows:Slice[]=[
    [-L*.491,.057,.118,tailY],[-L*.449,r*.206,h*.313,tailY],
    [-L*.391,r*.336,h*.417,tailY*.941],[-L*.293,r*.573,h*.601,tailY*.656],
    [-L*.257,r*.642,h*.687,tailY*.564],[-L*.207,r*.756,h*.813,tailY*.381],
    [-L*.182,r*.798,h*.865,tailY*.292],[-L*.058,r*.974,h*.984,.018],
    [L*.086,r,h],[L*.203,r*.984,h*.997],[L*.314,r*.901,h*.914,-.012],
    [L*.393,r*(boxy?.872:.794),h*(hanging?.986:.807),hanging?-.096:-.026],
    [L*nose,r*(boxy?.733:late?.604:hanging?.773:.669),h*(boxy?.668:late?.641:hanging?.959:.687),hanging?-.106:-.042],
  ];
  const seg=m.n(24,16,8);
  const c=(v:number)=>Math.sign(v)*Math.pow(Math.abs(v),boxy?.585:heavy&&!late?.788:.966);
  const vertex=(i:number,u:number,offset=0):V=>{
    const [z,w,d,y]=rows[i];
    return [c(Math.cos(u))*(w+offset),c(Math.sin(u))*(d+offset)+(y??0),z];
  };
  m.skin(rows.map((_,i)=>Array.from({length:seg},(_,j)=>vertex(i,j/seg*TAU))),base,true);
  for(let i=1;i<rows.length;i++)for(let j=0;j<seg;j++){
    const a=TAU*j/seg,b=TAU*(j+1)/seg,t=Math.sin((a+b)*.5);
    const stripe=i>=4&&i<=6;
    if(!stripe&&t>-.238)continue;
    const paint=stripe?(i===5?P.owner:ivory):metallic?P.alloy:P.bone;
    m.face([vertex(i-1,a,.007),vertex(i-1,b,.007),vertex(i,b,.007),vertex(i,a,.007)],
      paint,[Math.cos((a+b)*.5),t,0]);
  }
  if(boxy) {
    const z=L*nose;
    m.panels([[z-.029,r*1.257,h*.949,.108,-.023],[z+.1,r*.739,h*.63,.106,-.018]],P.green,'z');
    m.box([0,.068,z+.099],[r*.573,.101,.027],P.sky,.017);
  } else {
    const [z,w,d,y]=rows.at(-1)!;
    greenhouse(m,[0,y??0,z-.019],[w*1.003,d,heavy&&n===8?.654:L*(.501-nose)],base);
    if(m.mid) m.rod([0,y??0,z-.071],[0,y??0,z-.022],w*1.041,P.steel,18);
  }
  // Fuselage seams and a different pattern of cabin lights every generation.
  for(const s of sides) {
    for(let i=0;i<(heavy?n===1?4:n===2?7:5:3);i++) {
      const t=(i+1)*(heavy?.036:.041);
      const dz=t-.185;
      const x=r*(dz<-.049?.801+(dz+.187)*1.276:.988);
      const y=h*(p.four?.09:.164);
      const a:V=[x*s,y,dz*L];
      m.box(a,[.051,.174,.149],metallic?P.steel:P.undercoat);
      if(m.mid) {
        m.box(plus(a,[s*.022,.002,0]),[.053,.126,.112],P.glass,.011);
        m.box(plus(a,[s*.051,.031,0]),[.017,.043,.088],P.sky);
      }
    }
    if(m.fine) {
      for(const i of [3,7,9,10,11]){
        const a=s<0?Math.PI:0;
        for(let j=0;j<7;j++){
          const angle=(k:number)=>a+s*(k*.219-.619);
          m.rod(vertex(i,angle(j),.006),vertex(i,angle(j+1),.006),.004,P.steel,3);
        }
      }
      const a:V=[s*r*.892,-.089,L*.302];
      m.beam(a,plus(a,[0,.111,.085]),.029,.025,P.worn);
      for(let j=0;j<4;j++)m.box(plus(a,[s*(.038-.006*j),-.021,.063*j]),[.023,.047,.034],P.gold);
    }
  }
  const station=p.canopy;
  if(hanging || (boxy&&heavy)) {
    const top=h+.163;
    m.panels([[h*.361,.938,2.127,.18,.521],[h*.716,.886,1.971,.137,.522],
      [top,.622,1.548,.113,.745]],p.paint);
    for(const s of sides) {
      m.box([s*.416,h*.79,.519],[.037,.181,1.073],P.glass);
      if(m.mid)for(let i=0;i<5;i++)
        m.beam([s*.453,h*.631,i*.258],[s*.376,h*.969,i*.258],.028,.035,base);
      if(m.fine)studs(m,[s*.447,h*.593,-.047],[s*.451,h*.592,1.123],13,.012,P.worn);
    }
    if(hanging) {
      m.oval([[L*.219,.124,.064,-h*.809],[L*.312,.231,.16,-h*.827],
        [L*.386,.274,.211,-h*.847],[L*.434,.135,.144,-h*.867]],p.paint,'z');
      m.ball([0,-h*.948,L*.417],[.194,.126,.163],P.sky);
    }
  }
  const paneY=h*(hanging?.949:boxy&&heavy?.928:boxy?.774:late?.656:.712);
  const deck=boxy?.63:heavy?n===2?1.137:late?.917:1.021:.781;
  if(!boxy&&heavy&&n>=6) {
    m.oval([[-L*.359,.057,.122,h*.751],[-L*.123,.247,.18,h*.856],
      [L*.068,.278,.161,h*.991],[station,.312,.192,h*.982]],p.paint,'z');
  }
  cockpit(m,[0,paneY,station],[r*(late?.861:.91),heavy?.451:.387,deck],
    boxy?'touring':n===2?'bridge':heavy?'glass':'coupe',p.paint);
  if(heavy&&n>=3) {
    const c:V=[0,h*.957,-L*(n===8?.037:.099)];
    m.rod(plus(c,[0,-.093,0]),plus(c,[0,.147,0]),.276,p.paint,m.n(15,9,6));
    m.ball(plus(c,[0,.14,0]),[.247,.206,.231],P.sky);
    if(m.mid) {
      m.rod(plus(c,[0,.294,0]),plus(c,[0,.346,0]),.126,base,11);
      for(let j=0;j<6;j++) {
        const a=j*TAU/6;
        m.rod(plus(c,[Math.cos(a)*.247,.153,Math.sin(a)*.247]),
          plus(c,[Math.cos(a)*.121,.329,Math.sin(a)*.121]),.017,P.iron,5);
      }
    }
  }
  m.socket('Cockpit',[0,paneY+.215,station]);
  m.socket('Release',[0,-h-.034,0]);
  if(m.mid)for(const s of sides) {
    m.box([.106*s,-h+.006,0],[.203,.048,L*.204],P.steel,.011);
  }
}

function empennage(m:Sculpt,p:Spec,packed:boolean) {
  const {n,finAt:z,tailY:y,base,length:L,plane,doubled,heavy,tail,boxy,late,metallic,h}=p;
  const w:Wing={span:plane,chord:L*(doubled?.179:late?.21:.178),sweep:late?.317:.196,rise:late?.143:.071,
    color:base,underside:metallic?P.alloy:P.bone,style:boxy?'linen':late?'taper':'clipped',thickness:.128};
  if(!packed)m.place([0,y,z+.061],[0,0,0],()=>wing(m,w,false));
  const tops:V[]=[];
  if(!packed||!doubled)for(const side of doubled?sides:[0]){
    const x=side*plane*.418;
    const a:V=[x,y-(doubled?.174:.079),z-(doubled?.081:0)];
    m.place(a,[0,0,0],()=>{
      if(heavy&&n===8) {
        m.panels([[0,.133,2.369,.036,.414],[.643,.092,1.571,.034,.09],[1.086,.034,.681,.016,-.15]],base);
      }
      fin(m,[.117,tail,L*(doubled?.148:late?.221:.186)],late?6:boxy?1:n,base,P.owner);
    });
    tops.push(plus(a,[0,tail-.092,-.304]));
  }
  if(!packed&&m.mid) {
    const mast:V=[0,h+.467,p.canopy-(heavy?1.13:.896)];
    m.rod(plus(mast,[0,-.613,.11]),mast,.022,P.iron,6);
    for(const point of tops)m.rod(mast,point,.007,P.steel,4);
  }
  m.socket('Tail',[0,y,z]);
}

export function bomberBody(m:Sculpt,n:number,heavy:boolean,packed=false) {
  const p=bomberCut(n,heavy);
  barrel(m,p);
  empennage(m,p,packed);
}

function nacelle(m:Sculpt,p:Spec,side:number,outer:boolean) {
  const {heavy,n,height,foil,hub:r,base,wingZ,late,trim,four}=p;
  const u=side*(four?(outer?.636:.283):heavy?.356:.327);
  const a=section(foil,u);
  const f=a.c*(late?.681:.77);
  const heightAt=height+a.y-(heavy?.117:.034);
  const z=wingZ+a.z;
  const name=(outer?'.Outer':'.Inner')+(side>0?'.R':'.L');
  m.place([a.x,heightAt,z],[0,0,0],()=>{
    const slim=late&&(!heavy||n===8);
    const aft=-a.c*(late?.674:.596);
    const bulk=r*(slim?.936:.999);
    const inn=outer?1:1.236;
    m.oval([[aft,.053,.041,.067],[aft*.773,bulk*.526,r*.617,-.069],
      [aft*.316,bulk*.874,r*.941*inn,-.083],[0,bulk,r*inn,-.063],
      [f*.667,bulk,r*1.065,-.047],[f*.829,bulk*.847,r*.941,.017],
      [f,bulk*.631,r*.712,.039]],base,'z',m.n(20,12,7));
    if(!slim)m.place([0,0,f],[0,0,0],()=>radial(m,r*1.084,base,trim));
    else {
      m.oval([[f*.836,r*.811,r*.929,.021],[f*.949,r*.74,r*.826,.031],[f+.031,r*.47,r*.522,.021]],trim,'z');
      m.box([0,-r*.643,f*.608],[r*1.081,r*.752,f*.583],p.paint,.095);
      m.box([0,-r*.684,f*.907],[r*.872,r*.376,.041],P.iron,.023);
      if(m.mid)for(const d of sides) {
        const a:V=[d*bulk,.017,f*.219],b:V=[d*bulk*.91,.017,f*.781];
        m.beam(a,b,.067,.088,P.iron);
        if(m.fine)for(let i=0;i<5;i++){
          const c=mix(a,b,(i+.239)/5);
          m.rod(c,plus(c,[.046*d,.024,-.045]),.029,P.rust,7);
        }
      }
    }
    if(m.mid) {
      m.rod([0,r*.91,f*.489],[0,r*.963,f*.917],.079,p.paint,8,.073);
      m.rod([0,r*.961,f*.908],[0,r*.964,f*.936],.059,P.soot,8);
    }
    propeller(m,[0,0,f+.103],heavy?four?.797:.937:late?.874:.794,
      late&&n>3?4:n===1?2:3,n>1?trim:P.steel,P.ivory,name);
  });
  return {x:a.x,y:heightAt,z:z+.166};
}

export function bomber(m:Sculpt,n:number,heavy:boolean) {
  const p=bomberCut(n,heavy);
  const {height,wingZ:z,foil,base,y,pitch,finAt,tailY}=p;
  m.joint('Airframe',[0,y,0],()=>m.place([0,y,0],[0,0,0],()=>{
    let bearing={x:0,y:0,z:0};
    m.place([0,0,0],[-pitch,0,0],()=>{
      bomberBody(m,n,heavy);
      m.place([0,height,z],[0,0,0],()=>wing(m,foil));
      for(const s of sides) {
        if(p.four)nacelle(m,p,s,true);
        bearing=nacelle(m,p,s,false);
        const upper=section(foil,s);
        m.socket('Tip'+(s<0?'.L':'.R'),[upper.x,height+upper.y,z+upper.z]);
        if(p.boxy) {
          const pt:V=[s*p.r*.73,-p.h*.476,z];
          for(const d of sides) {
            m.rod(plus(pt,[0,0,.252*d]),[s*foil.span*.286,height+.091,z+.523*d],.039,P.steel,7);
            if(heavy) {
              const crown:V=[s*.485,height+.56,z-.016];
              m.rod([s*.487,height,z+.374*d],crown,.036,P.iron,6);
              m.rod([s*foil.span*.264,height+.113,z+.427*d],crown,.019,P.worn,5);
            }
          }
        }
      }
    });
    landingGear(m,{track:bearing.x,y,main:bearing.z,tail:finAt+.091,mount:bearing.y-.143,aft:tailY,
      radius:heavy?.296:.249,paint:base,fixed:n===1,pitch,side:true});
  }));
}
