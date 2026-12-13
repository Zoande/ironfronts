import type { Airframe, Design } from './catalog';
import { Sculpt, type V, plus, sides } from './sculpt';
import { P } from './paints';
import { cab } from './haulers';
import { fender, runningGear, baggage, studs, tyre } from './coachwork';
import { fighterCut, fighterBody } from './fighters';
import { bomberCut, bomberBody } from './bombers';
import { patrolCut, patrolBody } from './patrol';
import { wing, fin, section, type Wing } from './wings';

const families:Record<Airframe,number>={'light-fighter':0,'medium-bomber':1,'naval-bomber':2,'heavy-bomber':3};
function truckSpec(d:Design) {
  const size=d.family==='airplane-truck' ? 1:families[d.family as Airframe];
  const n=d.level, level=d.family==='medium-bomber'?n*2:n;
  const length=5.766+size*.117+level*.084;
  const w=1.782+size*.097+level*.028;
  const r=.356+level*.007+size*.009;
  const front=length*.5-.169, rear=-length*.5+.163;
  const snub=level>=5||size>1;
  const paint=size===2?P.spruce:level<3?P.green:level<6?P.laurel:P.darkOlive;
  const bonnet=snub?.209:level<3?.799:.559;
  const door=snub?1.352:1.158;
  const axles=level<3&&size<2?[rear+1.228,front-.752]:[rear+.634,rear+.829+2*r,front-(snub?.553:.786)];
  const head=front-bonnet-door-.142;
  const bed=r*2+.317;
  return {size,n,level,length,w,r,front,rear,snub,paint,bonnet,door,axles,head,bed,
    center:(rear+head)*.5,bay:head-rear};
}

type Truck=ReturnType<typeof truckSpec>;

function chassis(m:Sculpt,p:Truck,cargo:()=>void) {
  const {w,r,level,paint,front,rear,bonnet,door,axles,head,bed,center,bay,length}=p;
  const half=w*.492;
  runningGear(m,axles,half,r,.303,paint);
  m.joint('Suspension',[0,bed-.211,0],()=>{
    for(const s of sides) {
      m.box([s*w*.264,r+.139,0],[.151,.227,length-.443],P.iron,.039);
      if(m.mid)for(let q=1;q<axles.length;q++) {
        const a:V=[half*s,r,axles[q]];
        m.rod(a,plus(a,[-s*.251,.234,-.204]),.044,P.steel,7);
      }
    }
    const floor=bed-.053;
    cab(m,{width:w*.891,front,bonnet,paint,door,roof:floor+1.167+.024*level,
      style:level<3?1:level<5?2:level<7?3:4,floor});
    m.box([0,bed-.193,center],[w,.279,bay],P.undercoat,.044);
    m.box([0,bed-.06,center],[w+.143,.117,bay],P.deck,.011);
    m.box([0,bed+.334,head],[w*.984,.697,.128],paint,.046);
    m.box([0,bed+.162,rear],[w+.109,.369,.105],paint,.032);
    m.box([0,bed-.413,rear-.056],[w+.12,.146,.181],P.iron,.029);
    m.box([0,bed-.361,rear-.152],[.357,.16,.021],P.ivory);
    if(m.fine)for(let i=-5;i<=5;i++)
      m.box([w*i*.088,bed,center],[.011,.012,bay],P.varnish);
    for(const s of sides) {
      const x=s*half;
      fender(m,x,r,axles.at(-1)!,r+.074,.434,paint,true);
      for(const wheel of axles) {
        m.beam([s*w*.257,r+.138,wheel],[x,r*2+.111,wheel],.127,.211,P.iron);
        m.rod([s*w*.257,r,wheel],[x,r,wheel],.083,P.steel,7);
      }
      for(const t of sides) m.box([s*w*.292,bed-.31,front-.713+t*.392],[.171,.344,.171],P.undercoat);
      m.box([s*w*.262,bed-.317,front-.067],[.161,.417,.146],P.iron);
      if(axles.length===2)fender(m,x,r,axles[0],r+.062,.387,paint);
      else {
        const k=(axles[0]+axles[1])*.5;
        m.box([x,r*2+.127,k],[.421,.089,4*r+.459],paint,.031);
        for(const t of sides) {
          m.box([x,r*1.567,k+t*(2*r+.191)],[.406,.487,.067],P.iron,.012);
          m.box([x,r*1.231,k+t*(2*r+.20)],[.387,.299,.053],P.tyre,.011);
        }
      }
      m.box([x,bed+.082,center],[.164,.227,bay],paint,.043);
      const side:V=[x,bed-.031,rear-.067];
      m.box(side,[.178,.214,.121],P.iron,.024);
      m.box(plus(side,[0,.034,-.061]),[.133,.118,.068],P.scarlet,.031);
      if(m.mid) {
        m.box([x,bed-.127,head-.672],[.319,.389,.874],paint,.092);
        m.box([x,bed-.143,head+.441],[.339,.099,.882],P.iron,.017);
        m.box([x,bed-.129,head+.459],[.319,.104,.529],P.worn);
        m.box([x,bed+.191,center],[.17,.071,bay+.077],P.worn,.017);
        for(let i=0;i<5;i++){
          const a:V=[x+s*.083,bed+.009,rear+bay*(.039+.228*i)];
          m.box(a,[.073,.443,.071],P.iron,.012);
          m.box(plus(a,[.021*s,.039,0]),[.078,.101,.091],P.brass,.011);
        }
        if(m.fine)studs(m,[x+.087*s,bed+.091,head-.091],[x+.087*s,bed+.091,rear+.091],19,.012);
      }
    }
    if(m.mid) {
      // Spare lies flat under the bed, between the side lockers.
      m.place([0,r+.069,head-.671],[0,0,Math.PI*.5],()=>tyre(m,0,0,0,r,.272,paint));
    }
    m.socket('Bed',[0,bed,center]);
    cargo();
  });
}

