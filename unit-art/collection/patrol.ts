import { Sculpt, type V, plus, mix, sides } from './sculpt';
import { P } from './paints';
import { fin, wing, type Wing, section } from './wings';
import { cockpit, radial, propeller, landingGear } from './aviation';
import { greenhouse } from './bombers';

type FloatPlane=[length:number,beam:number,draft:number,y:number,fin:number,plane:number,
  span:number,width:number,level:number,sweep:number,rise:number,style:Wing['style'],
  hub:number,canopy:number,base:number,trim:number];

const boats:FloatPlane[]=[
  [5.519,.472,.466,.86,1.021,2.369,7.211,1.572,.914,.056,.104,'linen',.336,.316,P.patina,P.buff],
  [5.741,.502,.507,.873,1.091,2.542,7.497,1.633,.984,.115,.177,'linen',.369,.281,P.patina,P.buff],
  [6.127,.534,.563,.931,1.193,2.784,8.231,1.774,.906,.197,.054,'gull-flat',.299,.267,P.spruce,P.gold],
  [6.391,.561,.592,.954,1.243,2.936,8.748,1.879,.46,.236,.497,'gull',.343,.261,P.spruce,P.gold],
  [6.894,.587,.624,.982,1.104,3.266,9.467,1.992,.461,.269,.522,'gull',.369,.251,P.petrol,P.ivory],
  [7.167,.607,.653,1.025,1.147,3.654,10.251,2.131,.539,.337,.49,'gull-flat',.388,.232,P.cadet,P.ivory],
  [7.753,.631,.691,1.098,1.286,3.874,10.937,2.246,.58,.459,.492,'gull-taper',.398,.227,P.navy,P.orange],
  [8.013,.663,.704,1.133,1.606,4.087,11.727,2.327,.609,.657,.576,'gull-taper',.413,.246,P.cadet,P.orange],
];
export function patrolCut(n:number) {
  const [length,r,h,y,tail,plane,span,chord,height,sweep,rise,style,hub,canopy,base,trim]=boats[n-1];
  const single=n<3,doubled=n>=5&&n<8,stepped=n>=5,modern=n>=7;
  const finAt=length*(doubled?-.382:-.398),tailY=h*(n===8?.683:.483);
  const foil:Wing={span,chord,thickness:single?.157:.241,rise,sweep,style,
    color:n===1?P.mist:base,patch:single?undefined:n>=6?P.ship:P.patina,underside:P.bone,ribs:single,lights:true};
  const paint=n>3?P.ship:P.teal;
  const wingZ=length*(single?.023:.042);
  return {length,r,h,y,tail,plane,height,hub,base,trim,canopy:canopy*length,
    finAt,tailY,foil,paint,n,single,doubled,stepped,modern,wingZ};
}
type Boat=ReturnType<typeof patrolCut>;

