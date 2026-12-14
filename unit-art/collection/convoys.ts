import { Sculpt, sides, plus, mix, type V } from './sculpt';
import { P } from './paints';
import { transportSize, LANDING_HALF, STOW_X } from './berths';
import { type Hull, launch, funnel, cabin, rail, pennant, launchBoat } from './shipwright';

function cargoHatch(m: Sculpt, deck: number, x: number, z: number, w: number, d: number, cloth: boolean) {
  m.box([x,deck+.099,z],[w+.118,.195,d+.131],P.hull,.03);
  if (cloth) {
    m.panels([[deck+.143,w,d,.112,z,x],[deck+.886,w-.093,d-.082,.146,z,x],
      [deck+1.151,.25,d-.216,.073,z,x]],P.canvas);
  } else {
    m.box([x,deck+.24,z],[w,.138,d],P.deck,.052);
  }
  if(m.far) return;
  for(let i=0;i<5;i++) {
    const p=z+(i-2)*d*.207;
    if(cloth) for(const s of sides) {
      m.beam([x+s*w*.5,deck+.174,p],[x+s*(w*.5-.035),deck+.892,p],.041,.033,P.belt);
      m.beam([x+s*(w*.5-.035),deck+.892,p],[x,deck+1.201,p],.031,.041,P.belt);
      if (m.fine) {
        m.beam([x+s*w*.51,deck+.201,p],[x+s*w*.53,deck+.051,p+.179],.017,.017,P.linen);
        m.beam([x+s*w*.51,deck+.201,p],[x+s*w*.53,deck+.05,p-.179],.017,.017,P.linen);
      }
    } else {
      m.box([x,deck+.317,p],[w,.032,.03],P.iron);
    }
  }
  if(!cloth && m.fine) for(let j=0;j<7;j++) m.box([x+(j-3)*w*.121,deck+.315,z],[.017,.014,d],P.varnish);
}

function derrick(m: Sculpt, base: V, direction: number, modern: boolean, tall: boolean, id: number) {
  const height = modern ? 2.162 : tall ? 4.868 : 3.826;
  const tip=plus(base,[0,height,0]), paint=modern ? P.buff : P.ochre;
  m.rod(base,plus(base,[0,.25,0]),modern?.529:.341,P.iron,m.n(13,8,5));
  m.rod(base,tip,modern?.424:.104,paint,m.n(12,7,5),modern?.313:.078);
  if (modern) {
    m.box(plus(base,[0,1.496,-direction*.173]),[1.074,.96,1.042],P.buff,.057);
    m.box(plus(base,[0,1.689,-direction*.179]),[1.083,.387,1.055],P.glass);
    m.box(plus(base,[0,1.996,-direction*.179]),[1.133,.142,1.093],P.buff,.033);
    m.rod(plus(tip,[0,-.213,-direction*.436]),plus(tip,[0,.533,-direction*.238]),.088,P.hull,5);
  } else if (m.mid) {
    for(const t of [.271,.686,.851,.968]) m.rod(mix(base,tip,t),mix(base,tip,t+.017),.133,P.hull,7);
    m.rod(plus(tip,[-.594,-.401,0]),plus(tip,[.594,-.401,0]),.038,P.iron,5);
    for(const s of sides) m.rod(plus(tip,[s*.069,-.119,0]),plus(base,[s*.66,.081,-direction*.862]),.018,P.iron,4);
  }
  const joint=plus(base,[0,modern?2.102:1.021,0]);
  const reach=modern?3.194:tall?2.816:2.427;
  const end=plus(joint,[0,modern?.667:tall?2.101:1.689,direction*reach]);
  m.joint('Derrick.'+id,joint,()=>{
    if(modern) m.beam(joint,end,.287,.262,P.buff);
    else m.rod(joint,end,.106,P.buff,m.n(9,6,4),.075);
    m.rod(plus(end,[-.1,0,0]),plus(end,[.1,0,0]),.139,P.iron,m.n(8,5,4));
    if(!m.mid) return;
    if(modern) {
      m.rod(plus(tip,[0,.517,-direction*.238]),end,.024,P.iron,4);
      m.beam(plus(joint,[0,-.271,0]),plus(end,[0,-.124,0]),.138,.108,P.ochre);
    } else {
      m.rod(plus(tip,[0,-.156,0]),end,.023,P.iron,5);
      if(m.fine) m.rod(plus(tip,[0,-.234,0]),plus(end,[0,-.083,0]),.012,P.hull,4);
    }
    const hook=plus(end,[0,-.865,0]);
    m.rod(end,hook,.019,P.iron,5);
    m.rod(hook,plus(hook,[0,-.22,0]),.079,P.iron,7,.046);
    m.rod(plus(hook,[0,-.22,0]),plus(hook,[0,-.202,.081]),.023,P.brass,4);
  });
}