function coveredLoad(m:Sculpt,p:Truck) {
  const {w,rear,head,bed}=p;
  const rows=[rear+.097,rear+.419,rear+1.231,head-.816,head-.184];
  const high=[.594,1.304,1.126,1.279,1.068];
  m.panels(rows.map((z,i)=>[z,w*(i===0?.523:.827),high[i],.188,bed+high[i]*.5+.032]),P.canvas,'z');
  for(const i of [1,2,3]) {
    const z=rows[i],height=high[i];
    m.box([0,bed+height+.037,z],[w*.709,.047,.061],P.belt);
    for(const s of sides) {
      m.beam([s*w*.399,bed+.243,z],[s*w*.334,bed+height+.041,z],.047,.062,P.belt);
      m.box([s*w*.408,bed+.399,z],[.026,.091,.092],P.worn);
    }
  }
}

function straps(m:Sculpt,w:Wing,k:number,x:number,y:number,front:number,s:number,bed:number,stacked:boolean) {
  for(const t of [.112,.453,.856]) {
    const a=section(w,t);
    const center=Math.abs(x)+k*a.y;
    const spread=k*a.h*.567;
    const outer=s*(center+spread+.009);
    const inner=s*(center-spread-(stacked?.21:.041));
    const top=y-s*k*a.z+a.c*k*.5+.026;
    const high=top-Math.min(.081,spread*.771);
    const z=front-k*a.x;
    const left:V=[outer,bed+.052,z],right:V=[inner,bed+.052,z];
    const loop:V[]=[left,[outer,high,z],[s*center,top,z],[s*(center-spread),top-.009,z],[inner,high,z],right];
    for(let i=1;i<loop.length;i++)m.beam(loop[i-1],loop[i],.046,.043,P.belt);
    if(m.mid) m.box(plus(left,[0,.221,0]),[.086,.092,.084],P.brass,.011);
    const h=y-s*k*a.z-a.c*k*.5-bed+.047;
    if(h>.035)m.box([s*center,bed+h*.5,z],[spread*2+.083,h,.167],P.deck,.021);
  }
}

