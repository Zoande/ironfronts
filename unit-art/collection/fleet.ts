import { Sculpt, type V, plus, sides } from './sculpt';
import { P } from './paints';
import { type Squadron, fleetSize } from './tonnage';
import { type Hull, launch, freeboard, cabin, rail, funnel } from './shipwright';
import { deckDetail, mast, lookout, light, shipBoats } from './rigging';

type Profile=[
  bridge:number, breadth:number, length:number, floor:number,
  gallery:number, spire:number, funnels:number, stack:number, slant:number, aft:number,
];
const profiles:Record<Squadron,Profile[]>={
  destroyer:[
    [.256,1.336,1.784,.596,.534,2.911,1,1.56,.022,.459],
    [.231,1.442,1.926,.626,.652,3.051,1,1.804,.035,.532],
    [.242,1.49,2.194,.674,.654,3.186,2,2.223,.049,.563],
    [.264,1.661,2.37,.812,.763,3.417,2,2.27,.064,.651],
    [.251,1.686,2.483,.839,.792,3.449,2,2.312,.349,.661],
    [.233,1.93,2.659,.907,.873,3.628,2,2.411,.307,.778],
    [.219,2.01,2.773,.933,.967,3.868,1,2.657,.285,.854],
    [.213,2.138,2.776,.859,.928,3.189,1,2.573,.407,.943],
  ],
  cruiser:[
    [.245,2.107,3.071,.716,.773,3.404,1,2.236,.051,.723],
    [.232,2.181,3.285,.827,.817,3.598,1,2.491,.063,.844],
    [.236,2.258,3.284,.903,.799,3.813,2,3.232,.105,.873],
    [.257,2.506,3.411,.954,.881,4.157,2,3.203,.163,.933],
    [.269,2.704,3.69,1.036,.975,4.243,2,3.447,.214,.97],
    [.259,2.791,3.929,1.263,1.036,4.317,2,3.358,.367,1.104],
  ],
  battleship:[
    [.222,2.839,3.928,1.009,.862,3.656,2,2.714,.01,1.152],
    [.236,2.992,4.168,1.071,.89,3.802,2,2.98,.034,1.192],
    [.233,3.121,4.292,1.098,1.016,4.639,2,3.173,.099,1.212],
    [.241,3.388,4.516,1.278,1.129,4.719,2,3.513,.121,1.398],
    [.214,3.604,4.793,1.331,1.207,5.206,1,4.106,.227,1.643],
    [.216,3.757,4.943,1.392,1.258,4.809,1,4.289,.271,1.914],
  ],
};

interface Vessel extends Hull {
  family:Squadron;
  slim:boolean;
  broad:boolean;
  level:number;
  modern:boolean;
  streamlined:boolean;
  scale:number;
  profile:Profile;
}
function specification(family:Squadron,n:number):Vessel {
  const size=fleetSize(family,n);
  const broad=family==='battleship', slim=family==='destroyer';
  return {...size,slim,broad,family,level:n,scale:slim?.844:broad?1.39:1.04,
    profile:profiles[family][n-1],stern:broad?.154:.086,
    paint:broad?P.cadet:slim?P.navy:P.ship,rail:slim?P.ship:P.navy,
    top:broad?P.teak:slim&&n>5?P.steel:P.deck,modern:n>=(slim?5:4),streamlined:n>=(slim?7:6)};
}

export function fleet(m:Sculpt,family:Squadron,n:number) {
  const h=specification(family,n);
  launch(m,h);
  deckDetail(m,h,h.scale,n);
  const top=bridge(m,h);
  const rear=machinery(m,h);
  if(m.mid) {
    m.rod(top,rear,.011,P.iron,3);
    if(m.fine) {
      for(const s of sides) {
        const d:V=[s*.211,-.641,0];
        m.rod(plus(top,d),plus(rear,d),.008,P.steel,3);
      }
    }
  }
  stations(m,h);
}

