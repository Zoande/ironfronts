import { Sculpt, type V, plus, sides, TAU, mix } from './sculpt';
import { P } from './paints';
import { baggage, blanket, fender, runningGear, studs } from './coachwork';
import { tug, trainStand, trainDrive, towDrive, towStand } from './haulers';
import { porter } from './workers';

type Frame=[radius:number, tread:number, half:number, span:number, runner:number, bed:number, axis:number, crown:number];
// Different wheelbase, stance and crew platforms at each refit.
const field:Frame[]=[
  [.435,.132,.737,.0,1.441,.489,1.032,2.104],
  [.475,.184,.814,.0,1.539,.518,1.098,2.237],
  [.553,.231,.902,.0,1.724,.591,1.167,2.603],
  [.598,.273,.997,.0,1.776,.536,1.272,2.733],
  [.461,.259,1.071,1.563,2.043,.577,1.328,2.986],
  [.439,.295,1.098,1.816,1.937,.621,1.235,2.779],
];
const sky:Frame[]=[
  [.349,.137,.693,0,1.087,.391,.987,1.21],
  [.386,.174,.824,0,1.189,.433,1.052,1.441],
  [.403,.21,.913,1.496,1.663,.478,1.103,1.633],
  [.447,.226,.986,1.69,1.715,.503,1.385,1.947],
  [.473,.265,1.069,1.834,1.942,.546,1.413,2.075],
  [.439,.295,1.144,2.016,2.007,.587,1.471,2.204],
];

export function carriage(m:Sculpt,level:number,air=false) {
  const shape=(air?sky:field)[level-1];
  const [radius,tread,half,span,runner,bed,axis]=shape;
  const towed=level===6;
  const paint=air?level>=4?P.spruce:P.cadet:level<=2?P.moss:P.green;
  const start:V=towed?trainStand:[0,0,0];
  const points=span ? [-span*.5,span*.5]:[0];
  m.joint('Carriage',start,()=>m.place(start,[0,0,0],()=>{
    runningGear(m,points,half,radius,tread,paint,level===1 || (!air&&level===2));
    m.box([0,bed-.063,0],[half*1.496,.148,span+1.061],P.undercoat,.03);
    for(const s of sides) {
      const x=half*s;
      m.box([x*.548,bed-.173,-.22],[.141,.186,span+1.186],P.iron,.022);
      if(level>1) for(const z of points) {
        if(air || level>3)fender(m,x,radius,z,radius+.013,tread+.082,paint,level===6);
        if(m.mid) m.beam([x*.457,bed-.249,z-.31],[x*.641,bed-.042,z+.275],.082,.071,P.steel);
      }
    }
    const bar=air?level>=2:level>=4;
    if(bar) {
      const end=span*.5+(air?.532:.416);
      const side=half-.189;
      m.panels([[bed-.09,2*side,runner+end,.123,(end-runner)*.5],
        [bed+.031,2*side,runner+end,.198,(end-runner)*.5]],paint);
      if(m.mid) for(let j=0;j<7;j++) m.box([side*(j-3)*.258,bed+.037,(end-runner)*.5],
        [side*.229,.021,runner+end-.166],air?P.steel:P.belt);
      if(level>=4) for(const s of sides) {
        const x=s*side*.769;
        if(!towed) baggage(m,[x,bed+.226,-.317],[.348,.332,.754],P.web,P.boot);
        m.box([x,bed+.139,end-.343],[.337,.197,.49],paint,.027);
        if(m.mid) {
          m.box([x,bed+.24,end-.347],[.359,.038,.513],P.undercoat,.011);
          m.box([x,bed+.187,end-.086],[.081,.067,.028],P.worn);
        }
      }
    }
    if(!air) fieldWings(m,level,shape,paint);
    else gallery(m,level,shape,paint);
    platformTeam(m,air,level,shape,paint);
    if(towed) {
      const p:V=[0,.542,1.104];
      m.joint('Drawbar',p,()=>{
        for(const s of sides) m.beam([s*.457,.526,.967],[0,.546,1.718],.084,.078,P.iron);
        m.rod([0,.508,1.769],[0,.558,1.769],.123,P.worn,9);
        if(m.mid) m.rod([0,.555,1.769],[0,.567,1.769],.063,P.soot,9);
      });
    }
    m.rod([0,bed+.02,0],[0,axis-.092,0],half*.328,P.iron,m.n(13,9,5),.227);
    m.joint('Turret',[0,axis,0],()=>{
      m.rod([0,bed+.107,0],[0,bed+.221,0],half*.62,P.darkOlive,m.n(17,11,7),half*.564);
      if(air)skyline(m,level,shape,paint);
      else fieldProfile(m,level,shape,paint);
    });
  }));
  if(towed) {
    tug(m,air,radius);
    // Keep the travel contacts explicit for animation and berth tests.
    m.socket('Drawbar',plus(trainDrive,[0,.542,1.769]));
    m.socket('Hitch',plus(towDrive,[0,.542,-1.746]));
    m.socket('HaulerStand',towStand);
  }
}