function hull(m:Sculpt,p:Boat) {
  const {length:L,h,r,n,base,paint,modern,tailY,stepped,single,trim}=p;
  // Keel, chine, cabin and arched back share the same longitudinal stations.
  const stations=[
    [-.478,.137,-.09,.118,tailY],[-.395,.337,-.166,.212,tailY*.837],
    [-.313,.464,-.267,.258,tailY*.637],[-.267,.603,-.336,.303,tailY*.494],
    [-.214,.698,-.438,.349,tailY*.373],[-.184,.733,-.498,.391,tailY*.306],
    [-.039,.943,stepped?-.599:-.88,.522,.031],[-.011,.976,-.971,.609,.017],
    [.089,1,-1,.71,0],[.202,.976,-.988,.676,0],[.302,.918,-.906,.631,.014],
    [.396,modern?.661:.779,-.759,.502,.037],
    [.467,modern?.309:.471,-.479,.404,.071],[.496,.07,-.101,.243,.113],
  ];
  const contour=[
    [0,-1],[.851,-.567],[1,-.401],[1,-.283],[.978,.46],[.746,.924],
    [.476,1.016],[0,1.091],[-.476,1.016],[-.746,.924],[-.978,.46],[-1,-.283],[-1,-.401],[-.851,-.567],
  ];
  const rows=stations.map(([t,w,lo,hi,y])=>contour.map(([x,v]):V=>[x*w*r,y+h*Math.abs(v)*(v<0?lo:hi),t*L]));
  for(let i=1;i<rows.length;i++){
    const color=i===3||i===5?P.ivory:i===4?P.owner:base;
    for(let j=0;j<contour.length;j++){
      const k=(j+1)%contour.length;
      const paint=j<=1||j>=12?(n>5?P.fog:P.bone):(j===2||j===11)?P.iron:
        (j===3||j===10)&&i>5?(n>=6?P.mist:P.ivory):color;
      m.face([rows[i-1][j],rows[i-1][k],rows[i][k],rows[i][j]],paint);
    }
    if(m.mid)for(const j of [2,12])m.rod(rows[i-1][j],rows[i][j],.016,P.worn,5);
  }
  m.face(rows[0],base,[0,0,-1]);m.face(rows.at(-1)!,paint,[0,0,1]);
  const count=single?3:n>=6?7:5;
  for(const s of sides) {
    for(let i=0;i<count;i++){
      const t=(i+1)/(count+1);
      const u=t*.423-.152;
      const end=stations.findIndex(row=>row[0]>=u);
      const t0=(u-stations[end-1][0])/(stations[end][0]-stations[end-1][0]);
      const j=s>0?4:10;
      const a=mix(rows[end-1][j],rows[end][j],t0);
      const c=plus(a,[0,-.071,0]);
      m.rod(plus(c,[-s*.044,0,0]),plus(c,[s*.037,0,0]),.084,P.steel,m.n(13,8,6));
      m.rod(plus(c,[s*.033,0,0]),plus(c,[s*.044,0,0]),.061,P.glass,m.n(12,7,5));
      if(m.fine)m.rod(plus(c,[s*.043,.022,-.019]),plus(c,[s*.048,.022,-.019]),.019,P.glint,6);
    }
    if(m.mid) {
      // Dark ventilated access door, folding ladder and lifebuoy.
      const z=-L*.073;
      const door:V=[s*r*.901,-.028,z];
      m.box(door,[.073,.372,.236],paint,.036);
      m.box(plus(door,[s*.047,.061,0]),[.024,.139,.154],P.glass);
      if(m.fine) {
        for(const d of sides)m.rod(plus(door,[s*.107,-.463,.142*d]),plus(door,[s*.093,.061,.142*d]),.014,P.steel,5);
        for(let l=0;l<4;l++)m.rod(plus(door,[s*.109,-.461+.12*l,-.147]),
          plus(door,[s*.109,-.461+.12*l,.147]),.015,P.worn,5);
        const buoy=plus(door,[0,.126,-.261]);
        m.rod(plus(buoy,[-s*.071,0,0]),plus(buoy,[s*.029,0,0]),.112,P.orange,13);
        m.rod(plus(buoy,[s*.027,0,0]),plus(buoy,[s*.037,0,0]),.069,base,10);
      }
    }
  }
  const pos:V=[0,h*(n===1?.481:n===2?.734:.671),p.canopy];
  const depth=single?.627:modern?.931:.814;
  m.panels([[pos[1]-.31,r*1.613,depth*1.833,.231,pos[2]],
    [pos[1]+.016,r*1.459,depth*1.611,.174,pos[2]]],base);
  cockpit(m,pos,[r*(modern?.873:.818),single?.321:.411,depth],n===1?'touring':n===2?'coupe':'bridge',paint);
  if(n>2) {
    const bow:V=[0,h*.447,L*.398];
    m.rod(plus(bow,[0,-.095,0]),plus(bow,[0,.141,0]),.213,P.ship,m.n(18,10,7));
    if(n>=6)greenhouse(m,plus(bow,[0,.141,0]),[.199,.186,.235],base);
    m.ball(plus(bow,[0,.136,-.022]),[.196,.177,.172],P.sky);
    m.rod(plus(bow,[0,.284,-.014]),plus(bow,[0,.319,-.014]),.107,trim,10);
  }
  if(m.mid) {
    const a=rows.at(-2)![7];
    m.rod(a,plus(a,[0,.081,0]),.037,P.brass,6);
    m.beam(plus(a,[-.061,.072,0]),plus(a,[.061,.072,0]),.041,.039,P.worn);
  }
  m.socket('Cockpit',plus(pos,[0,.19,0]));
  m.socket('Release',[0,-h-.028,.097]);
}

export function patrolBody(m:Sculpt,n:number,packed=false) {
  const p=patrolCut(n);
  hull(m,p);
  const {length:L,tail,plane,tailY,finAt,doubled,base,modern}=p;
  const tall=n===8;
  const dy=tailY+(tall?tail*.697:.027);
  const az=finAt+(tall?-.207:.085);
  if(!packed)m.place([0,dy,az],[0,0,0],()=>wing(m,{
    span:plane,chord:L*.166,rise:modern?.149:.066,sweep:modern?.253:.119,
    color:base,underside:P.bone,style:modern?'taper':'clipped',thickness:.124,
  },false));
  if(!doubled||!packed)for(const s of doubled?sides:[0]){
    const x=s*plane*.418;
    const y=tailY-(doubled?.147:.06);
    m.place([x,y,finAt],[0,0,0],()=>{
      fin(m,[.094,tail,L*(doubled?.138:modern?.216:.171)],modern?6:n,base,P.owner);
    });
    if(m.mid&&!packed){
      const a:V=[x,y+tail-.124,finAt-L*.042];
      const b:V=[0,p.height+.176,-.084*L];
      m.rod(a,b,.006,P.steel,4);
      if(s>=0)m.rod(b,plus(b,[0,-p.height-.23,.121]),.017,P.iron,5);
    }
  }
  m.socket('Tail',[0,dy,az]);
}