function bridge(m:Sculpt,h:Vessel) {
  const {slim,broad,level:n,modern,streamlined,deck:y,scale:k,beam}=h;
  const [offset,w,d,floor,gallery,height]=h.profile;
  const z=offset*h.length*.5;
  const forward=z+d*.489;
  const tint=broad?P.ship:slim?P.cadet:P.alloy;
  const first=y+floor;
  const extra=broad?(n===1?.147:n<4?.418:n===4?.76:n===5?1.043:1.517):slim?(n>=4?.237:0):n>=5?.71:.116;
  const upper=first+extra;
  const front=upper+gallery;
  const width=modern?w*1.012:w*.849;
  const room=d*(slim?.673:.636);
  const roomZ=z+d*.083;
  const yard=Math.min(beam*.491,w*.604);
  cabin(m,y-.022,z,w,floor+.022,d,tint,P.navy,streamlined);
  if(extra>0) {
    // Characteristic shelf behind each bridge. Cruisers gain a full
    // boat deck here, battleships a stack of cantilevered galleries.
    const delta=streamlined?-.157:.021;
    m.panels([[first+.018,w*.927,d*.923,w*.119,z],[upper+.044,w*.824,d*.811,w*.147,z+delta]],
      P.ship);
    if(broad && n>=4) for(const s of sides) {
      const x=w*.473*s;
      m.rod([x,first+.023,z],[x,upper+.091,z],w*.144,P.cadet,m.n(13,9,5));
      m.rod([x,upper-.147,z],[x,upper+.068,z],w*.157,P.iron,m.n(13,9,5));
      if(m.mid) light(m,[x,upper+.068,z-.396],s*1.278,.93);
    }
  }
  cabin(m,upper-.028,roomZ,width,gallery+.019,room,modern?P.alloy:tint,P.navy,modern,true);
  // Open bridge wings give way to a continuous glazed bridge.
  const enclosed=(slim && n>=6)||(!slim&&n>=5);
  for(const s of sides) {
    const wing=s*(width*.467+yard)*.5;
    const wide=yard-width*.451+.226;
    const t=roomZ+room*.126;
    if(n>=2||broad) {
      m.box([wing,upper+.206,t],[wide,.106,room*.612],P.cadet,.038);
      m.beam([s*w*.301,first-.134,t],[s*yard,upper+.191,t],.073,.107,P.navy);
      if(enclosed) {
        m.box([wing,upper+gallery*.612,t],[wide*.86,gallery*.464,room*.482],P.glass,.059);
        m.box([wing,upper+gallery*.881,t],[wide,.109,room*.562],P.alloy,.021);
        if(m.mid) for(const d of sides)
          m.rod([s*yard,upper+.211,t+room*.209*d],[s*yard,upper+gallery*.849,t+room*.209*d],.038,P.ship,6);
      } else {
        rail(m,[s*yard,upper+.246,t-room*.298],[s*yard,upper+.246,t+room*.303],.274,P.worn);
        m.box([wing,upper+.339,t+room*.29],[wide,.246,.073],P.ship);
      }
    }
    if(m.mid) {
      const a=s*w*.382;
      const p:V=[a,first+.084,forward-.027];
      m.box(p,[.269,.207,.19],P.navy,.023);
      m.box(plus(p,[0,.124,0]),[.178,.084,.162],s<0?P.scarlet:P.teal,.017);
      m.rod(plus(p,[0,.17,0]),plus(p,[0,.248,0]),.071,P.bone,6);
      // Stern-facing ladders, canvas-covered side platforms.
      const dz=z-d*.492;
      if(m.fine) for(let j=0;j<6;j++){
        const point:V=[s*w*.313,y+floor*(.111+j*.127),dz-.056];
        m.rod(point,plus(point,[-s*.196,0,0]),.018,P.worn,5);
      }
    }
  }
  const cap=front+.091;
  const crow=z-d*.179;
  let foot=cap;
  if(broad || (slim ? n>=4:n>=3)) {
    const w2=width*(broad?.66:.621);
    const depth=room*(broad?.62:.576);
    const dz=roomZ-.14;
    const tall=(broad ? n>=5?1.031:.748:slim?.363:.51);
    // Each refit changes the number and aspect of terraces.
    if(broad || n>4) cabin(m,cap-.021,dz,w2,tall+.021,depth,P.ship,P.navy,modern,broad&&n>3);
    else m.box([0,cap+tall*.5,dz],[w2,tall,depth],P.ship,.08);
    foot+=tall;
    if(broad && n>=5) {
      m.panels([[foot,w2*.864,depth*.827,.272,dz],[foot+.613,w2*.681,depth*.711,.271,dz-.148]],P.cadet);
      m.box([0,foot+.621,dz-.122],[w2*.931,.161,depth*.9],P.iron,.081);
      foot+=.672;
    }
    lookout(m,[0,foot+.051,dz+.129],w2*.711,w2*.639,n);
  } else if(m.mid) {
    light(m,[-w*.147,cap,roomZ+.285],-.322,.831);
    light(m,[w*.147,cap,roomZ+.285],.322,.831);
  }
  if(m.mid) {
    const fy=front+.086;
    for(const s of sides) {
      const x=s*width*.366;
      m.rod([x,fy,roomZ-.054],[x,fy+.439*k,roomZ-.111],.034,P.iron,5);
      m.box([x,fy+.437*k,roomZ-.101],[.204,.094,.116],P.worn);
    }
  }
  return mast(m,{y:front-.144,z:crow,height,beam:beam*.833,legs:broad&&n>=3?(n>=5?4:3):modern?3:1,
    braceDepth:gallery-.062,tilt:h.profile[8]*1.153,platform:(n>=(slim?4:2)?1:0)*.846*k,ensign:true,modern:streamlined});
}