function platformTeam(m:Sculpt,air:boolean,n:number,shape:Frame,paint:number) {
  const [,,width,,runner,bed]=shape;
  const seated=n===6;
  for(const s of sides) {
    if(n===1 && s>0) continue;
    const x=(seated?.479:n===1?.017:width*.621)*s;
    const at:V=[x,seated?bed+.094:0,seated?-runner+.33:-runner-.665];
    const uniform=air&&n>2?3:n<=2?0:n<=4?1:2;
    porter(m,s,at,uniform,seated);
    const z=at[2]+.783;
    m.box([x,seated?bed+.119:.558,z],[.566,.113,.191],paint,.026);
    m.beam([x,seated?bed+.114:.547,z-.077],[x*.711,bed-.042,-.482],.154,.159,paint);
    if(seated) {
      m.box([x,bed+.059,at[2]+.11],[.672,.113,.772],P.steel);
      m.box([x,bed+.081,at[2]+.454],[.652,.052,.295],P.iron);
      if(m.mid) {
        const a:V=[x+s*.307,bed+.231,at[2]-.129];
        const e=plus(a,[0,0,.822]);
        m.rod(a,e,.032,P.worn,7);
        for(const p of [a,e])m.rod(p,plus(p,[0,-.213,0]),.038,P.iron,6);
      }
    }
  }
}

function fieldWings(m:Sculpt,n:number,shape:Frame,paint:number) {
  const [,,w,,runner,bed]=shape;
  if(n<=2) {
    m.panels([[-runner,.226,.217,.039,.216],[-runner+.482,.279,.247,.048,.314],
      [-.197,.481,.337,.061,bed-.015],[.29,.548,.181,.036,bed]],paint,'z');
    m.box([0,.141,-runner],[.463,.213,.252],P.undercoat,.023);
    if(n===2) m.box([0,.594,-runner+.092],[1.166,.149,.227],paint,.031);
  } else {
    for(const s of sides) {
      const near:V=[s*w*.49,bed-.033,-.316];
      const hand:V=[s*w*.701,bed*.875,-runner+.322];
      m.beam(near,hand,.235,.161,paint);
      m.beam(hand,plus(hand,[0,-.158,-.443]),.163,.126,P.darkOlive);
      if(m.mid) {
        m.beam(plus(near,[0,.096,0]),plus(hand,[0,.08,0]),.076,.042,P.steel);
        m.rod([s*w*.37,bed-.034,-.251],[s*w*.68,bed-.034,-.251],.15,P.iron,10);
      }
      if(n===3) {
        m.beam([s*w*.501,bed,.011],[s*w*.852,.738,-.487],.097,.083,P.darkOlive);
        m.box([s*w*.794,.724,-.661],[.411,.147,.418],P.belt,.038);
      }
    }
  }
  if(m.mid && n>=2 && n!==6) {
    const z=-runner+.629;
    m.box([0,bed+.138,z],[.681,.214,.377],P.darkOlive,.039);
    blanket(m,[-.316,bed+.361,z],[.335,bed+.361,z],.119,n===4?P.web:P.canvas);
  }
}

