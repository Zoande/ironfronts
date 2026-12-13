import { Sculpt, type V, plus, sides } from './sculpt';
import { P } from './paints';
import { blanket, baggage } from './coachwork';
import { type Dress, portrait } from './portraits';
import { type Side, pelvis, neck, hip, foot, knee, shoulder, hold, tilt,
  elbow, hand, palm, sideName } from './anatomy';
import { boot, calf, thigh, tunic, gloves, sleeve } from './uniform';

const line:Dress[]=[
  {cover:'cap',coat:P.green,trousers:P.cloth,trim:P.darkOlive,leather:P.bootEdge,brim:P.green,beard:P.hair,greatcoat:true},
  {cover:'field',coat:P.green,trousers:P.cloth,trim:P.darkOlive,leather:P.bootEdge,brim:P.moss,greatcoat:true},
  {cover:'brim',coat:P.moss,trousers:P.cloth,trim:P.green,leather:P.bootEdge,brim:P.green,greatcoat:true,leggings:P.web},
  {cover:'steel',coat:P.moss,trousers:P.undercoat,trim:P.darkOlive,leather:P.belt,brim:P.darkOlive,leggings:P.web},
  {cover:'deep',coat:P.laurel,trousers:P.darkOlive,trim:P.green,leather:P.belt,brim:P.laurel,leggings:P.cloth,beard:P.brows},
  {cover:'net',coat:P.cloth,trousers:P.darkOlive,trim:P.laurel,leather:P.boot,brim:P.wool,leggings:P.cloth,bulky:true,gloves:true},
  {cover:'liner',coat:P.laurel,trousers:P.cloth,trim:P.darkOlive,leather:P.boot,brim:P.sage,bulky:true,gloves:true,scarf:P.web},
];
const local:Dress[]=[
  {cover:'cap',coat:P.linen,trousers:P.denim,trim:P.rust,leather:P.bootEdge,brim:P.denim,rolled:true},
  {cover:'beret',coat:P.earth,trousers:P.denim,trim:P.bootEdge,leather:P.boot,brim:P.plaid,beard:P.brows},
  {cover:'watch',coat:P.wool,trousers:P.earth,trim:P.denim,leather:P.belt,brim:P.plaid,scarf:P.plaid,bulky:true},
  {cover:'canvas',coat:P.denim,trousers:P.undercoat,trim:P.navy,leather:P.belt,brim:P.cloth,scarf:P.plaid,beard:P.hair,gloves:true,greatcoat:true},
];

function beltKit(m:Sculpt,d:Dress,level:number,militia:boolean) {
  const full=!militia && level>3;
  const bag=full?P.web:d.leather;
  const count=militia?(level>2?2:1):full?3:2;
  for(const s of sides) {
    if(militia && s>0 && level===1) continue;
    for(let i=0;i<count;i++) {
      const t=(.453+i*.387)*s;
      m.place([Math.sin(t)*.235,1.066,Math.cos(t)*.169],[0,t,0],()=>{
        m.box([0,0,0],[.083,.112,.067],bag,.013);
        if(m.mid) {
          m.box([0,.034,.027],[.087,.041,.039],d.leather,.008);
          if(m.fine) m.rod([0,.022,.043],[0,.022,.052],.008,P.brass,6);
        }
      });
    }
  }
  if(militia && level===1) return;
  if(militia||level<=2) {
    m.beam([.164,1.465,.074],[.001,1.217,.186],.054,.031,P.belt);
    m.beam([.001,1.217,.186],[-.219,1.025,.092],.063,.028,P.belt);
    m.beam([.165,1.462,.061],[.165,1.435,-.07],.069,.043,P.belt);
    m.place([-.253,.969,.036],[.142,-1.218,.041],()=>{
      baggage(m,[0,0,0],[.263,.239,.123],P.web,P.crease);
      if(m.mid) {
        m.box([0,.049,.051],[.254,.124,.063],d.leather,.018);
        m.box([0,-.013,.079],[.066,.034,.019],P.worn);
      }
    });
  } else {
    for(const s of sides) {
      const x=s*(d.bulky?.174:.153);
      const strap=level===3?P.belt:P.web;
      const a:V=[x,1.442,-.087],b:V=[x,1.484,.044],c:V=[x*.893,1.347,.147],e:V=[s*.096,1.106,.151];
      m.beam(a,b,.055,.034,strap);
      m.beam(b,c,.051,.035,strap);
      m.beam(c,e,.046,.032,strap);
      if(m.mid) {
        m.box(plus(c,[0,0,.019]),[.058,.039,.023],P.worn);
        m.box(plus(c,[0,0,.027]),[.036,.016,.017],P.crease);
      }
    }
  }
  if(!militia||level===4) {
    m.oval([[.88,.059,.047,-.099,.203],[.909,.079,.059,-.099,.203],
      [1.029,.073,.059,-.099,.203],[1.069,.027,.031,-.099,.203]],P.green,'y',m.n(13,8,5));
    if(m.mid) {
      m.rod([.203,1.063,-.099],[.203,1.098,-.099],.03,P.iron,8);
      m.box([.203,.981,-.098],[.163,.041,.121],P.belt,.009);
    }
  }
}

