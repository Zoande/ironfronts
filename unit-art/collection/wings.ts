import { Sculpt, type V, plus, mix, sides } from './sculpt';
import { P } from './paints';

export interface Wing {
  span:number;
  chord:number;
  rise:number;
  sweep:number;
  thickness:number;
  style:'linen'|'clipped'|'elliptic'|'taper'|'gull'|'gull-taper'|'gull-flat';
  color:number;
  underside:number;
  patch?:number;
  lights?:boolean;
  ribs?:boolean;
}
type Key=[station:number,width:number,offset:number,rise:number];
const shapes:Record<Wing['style'],Key[]>={
  linen:[[0,1,0,0],[.26,1,0,.03],[.84,.968,.69,.809],[.931,.896,.83,.94],[.976,.736,.931,.987],[1,.472,1,1]],
  clipped:[[0,1,0,0],[.287,1,.05,.04],[.876,.782,.74,.77],[.962,.688,.928,.92],[1,.414,1,1]],
  taper:[[0,1,0,0],[.204,.959,.12,.02],[.521,.716,.46,.41],[.919,.437,.846,.927],[.98,.319,.944,.983],[1,.184,1,1]],
  elliptic:[[0,1,0,0],[.218,.972,.091,.013],[.528,.823,.38,.311],[.782,.623,.65,.661],
    [.914,.397,.846,.879],[.976,.201,.943,.969],[1,.054,1,1]],
  gull:[[0,1,0,0],[.168,.976,.06,.37],[.347,.895,.206,1.02],[.55,.829,.453,.934],[.891,.669,.879,.836],
    [.976,.427,.933,.781],[1,.202,1,.723]],
  'gull-taper':[[0,1,0,0],[.198,.968,.146,.551],[.314,.883,.259,1],[.571,.69,.584,.951],
    [.926,.422,.914,.88],[.984,.257,.981,.857],[1,.102,1,.849]],
  'gull-flat':[[0,1,0,0],[.231,1,.129,1],[.688,.876,.47,.984],[.938,.731,.864,.974],
    [.981,.581,.921,.971],[1,.397,1,.97]],
};

export function section(w:Wing,u:number) {
  const shape=shapes[w.style];
  const a=Math.abs(u),i=shape.findIndex(k=>k[0]>=a);
  const end=shape[i<0?shape.length-1:i],start=shape[Math.max(0,i-1)];
  const t=(a-start[0])/Math.max(.000001,end[0]-start[0]);
  const v=(j:number)=>start[j]+(end[j]-start[j])*t;
  return {x:w.span*.5*u,y:v(3)*w.rise,z:-v(2)*w.sweep,c:v(1)*w.chord,h:w.thickness*(.19+.81*v(1))};
}

// The leading edge has a round lip. The trailing edge closes to a small
// radius so that the folded spares can use the same section as the wing.
function point(w:Wing,u:number,t:number,up=true,offset=0):V {
  const {x,y,z,c,h}=section(w,u);
  const f=Math.sqrt(Math.max(0,t*(1-t)))*2;
  const half=h*f*(.25+.39*t);
  return [x,y+f*h*.103+(up?half:-half)+offset,z+c*(t-.5)];
}
function strip(m:Sculpt,w:Wing,a:number,b:number,q:number,p:number,color:number,h=.006) {
  m.face([point(w,a,q,true,h),point(w,a,p,true,h),point(w,b,p,true,h),point(w,b,q,true,h)],color,[0,1,0]);
}

function roundel(m:Sculpt,w:Wing,s:number) {
  const mid=s*.677;
  const c=section(w,mid);
  const r=Math.min(c.c*.273,.073*w.span);
  const a=point(w,mid,.519,true,.013);
  const b=point(w,mid+.014,.519,true,.013);
  const tilt=Math.atan2(b[1]-a[1],b[0]-a[0]);
  m.place(a,[0,0,tilt],()=>{
    for(const [j,color] of [P.navy,P.ivory,P.owner,P.nickel].entries()) {
      const t=[1,.872,.69,.253][j];
      m.rod([0,j*.006-.003,0],[0,j*.006+.006,0],r*t,color,m.n(24,14,7));
    }
  });
}