function fieldProfile(m:Sculpt,n:number,shape:Frame,paint:number) {
  const [,,w,,,bed,y,len]=shape;
  const finish=n>=5?P.darkOlive:paint;
  const narrow=n===1, swept=n===4 || n===6;
  const side=w*(narrow?.761:n===2?1.12:.945);
  const height=narrow?.443:n===2?.699:n===3?.658:n===4?.587:n===5?.811:.531;
  // Folded, faceted cheek plates with a dipped central outline.
  for(const k of sides) {
    const outer=side*k;
    const x=side*.51*k;
    const lower=y-(narrow?.237:.354);
    const top=y+height;
    const taper=swept?.211:.076;
    m.panels([[lower,side*.811,.106,.019,.526,x],[y-.044,side*.933,.138,.027,.497,x],
      [top-.173,side*.911,.122,.025,.366-taper,x],[top,side*(swept?.566:.789),.107,.018,.312-taper,x*.873]],
      finish);
    m.panels([[bed+.149,.204,.842,.091,-.064,k*.277],[y,.183,.706,.089,-.057,k*.273],
      [y+.121,.165,.391,.07,-.023,k*.269]],P.undercoat);
    m.rod([k*.219,y,0],[k*.397,y,0],.139,P.iron,m.n(12,7,5));
    if(n===1) {
      m.box([x,lower+.136,.567],[.198,.098,.053],P.owner);
      if(m.mid)m.box([x,lower+.138,.597],[.092,.032,.014],P.ivory);
    }
    if(n>1) {
      m.beam([outer*.94,lower,.471],[outer*.961,y+.223,.266],.052,.049,P.darkOlive);
      m.box([x,y-.128,.593],[.244,.143,.017],P.owner);
      if(n>3) m.box([x,y-.129,.608],[.122,.048,.015],P.ivory);
    }
    if(m.mid) {
      // Rolled edges and stiffening lines break the flat front in profile.
      const rib=side*.743*k;
      m.beam([rib,lower+.047,.586],[rib,y-.044,.564],.036,.051,P.darkOlive);
      m.beam([rib,y-.044,.564],[rib,top-.169,.426-taper],.044,.056,P.darkOlive);
      m.beam([rib,top-.169,.426-taper],[rib*.842,top-.008,.367-taper],.046,.054,P.darkOlive);
      m.rod([rib,y+.128,.506-taper*.25],[rib,y+.15,.541-taper*.25],.031,P.worn,7);
      m.beam([x*.546,y-.133,.458],[k*.291,bed+.193,-.36],.053,.052,P.iron);
      m.rod([k*.375,y,0],[k*.433,y,0],.092,P.worn,9);
      m.beam([x*.447,top-.004,.332-taper],[x*1.427,top-.004,.332-taper],.053,.031,P.worn);
      studs(m,[x*.314,lower+.098,.589],[x*1.723,lower+.098,.589],5,.017);
    }
  }
  const pitch=-(n===1?.083:n<=3?.129:n===5?.202:.094);
  const reach=plus([0,y,0],[0,-len*Math.sin(pitch),len*Math.cos(pitch)]);
  m.joint('Gun',[0,y,0],()=>{
    const r=narrow?.087:n<4?.103:n===5?.117:.137;
    m.place([0,y,0],[pitch,0,0],()=>{
      m.box([0,-.022,-.249],[.371,.43,.936],P.iron,.068);
      m.rod([0,0,-.377],[0,0,.638],r*1.743,P.darkOlive,m.n(13,8,5));
      m.rod([0,0,.546],[0,0,len-.058],r*1.271,paint,m.n(15,9,6),r*.828);
      m.rod([0,0,len-.19],[0,0,len],r*1.094,P.iron,m.n(16,9,6));
      m.rod([0,0,len-.003],[0,0,len+.009],r*.741,P.soot,m.n(15,8,5));
      if(m.mid) {
        m.rod([0,0,.574],[0,0,.709],r*1.532,P.steel,10);
        if(n>=3) m.rod([0,0,len*.714],[0,0,len*.736],r*1.147,P.worn,10);
        if(n>=5) m.beam([0,.189,.19],[0,.181,1.147],.201,.136,P.darkOlive);
      }
    });
    m.joint('Muzzle',reach);
  });
}

function gallery(m:Sculpt,n:number,shape:Frame,paint:number) {
  const [,,width,,runner,bed]=shape;
  const r=n===3?.969:n===4?1.073:width*.932;
  const height=n>=5?.639:.524;
  const y=bed+.078;
  if(n===1) {
    for(const s of sides) m.beam([s*.299,bed,.088],[s*.227,.53,-runner],.129,.151,paint);
    m.box([0,y,-.572],[.899,.096,.697],P.teak,.027);
  }
  if(n>=2) {
    m.rod([0,y-.061,0],[0,y+.021,0],r*.9,paint,m.n(21,12,7));
    m.rod([0,y+.02,0],[0,y+.047,0],r*.817,P.iron,m.n(21,12,7));
    if(n===2 || n===6) for(const s of sides) {
      m.box([s*r*.741,y+.139,-.394],[.391,.277,.654],P.undercoat,.021);
      if(m.mid)m.box([s*r*.741,y+.235,-.394],[.424,.082,.588],P.worn,.017);
    }
  }
  if(n>=3) {
    const count=m.n(18,12,7);
    const at=(i:number,h:number):V=>{
      const a=(i/count-.5)*TAU*.748;
      return [r*Math.sin(a),y+h,r*Math.cos(a)];
    };
    for(let i=0;i<count;i++) {
      const a=at(i,height),b=at(i+1,height);
      m.rod(a,b,.037,n>=5?P.steel:P.worn,m.n(8,5,4));
      if(m.mid) m.rod(at(i,height*.443),at(i+1,height*.443),.021,P.steel,5);
      if(i%2===0) {
        const c=at(i,0);
        m.rod(c,a,.027,paint,m.n(7,5,4));
        m.beam(c,mix(c,[0,bed,0],.299),.061,.043,P.iron);
      }
    }
    for(const s of sides) {
      const end:V=[r*.922*s,bed-.087,-runner*.266];
      m.beam([s*r*.316,bed-.126,.119],end,.114,.117,P.iron);
      m.box(plus(end,[0,-.116,0]),[.256,.246,.303],paint,.033);
      if(m.mid)m.rod(plus(end,[0,-.192,.121]),plus(end,[0,-.192,-.168]),.083,P.worn,9);
    }
  }
}