function sternHouse(m: Sculpt, h: Hull, level: number) {
  const a=h.length*.5, y=h.deck, w=h.beam;
  const z = -a*.655;
  const late=level>=4, modern=level===5;
  const color=level===0 ? P.ship:P.bone;
  const tall=level>=3;
  const first=modern? 1.074 : .91;
  const half = w*(modern?.378:.347);
  const nose = -a*.655 + (late ? 2.224 : 1.884);
  cabin(m,y-.066,z,half*2,first+.069,late?4.412:3.71,color,P.deck,modern);
  let top=y+first+.096;
  if (tall) {
    cabin(m,top,z+.073,half*1.859,.844,4.003,P.bone,P.teak,modern);
    top+=.937;
  }
  const wheel = nose-(late?.759:.916);
  cabin(m,top,wheel,half*1.916,level===1?.872:1.002,late?1.787:1.389,color,modern?P.fog:P.ivory,modern,true);
  const roof=top+(level===1?.967:1.103);
  m.rod([0,roof,wheel],[0,roof+1.448,wheel],.047,P.iron,7,.022);
  pennant(m,[0,roof+1.383,wheel],.868);
  if (level>0) funnel(m,top-.106,z-1.026,modern?2.64:late?2.316:1.973,modern?.854:.453+level*.045,P.buff,modern?.248:.071);
  if (level===0) m.rod([0,top,z-.953],[0,top+.98,z-.953],.192,P.hull,7);
  for(const s of sides) {
    if(level>=2) {
      const beam = half*.876;
      m.box([s*beam,top+.018,z-.874],[.783,.122,2.218],P.iron,.022);
      launchBoat(m,s*beam,top+.083,z-.777,late?.898:.662);
    }
    if(m.far) continue;
    const edge=half*s;
    m.box([edge,top+.166,wheel+.232],[.667,.339,.819],color,.041);
    m.box([edge,top+.359,wheel+.232],[.69,.06,.859],P.worn);
    rail(m,[edge,y+first+.118,z-1.844],[edge,y+first+.118,z+1.879],.333,P.steel,5);
    m.ball([s*.684,roof+.119,wheel+.299],[.117,.151,.117],P.headlamp,7,4);
    m.rod([s*.638,roof+.96,wheel],[0,roof+.96,wheel],.034,P.steel,5);
    if(m.fine) {
      const t=half*.75*s;
      const base: V=[t,y,nose+.797];
      const end: V=[t,y+first+.086,nose];
      for(const sign of sides) m.beam(plus(base,[sign*.237,0,0]),plus(end,[sign*.237,0,0]),.051,.045,P.hull);
      for(let j=0;j<6;j++) m.box(mix(base,end,j/6),[.483,.052,.161],P.steel);
      m.box([s*.913,roof+.022,wheel-.284],[.477,.112,.492],P.fog,.026);
    }
  }
}

/** Merchant fleet. The clear bay is a functional part of the silhouette.
 * Travel cargo is a separate authorized actor, never baked into the deck. */