export function wing(m:Sculpt,w:Wing,marked=true,folded=false) {
  const coords=shapes[w.style].map(k=>k[0]);
  const cuts=m.fine ? [0,.068,.168,.321,.476,.643,.764,.89,.967,1]
    : m.mid ? [0,.168,.431,.703,.913,1] : [0,.232,.669,.95,1];
  const positions=folded?coords:[...coords.slice(1).reverse().map(x=>-x),...coords];
  m.skin(positions.map(u=>[
    ...cuts.map(t=>point(w,u,t)), ...cuts.slice(1,-1).reverse().map(t=>point(w,u,t,false)),
  ]),w.color,true);
  for(const s of sides) {
    if(folded&&s<0)continue;
    for(let i=1;i<coords.length;i++) {
      const a=s*coords[i-1],b=s*coords[i];
      if(!m.far) {
        const last=cuts.length-2;
        for(let l=0;l<=last;l++) {
          const t=cuts[l],p=cuts[l+1];
          if(w.underside!==w.color)
            m.face([point(w,a,t,false,-.004),point(w,a,p,false,-.004),
              point(w,b,p,false,-.004),point(w,b,t,false,-.004)],w.underside,[0,-1,0]);
          if(!marked)continue;
          if(w.patch!==undefined && ((i+(s<0?1:0)+Math.floor(l*.246))%3===0) && i<coords.length-1)
            strip(m,w,a,b,t,p,w.patch,.0047);
          if(i>=coords.length-2)strip(m,w,a,b,t,p,i===coords.length-1?P.iron:P.gold,.008);
          if(i===2 && l===last-1) strip(m,w,a,b,t,p,P.worn,.008);
        }
      }
      if(!m.far && i>1) {
        strip(m,w,a,b,.149,.164,P.iron,.011);
        if(m.fine) strip(m,w,a,b,.758,.766,P.undercoat,.009);
      }
    }
    if(!marked)continue;
    if(w.lights && m.mid) {
      const t=point(w,s*.991,.721,true,.01);
      m.ball(t,[.046,.048,.077],s<0?P.scarlet:P.teal,8,4);
      m.rod(plus(t,[0,0,.045]),plus(t,[0,0,.084]),.032,P.headlamp,6);
    }
    if(m.fine) {
      const segments=w.ribs?16:9;
      for(let j=1;j<segments;j++){
        const a=s*j/segments;
        if(Math.abs(Math.abs(a)-.677)<.106)continue;
        for(let l=0;l<cuts.length-1;l++) {
          const start=point(w,a,cuts[l],true,.007),end=point(w,a,cuts[l+1],true,.007);
          m.rod(start,end,w.ribs?.007:.0045,w.ribs?P.linen:P.steel,4);
        }
      }
      for(const u of [.345,.554,.746,.835]) {
        const at=point(w,s*u,.11,false,-.009);
        m.ball(at,[.037,.041,.191],P.steel,7,3);
      }
    }
    roundel(m,w,s);
  }
}

// Vertical stabilizer with a raked cut line between the fin and rudder.
// Each pair is leading and trailing depth relative to the root.
export function fin(m:Sculpt,size:V,style:number,paint:number,mark:number) {
  const [radius,h,d]=size;
  const swept=style>=4, tip=style>=6, round=style===3||style===5;
  const stations=[
    [0,-.469,.584,1],[.304,-.512,swept?.28:.457,.908],
    [.714,-.535,swept?.021:.233,.707],
    [.848,-.514,tip?-.079:.127,.613],
    [.947,round?-.443:-.516,tip?-.114:.047,.497],
    [1,round?-.367:-.471,tip?-.182:round?-.174:-.032,.276],
  ];
  const section=(i:number,s:number,t:number,delta=0):V=>{
    const [u,a,b,r]=stations[i];
    return [s*(radius*r*(.208+.792*Math.sin(t*Math.PI))+delta),h*u,d*(a+(b-a)*t)];
  };
  const slices=m.fine ? [0,.169,.347,.604,.869,1] : [0,.347,.653,1];
  for(const s of sides){
    for(let i=0;i<stations.length-1;i++) {
      const paintAt=i===4?P.gold:i===3?P.ivory:i===2?mark:paint;
      for(let j=1;j<slices.length;j++){
        const t=slices[j-1],q=slices[j];
        m.face([section(i,s,t),section(i,s,q),section(i+1,s,q),section(i+1,s,t)],paintAt,[s,0,0]);
      }
      if(m.mid)m.beam(section(i,s,.347,.003),section(i+1,s,.347,.003),.011,.013,P.iron);
    }
    if(m.fine) {
      // Vertical rivet line and brass registration tabs on the rudder.
      const rise=mix(section(1,s,.676,.006),section(2,s,.676,.006),.414);
      m.box(rise,[.023,.074,d*.116],P.ivory);
      m.box(plus(rise,[s*.007,0,0]),[.024,.039,d*.059],P.scarlet);
    }
  }
  for(const t of [0,1]) for(let i=0;i<stations.length-1;i++) {
    m.face([section(i,1,t),section(i,-1,t),section(i+1,-1,t),section(i+1,1,t)],paint,[0,0,t*2-1]);
  }
  for(let j=1;j<slices.length;j++)m.face([section(5,-1,slices[j-1]),section(5,-1,slices[j]),
    section(5,1,slices[j]),section(5,1,slices[j-1])],P.gold,[0,1,0]);
}