function skyline(m:Sculpt,n:number,shape:Frame,paint:number) {
  const [,,w,,,bed,y,len]=shape;
  const tone=n>3?P.petrol:P.navy;
  const wide=n>=5;
  m.rod([0,bed+.231,0],[0,y-.044,0],.282,tone,m.n(17,10,6),.152);
  if(n>=4) {
    m.rod([0,bed+.261,0],[0,y-.244,0],.397,paint,m.n(12,9,6),.302);
    m.rod([0,y-.314,0],[0,y-.218,0],.328,P.worn,m.n(13,9,6));
  }
  for(const s of sides) {
    const x=(wide?.396:.246)*s;
    m.panels([[bed+.24,.126,.415,.052,-.059,x*.921],[y+.048,.141,.493,.054,0,x],
      [y+.161,.088,.228,.034,-.047,x]],paint);
    m.rod([x*.714,y,0],[x+s*.119,y,0],.142,P.iron,m.n(11,7,5));
    m.rod([x+s*.096,y,0],[x+s*.144,y,0],.092,P.worn,m.n(11,7,5));
    if(n===2 || n===3 || n===4) {
      m.box([x+s*.059,y+.134,-.197],[.191,.247,.391],P.undercoat,.027);
      m.box([x+s*.154,y+.166,-.187],[.017,.096,.236],P.owner);
    }
    if(wide) {
      m.panels([[y-.218,w*.512,.451,.132,0,s*.597],
        [y+.336,w*.562,.563,.121,-.032,s*.561],
        [y+(n===5?.493:.645),w*.312,.326,.086,-.063,s*.518]],paint);
      m.box([s*.571,y+.118,.244],[.277,.127,.039],P.owner);
      m.box([s*.577,y+.121,.264],[.176,.04,.021],P.ivory);
      if(m.mid) {
        m.beam([s*.719,y-.12,-.192],[s*.68,y+.31,-.299],.029,.03,P.worn);
        m.rod([s*.563,y+.44,-.076],[s*.563,y+.457,.154],.057,tone,8);
      }
    }
    if(m.mid) {
      const c:V=[x+s*.167,y-.082,-.247];
      m.rod(c,plus(c,[s*.017,0,-.128]),.121,P.iron,8);
      m.rod(plus(c,[s*.017,0,-.119]),plus(c,[s*.017,0,-.149]),.084,P.steel,8);
      if(n===4||n===6) m.rod([x,y+.251,.032],[x,y+.451,.042],.043,P.iron,6);
    }
  }
  const pitch=-(n===1?.289:n<=3?.415:n===4?.653:n===5?.584:.709);
  const reach=plus([0,y,0],[0,-len*Math.sin(pitch),len*Math.cos(pitch)]);
  m.joint('Gun',[0,y,0],()=>{
    const r=wide?.068:n===1?.043:.064;
    m.place([0,y,0],[pitch,0,0],()=>{
      m.box([0,0,-.178],[wide?.593:.349,.29,.676],P.iron,.049);
      const offsets=n<=2?[0]:wide?[-.194,.194]:[-.111,.111];
      for(const x of offsets) {
        m.rod([x,0,-.129],[x,0,len*.421],r*1.684,paint,m.n(10,8,5));
        m.rod([x,0,len*.407],[x,0,len],r,P.iron,m.n(10,7,5),r*.742);
        m.rod([x,0,len-.119],[x,0,len],r*1.043,P.steel,m.n(9,6,4));
        if(m.mid) {
          m.rod([x,0,len-.012],[x,0,len+.012],r*.694,P.soot,7);
          for(let j=0;j<3;j++)m.rod([x,0,.224+.068*j],[x,0,.266+.068*j],r*1.848,tone,7);
          m.rod([x,0,len*.314],[x,0,len*.352],r*1.82,P.worn,8);
        }
      }
    });
    m.joint('Muzzle',reach);
  });
}