export function transport(m: Sculpt, level: number) {
  const base=transportSize(level);
  const h: Hull={ ...base, bow:[.09,.446,.559,.651,.781,1.012][level], stern:level===0?0:.144,
    paint:level===0?P.navy:P.hull, rail:level===0?P.steel:P.worn, top:P.teak,
    bluff: level===0?.73:.455-level*.011, opening:LANDING_HALF, rake: .221+.097*level };
  launch(m,h);
  const y=h.deck, a=h.length*.5, w=h.beam;
  m.socket('Boarding',[w*.5,y,0]);
  m.socket('Parking',[STOW_X,y,0]);
  m.socket('Hold',[-w*.292,y,.026]);
  m.socket('Hatch.Aft',[0,y,-LANDING_HALF]);
  m.socket('Hatch.Fore',[0,y,LANDING_HALF]);
  sternHouse(m,h,level);
  // Side-loading gate is on the quay side. The coaming and deck tracks
  // stay below the tires. Hatch covers and booms flank a clear bay.
  for(const s of sides) {
    m.box([w*.305,y+.015,s*1.829],[w*.402,.026,.092],P.ivory);
    m.box([.042,y+.019,s*3.821],[w*.964,.029,.074],P.worn);
    if(m.mid) {
      const front=level>=3 ? 1 : .79;
      m.rod([s*w*.216,y+.127,a*.718],[s*w*.216,y+.7,a*.718],.132*front,P.steel,7);
      m.box([s*w*.214,y+.723,a*.718],[.292,.181,.306],P.bone);
      for (let k=0;k<4;k++) {
        const x=s;
        m.box([x*w*.283,y+.027,(k-1.5)*1.733],[.085,.028,.913],P.ivory);
        if(m.fine) {
          const z=(k-1.5)*2.068;
          m.rod([w*.5-.195,y,z],[w*.5-.195,y+.064,z],.086,P.iron,6);
        }
      }
      if (m.fine) for(let j=0;j<5;j++) {
        const z=LANDING_HALF*s;
        m.box([w*.496,y-(.192+j*.188),z],[.118,.079,.593],P.steel);
      }
    }
  }
  if (level===0) {
    cargoHatch(m,y,0,4.95,2.4,1.38,false);
    return;
  }
  const nose=a*.49;
  if(level===1 || level===3) {
    const height=level===1?3.179:4.618;
    const foot: V=[0,y,nose+.438];
    const peak=plus(foot,[0,height,0]);
    m.rod(foot,peak,.102,P.ochre,8,.061);
    m.rod(plus(peak,[-.663,-.519,0]),plus(peak,[.663,-.519,0]),.039,P.iron,5);
    if(m.mid) for(const s of sides) {
      m.rod(plus(foot,[s*1.413,.052,-.711]),plus(peak,[0,-.207,0]),.019,P.iron,4);
      m.rod(plus(foot,[s*.339,.452,2.386]),plus(peak,[0,-.207,0]),.016,P.iron,4);
    }
    if (level===3) {
      const stay: V = [-w*.318,y+3.719,-4.738];
      m.rod(plus(peak,[0,-.34,0]),stay,.023,P.iron,4);
      m.rod([-w*.318,y,-4.738],stay,.073,P.ochre,6,.053);
      m.rod(stay,[-w*.399,y,-3.777],.018,P.iron,4);
      m.rod(stay,[-w*.212,y,-3.833],.018,P.iron,4);
    }
  } else {
    derrick(m,[w*-.302,y,nose+.039],-1,level===5,level>=4,1);
    if(level>=4) derrick(m,[w*-.315,y,-4.55],1,level===5,true,2);
  }
  if(level!==5) cargoHatch(m,y,-w*.348,-.146,w*.207,level<3 ? 5.593 : 3.577,level===2 || level===4);
  if(level===3 || level===4) {
    cargoHatch(m,y,-w*.341,2.987,w*.18,1.927,level===4);
    cargoHatch(m,y+.352,0,a*.624,2.193,1.363,false);
  } else if(level===1) cargoHatch(m,y,0,4.604,2.728,.922,false);
  if(level===5) {
    for(const sign of sides) {
      m.box([sign*w*.375,y+.166,4.553],[.476,.352,.829],P.cadet,.094);
      cargoHatch(m,y,sign*w*.356,sign>0 ? -4.571 : .031,.919,sign>0 ? 1.103:4.81,false);
    }
    m.box([0,y+.021,0],[.164,.036,7.489],P.ivory);
  }
}