function machinery(m:Sculpt,h:Vessel) {
  const {slim,broad,level:n,deck:y,scale:k,modern,streamlined}=h;
  const [offset,,depth,,,,count,stack,slant,aft]=h.profile;
  const from=offset*h.length*.5-depth*.49;
  const to=-h.length*(slim?.204:broad?.191:.218);
  const length=from-to;
  const width=h.beam*(streamlined?.624:broad?.504:.441);
  // A continuous engine room is only visible on the late hulls.
  const base=y+(streamlined?.727:broad?.67:.286)*k;
  if(streamlined||broad||n===4) {
    m.panels([[y-.075,width+.366,length+.421,.314,(from+to)*.5],[base-.153,width+.193,length+.171,.269,(from+to)*.5],
      [base,width,length,.201,(from+to)*.5]],[P.cadet,P.navy]);
  } else {
    m.box([0,(y+base)*.5,(from+to)*.5],[width,base-y,length],P.navy,.065);
  }
  const r=(count===1?(slim?.488:.602):slim?.374:.496)*k;
  for(let i=0;i<count;i++) {
    const z=from-length*(count===2?.213+i*.336:.365);
    const height=stack*(i===0?1:.92);
    const shade=slim?P.cadet:broad?P.ship:P.fog;
    m.panels([[base-.057,r*2.514,r*2.885,r*.424,z],[base+.219,r*2.289,r*2.559,r*.516,z]],P.navy);
    funnel(m,base+.14,z,height,r,shade,slant,i?'.2':'');
    if(m.mid)for(const s of sides) {
      // External pipes along each funnel, with a warm enamel cap.
      const pipe=(u:number):V=>[s*r*.989,base+.134+height*u,z-r*.312-slant*height*u];
      m.rod(pipe(.026),pipe(.836),.048*k,P.steel,7);
      m.rod(pipe(.81),pipe(.856),.059*k,P.worn,7);
    }
  }
  const roomZ=to+.413*k;
  const roomH=y+aft+.242;
  cabin(m,y-.061,roomZ,h.beam*(broad?.641:.608),aft+.242,2.195*k,
    slim?P.cadet:P.ship,P.navy,modern,n>=5);
  const boatPlace=(from+to)*.5-.146*k;
  shipBoats(m,h,boatPlace,k*.904,Math.max(0,base-y-.141));
  if(!slim && (n>=3||broad))shipBoats(m,h,boatPlace+2.041*k,k*.818,base-y);
  if(!slim) {
    for(const s of sides) {
      const a:V=[s*h.beam*.291,base,boatPlace-.793*k];
      const b=plus(a,[0,1.343*k,0]);
      const c=plus(b,[s*.304,.423,1.748*k]);
      m.rod(a,b,.073*k,P.ship,m.n(10,6,5));
      m.beam(plus(a,[0,.311,0]),c,.114,.125,P.cadet);
      m.rod(b,c,.023,P.iron,4);
      m.rod(c,plus(c,[0,-.766,0]),.021,P.iron,4);
      if(m.mid) m.rod(plus(c,[0,-.749,0]),plus(c,[0,-.891,0]),.068,P.brass,6);
    }
  }
  if(broad) {
    lookout(m,[0,roomH+.043,roomZ-.412],1.13,1.182,n);
    if(n>=4)for(const s of sides) {
      m.rod([s*h.beam*.349,y,-.132*h.length],[s*h.beam*.349,y+.647,-.132*h.length],.397,P.cadet,11);
      light(m,[s*h.beam*.349,y+.647,-.132*h.length],1.94*s,1.168);
    }
  }
  return mast(m,{y:roomH-.044,z:roomZ+(broad?.863:.326),height:(stack+.611)*(modern?.953:1.13),
    beam:h.beam*.571,legs:broad&&modern?3:1,tilt:slant,platform:broad?.821:0,modern:broad&&n>=5});
}