function floats(m:Sculpt,p:Boat,s:number) {
  const {n,foil,height,h,r,base,wingZ}=p;
  const integrated=n>=6;
  const u=s*(n<3?.711:.776);
  const a=section(foil,u);
  const x=integrated?r*2.569:a.x;
  const y=integrated?-.437:-h*.635;
  const z=integrated?.146:wingZ+a.z;
  const k=integrated?1.279:n<3?.691:.929;
  if(integrated) {
    const d:V=[x*.337,-.228,z];
    const b:V=[x,-.416,z];
    m.beam(d,b,1.411,.263,P.bone);
    m.beam(plus(d,[0,.111,0]),plus(b,[0,.12,0]),1.231,.116,base);
    const join=section(foil,u*.776);
    for(const dir of sides)m.rod(plus(b,[0,.113,dir*.423]),
      [join.x,height+join.y-.03,wingZ+join.z+dir*.214],.057,P.steel,8);
  } else {
    for(const t of sides) {
      const rail:V=[x,y+.075,z+t*k*.349];
      const mount:V=[x,height+a.y-.036,z+a.c*.247*t];
      m.rod(rail,mount,n<3?.031:.047,P.ship,7);
      if(n>=3) {
        const heel=plus(rail,[-s*.061,0,0]);
        const tie=section(foil,u*.783);
        m.rod(heel,[tie.x,height+tie.y-.047,wingZ+tie.z+tie.c*.25*t],.032,P.steel,7);
      }
      if(m.mid)m.rod(rail,plus(mount,[0,0,-a.c*.493*t]),.009,P.iron,4);
    }
  }
  m.place([x,y,z],[0,0,0],()=>{
    const r=integrated?.216:.171;
    m.panels([[-.876,.091,.077,.022,.03],[-.416,r*1.684,.203,.064],
      [.069,r*2,.278,.091,-.019],[.686,r*1.534,.219,.057,.024],[.844,.066,.094,.026,.098]],P.bone,'z');
    m.panels([[-.819,.079,.031,.011,.081],[-.433,r*1.664,.065,.016,.096],
      [.257,r*1.913,.127,.046,.117],[.691,r*1.431,.079,.026,.134],[.836,.068,.046,.021,.154]],base,'z');
    if(m.mid)m.box([0,.164,.411],[r*1.508,.026,.133],p.trim,.017);
  },k);
}

function power(m:Sculpt,p:Boat,side:number) {
  const {single,height,foil,hub:r,base,trim,wingZ,modern}=p;
  const a=section(foil,side*.347);
  const y=height+a.y+(single?.647:.052),z=wingZ+a.z;
  const f=a.c*(single?.612:.718);
  m.place([a.x,y,z],[0,0,0],()=>{
    m.oval([[-a.c*.494,.069,.08],[-a.c*.291,r*.661,r*.743],
      [0,r*.882,r*.967],[f*.536,r,r],[f*.834,r*.899,r*.925]],base,'z',m.n(18,12,7));
    m.place([0,0,f],[0,0,0],()=>radial(m,r*1.049,base,trim));
    if(single)for(const d of sides) {
      m.rod([d*.247,-.123,.368],[d*.413,-.69,.494],.049,P.ship,8);
      m.rod([d*.213,-.114,-.106],[d*.419,-.693,-.257],.041,P.ship,8);
      if(m.mid)m.rod([d*.247,-.123,.368],[-d*.419,-.693,-.257],.011,P.iron,4);
    }
    const id=side===0?'':side<0?'.L':'.R';
    propeller(m,[0,0,f+.106],single?.681:modern?.926:.792,
      single?2:modern?4:3,single?P.worn:trim,P.ivory,id);
  });
}

export function patrol(m:Sculpt,n:number) {
  const p=patrolCut(n);
  const {foil,length:L,height,wingZ:z,y,base,h,r,tailY,finAt,single}=p;
  m.joint('Airframe',[0,y,0],()=>m.place([0,y,0],[0,0,0],()=>{
    patrolBody(m,n);
    m.place([0,height,z],[0,0,0],()=>wing(m,foil));
    if(single)power(m,p,0);
    if(n===3)m.panels([[h*.243,.474,1.267,.084,z],[height,.386,1.012,.067,z]],P.spruce);
    if(n>=4) {
      m.oval([[-L*.213,.067,.053,h*.629],[-.564,r*.539,.226,h*.657],
        [.086,r*.596,.226,height*.832],[z+.419,r*.403,.161,h*.717]],base,'z');
    }
    for(const s of sides) {
      if(!single) power(m,p,s);
      floats(m,p,s);
      if(n<=5) {
        for(const t of sides){
          const a=section(foil,.298*s);
          const heel:V=[r*.775*s,.043,z+.487*t];
          const high:V=[a.x,height+a.y-.056,z+a.z+t*a.c*.324];
          m.rod(heel,high,.049,P.steel,8);
          m.rod(plus(heel,[0,0,-.214*t]),[r*s*.823,height,z+.449*t],.036,base,7);
          if(m.fine)m.rod(plus(heel,[0,0,-.906*t]),high,.009,P.navy,4);
        }
      }
      m.socket('Tip'+(s<0?'.L':'.R'),[s*foil.span*.5,height+section(foil,1).y,z-foil.sweep]);
    }
    landingGear(m,{track:r*.89,y,main:.447,tail:finAt+.112,mount:-h*.16,aft:tailY-.062,
      radius:n>4?.259:.224,paint:base,fixed:false,side:true});
  }));
}
