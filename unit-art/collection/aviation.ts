import { Sculpt, type V, plus, mix, sides, TAU, type Slice } from './sculpt';
import { P } from './paints';

export function cockpit(m:Sculpt,pos:V,size:V,style:'open'|'touring'|'coupe'|'bubble'|'bridge'|'glass',paint:number,pilot=true) {
  const [w,h,d]=size;
  m.place(pos,[0,0,0],()=>{
    const bubble=style==='bubble',long=style==='glass'||style==='bridge';
    if(style==='open') {
      m.oval([[-.21,w*.79,d*.91],[.036,w,d],[.081,w*.997,d*.997],[.111,w*.87,d*.959]],P.boot,'y');
      m.oval([[.099,w*.815,d*.919],[.119,w*.793,d*.902]],P.soot,'y');
      if(pilot) {
        m.ball([0,.121,-.091],[.196,.107,.116],P.hide);
        m.ball([0,.231,-.101],[.136,.16,.148],P.boot);
        m.ball([0,.197,-.024],[.093,.096,.091],P.skin);
        m.rod([0,.088,-.078],[0,.161,-.069],.113,P.linen,10);
        if(m.mid)for(const s of sides) {
          m.ball([s*.127,.225,-.113],[.037,.078,.075],P.hide);
          m.ball([s*.061,.254,.052],[.066,.051,.035],P.worn);
          m.ball([s*.062,.256,.068],[.053,.038,.029],P.sky);
          m.box([s*.052,.164,.042],[.054,.031,.059],P.belt);
        }
      }
    }
    const rows=style==='open' ? [[.517,.566,.209],[.666,.818,.861],[.856,.707,.667],[.983,.294,.21]]
      :bubble?[[-1,.1,.047],[-.747,.677,.591],[-.334,.977,.937],[.137,1,1],[.617,.876,.823],[.939,.442,.344],[1,.152,.093]]
      :style==='touring'?[[-1,.39,.33],[-.656,.861,.948],[.309,1,1],[.547,.94,.901],[1,.612,.112]]
      :long?[[-1,.543,.232],[-.681,.851,.827],[-.062,1,.987],[.3,.93,1],[.617,.796,.936],[.922,.671,.391],[1,.303,.161]]
      :[[-1,.581,.061],[-.418,.942,.951],[.03,1,1],[.522,.947,.938],[.791,.87,.641],[1,.531,.119]];
    const count=m.n(12,8,4);
    const panel=(i:number,j:number):V=>{
      const [u,a,b]=rows[i];
      const phi=Math.PI*j/count;
      return [w*a*Math.cos(phi),h*b*Math.sin(phi),d*u];
    };
    for(let i=1;i<rows.length;i++)for(let j=1;j<=count;j++) {
      const col=j===Math.ceil(count*.4)?P.glint:j<=count*.25||j>=count*.83?P.glass:P.sky;
      const out:V=[Math.cos((j-.5)*Math.PI/count),.572,0];
      m.face([panel(i-1,j),panel(i-1,j-1),panel(i,j-1),panel(i,j)],col,out);
    }
    for(const i of [0,rows.length-1]){
      m.face(Array.from({length:count+1},(_,j)=>panel(i,j)),P.glass,[0,0,i===0?-1:1]);
    }
    for(const s of [0,count])for(let i=1;i<rows.length;i++){
      const a=panel(i-1,s),b=panel(i,s);
      m.beam(a,b,.055,.065,paint);
      m.face([a,b,plus(b,[0,-.191,0]),plus(a,[0,-.191,0])],paint,[s===0?1:-1,0,0]);
    }
    if(!m.mid)return;
    const frame=bubble?P.steel:paint;
    for(let i=1;i<rows.length-1;i++){
      if(bubble&&i!==4 || !long&&i===2 && !bubble)continue;
      for(let j=1;j<=count;j++)m.rod(panel(i,j-1),panel(i,j),.016,frame,5);
    }
    if(!bubble)for(let i=1;i<rows.length;i++){
      for(const j of [count*.25,count*.75])m.rod(panel(i-1,j),panel(i,j),.012,frame,4);
    }
  });
}

export function radial(m:Sculpt,r:number,paint:number,trim:number) {
  const n=m.n(28,16,8);
  const a=(u:number,y:number):V=>[0,y,u*r];
  m.oval([[-1.533*r,r*.78,r*.78],[-.943*r,r*.995,r*.993],
    [-.169*r,r,r],[-.094*r,r*.92,r*.92]],paint,'z',n);
  m.rod(a(-.277,0),a(-.111,0),r*1.012,trim,n,r*.986);
  m.rod(a(-.113,0),a(-.075,0),r*.896,P.iron,n,r*.842);
  m.rod(a(-.074,0),a(-.049,0),r*.726,P.soot,n);
  m.rod(a(-.141,0),a(.138,0),r*.34,P.steel,n);
  if(m.mid)for(let i=0;i<9;i++){
    m.place([0,0,-.032*r],[0,0,i*TAU/9],()=>{
      m.rod(a(0,r*.283),a(0,r*.756),r*.121,P.steel,6);
      if(m.fine)for(const s of sides) {
        m.rod([s*.117*r,.39*r,.124*r],[s*.036*r,.759*r,.112*r],r*.026,P.worn,5);
        m.rod(a(-1.408,r*.893),a(-.884,r*1.044),.015,P.iron,5);
      }
    });
  }
}