function stations(m:Sculpt,h:Vessel) {
  const {level:n,broad,slim}=h;
  const rows=slim?[.579,-.624]:broad?[.652,.473,-.492,-.668]:[.614,.424,-.62];
  for(const [i,t] of rows.entries()) {
    const sign=Math.sign(t),aft=t<0;
    const k=slim?.716+n*.028:broad?1.317+n*.046:.954+n*.027;
    const y=freeboard(h,t),z=h.length*t*.5;
    const lift=(Math.abs(t)<.506? .68: .096)*k;
    const top=y+lift;
    const name=i?String(i):'';
    const pivot=top+.333*k;
    const r=k*.674;
    const projection=k*(broad?2.667:slim?1.837:2.391);
    const depth=1.418*k;
    const tint=h.modern ? P.cadet:P.ship;
    const width=1.286*k;
    m.rod([0,y-.21,z],[0,top+.128,z],r,P.navy,m.n(17,9,6),r*.886);
    m.joint('Turret'+name,[0,pivot,z],()=>{
      if(slim&&n<4) {
        m.rod([0,top+.043,z],[0,top+k*.63,z],r*.762,tint,m.n(14,8,6),r*.627);
        m.rod([0,top+.594*k,z],[0,top+.69*k,z],r*.688,P.navy,m.n(12,7,5));
      } else {
        m.panels([[top+.08*k,width*.859,depth*.913,.13*k,z],
          [top+.191*k,width,depth,.149*k,z-.028*sign],
          [top+.591*k,width*.986,depth*.874,.201*k,z-.09*sign],
          [top+.781*k,width*.886,depth*(broad?.849:.667),.179*k,z-.163*sign]],
          [P.navy,tint,tint]);
        m.box([0,top+.789*k,z-.127*sign],[.587*k,.046*k,.677*k],P.ship,.017);
        if(m.mid && broad) {
          m.box([0,top+.836*k,z-.371*sign],[1.121*k,.091*k,.161*k],P.iron,.023);
          for(const s of sides) m.box([s*k*.567,top+.831*k,z-.37*sign],[.195,.191,.427],P.alloy,.021);
        }
      }
      if(m.mid) for(const s of sides) {
        const x=s*width*.497;
        if(!slim||n>=4) {
          m.box([x,pivot+.116,z-.032*sign],[.041,.124*k,.472*k],P.navy);
          m.box([x+s*.021,pivot+.117,z+.053*sign],[.021,.096*k,.177*k],P.owner);
        }
      }
      const tip:V=[0,pivot+projection*.094,z+sign*projection];
      m.joint('Gun'+name,[0,pivot,z],()=>{
        for(const x of (slim&&n<=4?[0]:broad&&n>3?[-.278,0,.278]:[-.171,.171])) {
          const begin:V=[k*x,pivot,z+sign*.219*k];
          const end=plus(tip,[k*x,0,0]);
          const p=(u:number):V=>[k*x,pivot+(end[1]-pivot)*u,z+(end[2]-z)*u];
          const a=k*(broad?.067:.072);
          m.rod(begin,p(.57),a*1.383,P.navy,m.n(11,7,4),a*1.179);
          m.rod(p(.52),end,a,P.iron,m.n(10,6,4),a*.807);
          if(m.mid) {
            m.rod(p(.568),p(.617),a*1.182,P.steel,8);
            m.rod(p(.918),end,a*.966,P.navy,7);
            if(m.fine)m.rod(end,p(1.002),a*.644,P.soot,7);
          }
        }
        m.joint('Muzzle'+name,tip);
      });
    });
    if(aft && broad && i===2) {
      // The elevated stern deck fills the space down to the quarterdeck.
      m.panels([[y-.129,h.beam*.617,1.591,.27,z+1.548],[top,h.beam*.559,1.517,.337,z+1.622]],P.ship);
    }
  }
}