function stowed(m:Sculpt,truck:Truck,family:Airframe) {
  const {size,n,w,bay,bed,center,head,rear}=truck;
  const fighter=family==='light-fighter',boat=family==='naval-bomber',heavy=family==='heavy-bomber';
  const p=fighter?fighterCut(n):boat?patrolCut(n):bomberCut(n,heavy);
  const doubled='doubled' in p&&p.doubled;
  const {foil,length,h,r}=p;
  // A consistent horizontal compression within each cargo class keeps even
  // the largest load inside the campaign's convoy well and lane width.
  const k=Math.min((bay-.374)/(length*1.061),fighter?.813:boat?.649:heavy?.613:.71);
  const y=bed+.203+k*h;
  const z=center+.073;
  m.socket('Cradle',[0,y,z]);
  m.place([0,y,z],[0,0,0],()=>{
    if(fighter)fighterBody(m,n,true);
    else if(boat)patrolBody(m,n,true);
    else bomberBody(m,n,heavy,true);
  },k);
  // Matched timber cradles either side of the centreline and canvas lashings.
  for(const t of [-.29,.156]) {
    const aft=t<0;
    const dz=z+length*k*t;
    const floor=bed+.017;
    const middle=y+k*(aft?p.tailY*.696:0);
    const width=k*r*(aft?.534:.997);
    const radius=k*h*(aft?.587:1.021);
    const high=middle-radius+.031;
    m.box([0,(floor+high)*.5,dz],[w*.702,high-floor,.188],P.deck,.016);
    for(const s of sides) {
      const start:V=[s*width*1.251,floor,dz];
      const end:V=[s*width*.947,middle-.011,dz];
      m.beam(start,end,.089,.161,P.varnish);
      if(!m.far) {
        const points=[start,plus(end,[s*.017,.013,0])];
        for(let i=1;i<=5;i++){
          const a=i/5*Math.PI*.5;
          points.push([s*(width+.027)*Math.cos(a),middle+(radius+.031)*Math.sin(a),dz]);
        }
        for(let i=1;i<points.length;i++)m.beam(points[i-1],points[i],.069,.041,P.belt);
      }
    }
  }
  for(const s of sides) {
    // Removed outer panels stand in racks. The same sections and roundels
    // are used on the complete wing. Fold the dip and sweep into the rack.
    const panel={...foil,rise:foil.rise*.217,sweep:foil.sweep*.326,lights:false};
    const front=head-.153;
    const x=s*(w*.363);
    const y=bed+panel.chord*k*.54+.096;
    m.place([x,y,front],[s*Math.PI*.5,Math.PI*.5,0],()=>wing(m,panel,true,true),k);
    if(fighter&&n<=2) {
      m.place([x*.768,y-.033,front-.164],[s*Math.PI*.5,Math.PI*.5,0],()=>wing(m,panel,false,true),k*.871);
    }
    straps(m,panel,k,x,y,front,s,bed,fighter&&n<=2);
    const end=front-foil.span*.5*k;
    const free=end-rear-.193;
    if(doubled) {
      const tail=rear+.627;
      m.place([s*w*.204,bed+.123,tail],[0,-s*.104,-s*.154],()=>{
        fin(m,[.117,p.tail,length*.145],n,p.base,P.owner);
      },k);
      m.box([s*w*.217,bed+.112,tail],[.236,.176,.719],P.teak,.021);
    } else if(free>.263) {
      baggage(m,[x*.964,bed+.236,rear+.134+free*.5],[.311,.41,free*.891],size<2?P.ochre:P.petrol);
    }
    if(m.mid) {
      const px=x+s*.163;
      for(const q of [.073,.361,.823]){
        const dz=front-foil.span*.5*k*q;
        m.box([px,bed+.344,dz],[.078,.654,.078],P.deck,.009);
        m.box([px,bed+.66,dz],[.086,.061,.091],P.steel);
      }
    }
  }
}

export function cargoTruck(m:Sculpt,d:Design) {
  const truck=truckSpec(d);
  chassis(m,truck,()=>{
    if(d.family==='airplane-truck') coveredLoad(m,truck);
    else stowed(m,truck,d.family as Airframe);
  });
}