export function propeller(m:Sculpt,p:V,r:number,blades:number,spinner:number,mark:number,id:string) {
  m.place(p,[0,0,0],()=>{
    m.socket('Hub'+id,[0,0,0]);
    m.rod([0,0,-r*.258],[0,0,0],r*.107,P.iron,10);
    m.joint('Propeller'+id,[0,0,0],()=>{
      const rows:Slice[]=[
        [-.085*r,r*.153,r*.153],[.043*r,r*.163,r*.163],[.136*r,r*.118,r*.118],
        [.221*r,r*.057,r*.057],[.25*r,r*.027,r*.027],
      ];
      m.oval(rows,spinner,'z');
      if(m.mid)m.rod([0,0,.074*r],[0,0,.102*r],r*.154,mark,14,r*.139);
      for(let i=0;i<blades;i++)m.place([0,0,0],[0,0,i*TAU/blades+.526],()=>{
        const sections=[[.076,.042,0,.661],[.387,.083,-.013,.435],[.716,.078,-.061,.207],
          [.891,.066,-.079,.144],[.983,.041,-.097,.088],[1,.009,-.092,.043]];
        m.skin(sections.map(([u,width,shift,beta])=>Array.from({length:m.n(9,6,4)},(_,j):V=>{
          const angle=TAU*j/m.n(9,6,4);
          const x=Math.cos(angle)*width,z=-Math.sin(angle)*.016;
          return [r*(shift+x*Math.cos(beta)-z*Math.sin(beta)),r*u,r*(z*Math.cos(beta)+x*Math.sin(beta))];
        })),[P.iron,P.soot,P.soot,P.gold,P.gold]);
      });
    });
  });
}

type Gear={track:number; main:number; tail:number; y:number; mount:number; aft:number;
  radius:number; paint:number; fixed:boolean; pitch?:number; spat?:boolean; side?:boolean};
export function landingGear(m:Sculpt,g:Gear) {
  const {track,main,tail,y,mount,aft,radius:r,paint,fixed,spat,side}=g;
  const angle=g.pitch??0;
  const bearing=(x:number,y:number,z:number):V=>[x,y*Math.cos(angle)+z*Math.sin(angle),z*Math.cos(angle)-y*Math.sin(angle)];
  const wheel=(p:V,r:number,both:boolean)=>{
    const rim=m.n(20,12,8);
    const at=(u:number)=>plus(p,[u*r,0,0]);
    m.rod(at(-.267),at(.267),r,P.tyre,rim);
    if(m.mid) for(const s of sides){
      m.rod(at(.246*s),at(.341*s),r*.942,P.soot,rim,r*.773);
      m.rod(at(.34*s),at(.366*s),r*.608,P.steel,rim,r*.497);
      m.rod(at(.351*s),at(.419*s),r*.331,paint,9);
      if(both&&m.fine)m.rod(at(.37*s),at(.457*s),r*.145,P.worn,7);
    }
  };
  for(const s of sides) {
    const name=s<0?'.L':'.R';
    const pivot=bearing(s*track,mount,main);
    const hub:V=[s*(track+r*.229),-y+r,main+.069];
    m.socket('Wheel'+name,[hub[0],-y,hub[2]]);
    m.joint((fixed?'Spat':side?'Gear.Fold':'Gear')+name,pivot,()=>{
      m.rod(pivot,hub,r*.181,P.steel,8);
      m.rod(mix(pivot,hub,.22),mix(pivot,hub,.64),r*.231,paint,8);
      if(fixed || side) {
        const second=plus(pivot,[-s*.251,-.036,-.338]);
        m.rod(second,hub,r*.113,P.navy,6);
        if(m.mid)m.rod(plus(pivot,[-s*track*.81,0,.186]),hub,r*.079,P.worn,6);
      } else {
        const p=plus(pivot,[s*r*.457,0,0]);
        const bottom=plus(hub,[s*r*.457,.014,-.021]);
        m.beam(p,bottom,r*.194,r*1.52,paint);
        if(m.fine)m.rod(plus(pivot,[0,0,-.172]),mix(pivot,hub,.663),.019,P.steel,5);
      }
      wheel(hub,r,true);
      if(spat)m.place(plus(hub,[0,.073,-.058]),[0,0,0],()=>{
        m.oval([[-.494,.044,.043,.037],[-.096,.158,.181],[.152,.136,.181],[.254,.064,.071]],paint,'z');
      });
    });
  }
  const pivot=bearing(0,aft,tail);
  const tr=r*.563;
  const hub:V=[0,-y+tr,pivot[2]-.123];
  m.socket('Wheel.Tail',[0,-y,hub[2]]);
  m.joint((fixed?'Spat':'Gear')+'.Tail',pivot,()=>{
    m.rod(pivot,hub,tr*.284,P.iron,7);
    if(m.mid)for(const s of sides)m.beam(mix(pivot,hub,.63),plus(hub,[s*tr*.501,0,0]),.038,.033,P.steel);
    if(side && !fixed && !angle)for(const d of sides) {
      const base=plus(pivot,[d*.076,-.023,.337]);
      m.rod(base,mix(pivot,hub,.762),.027,P.steel,6);
      if(m.mid)m.rod(mix(base,hub,.139),mix(pivot,hub,.249),.019,P.steel,5);
    }
    wheel(hub,tr,false);
  });
}