function kit(m:Sculpt,d:Dress,l:number,local:boolean) {
  if(l===1 || local && l===2) return;
  m.joint('Pack',[0,1.38,-.125],()=>{
    if(l===2) {
      blanket(m,[-.288,1.457,-.174],[.267,1.473,-.163],.101,P.wool);
      blanket(m,[-.263,1.453,-.176],[-.276,1.309,.14],.087,P.wool);
      return;
    }
    const radio=!local&&l===7;
    const high=!local&&(l===3||l===4);
    const wide=!local&&l===5;
    const h=high?.442:radio?.509:wide?.248:.339;
    const width=local?.322:radio?.311:wide?.457:.391;
    const z=radio?-.247:-.225;
    const base=high?1.048:.989;
    const top=base+h;
    const color=radio?P.darkOlive:local?P.earth:l===3?P.web:l===4?P.wool:P.green;
    const depth=radio?.273:.226;
    baggage(m,[0,base+h*.5,z],[width,h,depth],color,radio?P.iron:d.leather);
    if(radio){
      m.box([0,top-.009,z],[width*1.03,.058,depth*1.02],P.iron,.022);
      for(const s of sides) {
        m.rod([s*.102,top,z],[s*.102,top+.068,z],.034,P.steel,8);
        if(m.mid) for(let j=0;j<5;j++)m.box([s*.091,base+.075+j*.042,z-depth*.5],[.099,.014,.026],P.iron);
      }
      m.joint('Aerial',[.102,top+.048,z],()=>{
        m.rod([.102,top+.044,z],[.134,top+.583,z-.104],m.far?.012:.008,P.iron,m.n(7,5,4),.004);
        if(m.mid) m.rod([.102,top+.041,z],[.109,top+.132,z-.014],.014,P.belt,7);
      });
      if(m.mid) {
        m.box([0,base+.362,z-.142],[.232,.119,.024],P.steel,.012);
        m.box([-.037,base+.367,z-.164],[.111,.047,.021],P.glass);
        m.rod([.071,base+.367,z-.14],[.071,base+.367,z-.187],.029,P.iron,9);
      }
    } else {
      m.box([0,top-.068,z-depth*.493],[width*.982,.146,.039],color,.018);
      if(l===3||l===6||local) blanket(m,[-.258,top+.067,z],[.253,top+.091,z],.092,local?P.web:P.canvas);
      else blanket(m,[-.243,base-.024,z-.027],[.243,base-.024,z-.027],.086,P.cloth);
      if(m.mid) {
        for(const s of sides) {
          const x=s*width*.322;
          m.box([x,top-.091,z-.139],[.027,.179,.023],d.leather,.004);
          m.box([x,top-.113,z-.151],[.045,.031,.011],P.worn);
        }
      }
    }
  });
}

/** Stylized field prop held in both hands. The event origin, carried
 * object and fingers move as one, with elbows solved to the grip. */
function carried(m:Sculpt,d:Dress,l:number,militia:boolean) {
  const extent=militia?.87-l*.031:.849-l*.033;
  const finish=l<=3?P.hide:P.belt;
  const short=!militia&&l>5;
  m.joint('Grip',hold,()=>{
    m.place(hold,tilt,()=>{
      m.panels([[-.296,.057,.127,.019,-.046],[-.189,.048,.083,.012,-.037],
        [-.038,.042,.053,.012,-.016],[.087,.056,.073,.011,0],[.418,.043,.058,.012,.008],
        [extent-.147,.033,.036,.01,.018]],short?P.undercoat:finish,'z');
      m.box([0,.028,.133],[.049,.039,.248],P.iron,.004);
      m.rod([0,.033,.211],[0,.033,extent],.018,P.iron,m.n(10,6,5));
      if(short||l===5) m.beam([0,0,.13],[0,-.138,.118],.047,.062,P.steel);
      if(m.mid) {
        m.rod([0,.033,extent-.069],[0,.033,extent-.002],.022,P.steel,8);
        m.box([0,.003,extent-.191],[.047,.083,.018],P.iron);
        m.box([0,-.042,-.293],[.059,.124,.022],P.iron);
        if(m.fine&&!short) {
          m.beam([0,-.079,-.253],[0,-.172,.142],.016,.009,P.bootEdge);
          m.beam([0,-.172,.142],[0,-.012,extent-.196],.016,.009,P.bootEdge);
        }
      }
      m.joint('Muzzle',[0,.033,extent]);
      for(const s of sides) m.place(palm(s),[0,0,0],()=>gloves(m,d,s));
    });
  });
}

function leg(m:Sculpt,s:Side,d:Dress,cargo:boolean) {
  const a=hip(s),c=foot(s),b=knee(a,c,s);
  const suffix=sideName(s);
  m.joint('Thigh'+suffix,a,()=>{
    thigh(m,a,b,d,cargo);
    m.joint('Calf'+suffix,b,()=>{
      calf(m,b,c,d);
      m.joint('Boot'+suffix,c,()=>m.place(c,[0,s*.081,0],()=>boot(m,d)));
    });
  });
}

export function infantry(m:Sculpt,l:number,militia=false) {
  const d=(militia?local:line)[l-1];
  m.stride=(militia?1.139:1.221)+l*.012;
  for(const s of sides) leg(m,s,d,!militia&&l>=4);
  m.joint('Body',pelvis,()=>{
    tunic(m,d,militia,l);
    beltKit(m,d,l,militia);
    kit(m,d,l,militia);
    m.joint('Head',neck,()=>m.place(neck,[0,0,0],()=>portrait(m,d)));
    for(const s of sides) {
      const a=shoulder(s),c=hand(s),b=elbow(a,c,s);
      const suffix=sideName(s);
      m.joint('Arm'+suffix,a,()=>{
        sleeve(m,a,b,c,d,true,!militia);
        m.joint('Forearm'+suffix,b,()=>sleeve(m,a,b,c,d,false,!militia));
      });
    }
    carried(m,d,l,militia);
  });
}
