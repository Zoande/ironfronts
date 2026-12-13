import { Sculpt, type V, type Slice, sides, TAU, plus } from './sculpt';
import { P } from './paints';
import { baggage, blanket, lamp, studs } from './coachwork';
import { runningTracks, type Running } from './tracks';

export type ArmourFamily = 'light-tank'|'medium-tank'|'heavy-tank';
type Body = [
  beam:number, length:number, tracks:number, wheels:number, shoe:number, deck:number, nose:number, shoulder:number,
  roofWidth:number, roofLength:number, roofHeight:number, cabin:number, style:'upright'|'hex'|'round'|'cast'|'wedge',
];

const shapes: Record<ArmourFamily,Body[]>={
  'light-tank':[
    [1.971,3.682,.971,4,.361,1.307,.393,.68,1.057,1.201,.738,.176,'upright'],
    [2.019,4.114,1.012,4,.378,1.351,.407,.68,1.092,1.243,.741,.398,'upright'],
    [2.106,4.334,1.024,5,.397,1.341,.612,.752,1.268,1.315,.666,.378,'hex'],
    [2.168,4.582,1.083,5,.418,1.384,.657,.78,1.352,1.451,.673,.298,'round'],
    [2.412,4.826,1.107,5,.47,1.315,.834,.873,1.642,1.493,.629,.231,'round'],
    [2.493,5.04,1.137,6,.487,1.283,1.126,.907,1.706,1.684,.559,.062,'wedge'],
  ],
  'medium-tank':[
    [2.463,4.872,1.148,5,.465,1.538,.381,.713,1.636,1.683,.82,.317,'upright'],
    [2.563,5.029,1.205,5,.511,1.583,.534,.752,1.682,1.74,.784,.287,'upright'],
    [2.697,5.417,1.253,6,.531,1.703,.568,.791,1.792,1.852,.757,.43,'hex'],
    [2.791,5.654,1.256,5,.552,1.615,1.151,.823,1.934,1.912,.77,.319,'hex'],
    [2.935,5.932,1.361,5,.591,1.606,1.268,.867,2.079,2.037,.813,.256,'round'],
    [3.047,6.178,1.365,6,.623,1.604,1.339,.89,2.17,2.142,.838,.217,'cast'],
    [3.137,6.346,1.288,6,.638,1.503,1.586,.948,2.362,2.381,.73,.079,'wedge'],
  ],
  'heavy-tank':[
    [2.963,5.547,1.326,6,.618,1.928,.384,.788,1.913,2.047,.941,.461,'upright'],
    [3.061,5.841,1.398,6,.637,1.947,.434,.864,2.016,2.16,.981,.407,'upright'],
    [3.148,6.293,1.412,7,.662,1.979,.512,.847,2.084,2.261,.938,.621,'hex'],
    [3.242,6.369,1.428,7,.671,1.955,.813,.929,2.123,2.427,.964,.533,'hex'],
    [3.312,6.46,1.467,6,.69,1.881,1.167,.934,2.529,2.611,1.077,.39,'cast'],
    [3.398,6.566,1.469,7,.71,1.813,1.276,.945,2.614,2.69,.963,.373,'cast'],
    [3.512,6.791,1.423,7,.721,1.692,1.479,.965,2.792,2.906,.814,.114,'wedge'],
  ],
};

interface Shape extends Running {
  deck:number;
  nose:number;
  shoulder:number;
  roofWidth:number;
  roofLength:number;
  roofHeight:number;
  cabin:number;
  style:Body[12];
  heavy:boolean;
  light:boolean;
  level:number;
}

export function armour(m:Sculpt,family:ArmourFamily,level:number) {
  const [width,length,height,wheels,belt,deck,nose,ratio,roofWidth,roofLength,roofHeight,cabin,style]=shapes[family][level-1];
  const heavy=family==='heavy-tank',light=family==='light-tank';
  const paint=heavy?P.darkOlive:light?P.laurel:P.green;
  const spec: Shape={width,length,height,wheels,belt,rise:nose*.185,paint,deck,nose,shoulder:ratio*width,
    roofWidth,roofLength,roofHeight,cabin,style,heavy,light,level};
  runningTracks(m,spec);
  m.joint('Suspension',[0,height,0],()=>{
    hull(m,spec);
    fenders(m,spec);
    turret(m,spec);
  });
}

function hull(m:Sculpt,s:Shape) {
  const {width:w,length:l,height:h,deck:y,shoulder:q,level:n,heavy,light,nose,paint}=s;
  const inner=w-s.belt*1.77, tip=l*.486;
  const deckStart=tip-nose;
  const taper=n<=2?.087:n<5?.156:.267;
  const foot=tip-(.334+nose*.188);
  const brow=h*.667;
  // Lower, faceted chassis spans the suspension. The upper glacis
  // reaches forward independently of the hull's clipped front corners.
  m.panels([[.329,inner*.887,foot*1.92,.133],[h*.52,inner,foot*2,.124],
    [brow,inner,l*.974,.217],[h-.044,inner,l*.877,.164]],P.undercoat);
  const rear=-tip+(heavy?.188:.266);
  const high = n===3 || (heavy && n===4) ? .174 : .015;
  const tail=y-(n>3?.156:.024)+high;
  const lean=light?.09:heavy?.227:.164;
  const prefix:Slice[]=[
    [rear-.092,inner*.916,tail-brow-.103,.096,(tail+brow-.103)*.5],
    [rear+.107,q*.964,tail-brow,.104,(tail+brow)*.5],
    [rear+.772,q,tail-brow,.112,(tail+brow)*.5],
    [rear+.958,q,y-brow,.136,(y+brow)*.5],
    [deckStart,q,y-brow,taper,(y+brow)*.5],
    [tip-.04,inner*.911,.168,.069,brow+.084],
  ];
  m.panels(prefix,paint,'z');
  if (heavy && n<5) {
    // Characteristic raised center on the big pre-cast hulls.
    m.panels([[y-.12,q-.19,l*.498,.214,.22],[y+.043,q-.39,l*.453,.27,.198]],P.green);
  }
  if(n<=3) {
    m.panels([[y-.045,.611,.543,.124,deckStart-.321,-.26],
      [y+.161,.552,.395,.126,deckStart-.374,-.26]],paint);
    m.box([-.26,y+.092,deckStart-.159],[.391,.099,.063],P.glass);
    m.box([-.26,y+.159,deckStart-.162],[.489,.065,.132],P.moss);
  } else {
    const z=deckStart+.227;
    const alpha=Math.atan2(y-brow-.168,nose-.04);
    const top=y-.227*Math.tan(alpha);
    m.place([-.18,top,z],[alpha,0,0],()=>{
      m.panels([[0,.693,.498,.116],[.097,.644,.434,.119]],P.darkOlive);
      m.box([0,.128,.071],[.401,.092,.146],P.iron,.029);
      m.box([0,.166,.134],[.322,.052,.044],P.glass);
      if(m.fine) {
        m.box([0,.195,.053],[.476,.052,.262],paint,.013);
        studs(m,[-.282,.097,-.139],[.282,.097,-.139],6,.016);
      }
    });
  }
  const rack=l*.5-.313;
  const storage=n<=2?1:n===3?2:3;
  const packY=Math.max(h+.083,tail);
  for(const k of sides) {
    const x=q*.392*k;
    if(m.mid) {
      m.rod([x,tail+.079,-rack+.23],[x,tail+.079,-rack+.853],.081,P.iron,8);
      m.rod([x,tail+.079,-rack+.171],[x,tail+.079,-rack+.234],.117,P.earth,8);
      m.box([k*inner*.374,brow+.152,tip-.007],[.133,.128,.178],P.iron,.022);
      for(const i of [-1,1]) {
        m.rod([k*inner*.374+i*.065,brow+.144,tip+.033],[k*inner*.374+i*.065,brow+.052,tip+.171],.026,P.steel,5);
      }
      m.beam([k*inner*.374-.073,brow+.052,tip+.177],[k*inner*.374+.073,brow+.052,tip+.177],.052,.049,P.worn);
      studs(m,[k*(q*.5-.199),y+.004,deckStart-.225],[k*(q*.5-.19),y+.004,deckStart-.828],6);
      if(n<4) m.beam([k*q*.321,y-.046,deckStart],[k*inner*.358,brow+.184,tip],.034,.041,P.worn);
    }
    const a=light?.19:.293;
    if(n===1 && k<0) continue;
    if(storage<3 || k>0) {
      m.rod([x,packY+.119,-rack+.108],[x,packY+.119,-rack+.724],a*.71,P.undercoat,m.n(13,7,5));
      if(m.mid) for(const t of [.2,.661]) {
        m.rod([x,packY+.119,-rack+t],[x,packY+.119,-rack+t+.045],a*.754,P.worn,9);
      }
    } else {
      baggage(m,[x,packY+.136,-rack+.414],[.419,.271,.723],P.moss);
    }
  }
  const ventZ=rear+.49;
  m.box([0,tail+.023,ventZ],[inner*.674,.065,.631],P.iron,.017);
  if(m.mid) for(let j=0;j<7;j++) m.box([0,tail+.06,ventZ+(j-3)*.076],[inner*.627,.031,.042],P.steel);
  if(n>1) {
    const z=rear-.083;
    m.box([0,tail-.153,z],[q*.76,.193,.24],P.darkOlive);
    if(n===2 || n===4) blanket(m,[-q*.35,tail+.058,z],[q*.35,tail+.058,z],.13,P.canvas);
    else baggage(m,[0,tail+.078,z],[q*.688,.289,.32],heavy?P.earth:P.ochre);
    if (m.mid) m.rod([q*.426,tail-.143,rear+.111],[q*.426,tail-.162,rear-.232],.084,P.rust,8);
  }
  if(m.mid && n>=4) {
    // A removable rolled cover along the front slope changes sides by class.
    const z=tip-nose*.321, a=brow+.168+(y-brow-.168)*.293;
    if(!heavy && n!==6) blanket(m,[-inner*.307,a+.106,z],[inner*.307,a+.106,z],.119,P.darkOlive);
    if(heavy || n===6) for(let i=0;i<5;i++) {
      m.place([(i-2)*.238,a+.048,z],[Math.atan2(y-brow,nose),0,0],()=>{
        m.box([0,0,0],[.208,.081,.337],P.tread);
        m.box([0,.038,0],[.063,.045,.346],P.iron);
      });
    }
  }
  if(m.fine && !light) {
    const edge=inner*.267;
    studs(m,[-edge,brow+.089,tip-.036],[edge,brow+.089,tip-.036],9,.019,P.worn);
    for(const k of sides) {
      const x=k*(q*.5-lean);
      m.rod([x,y+.027,-.732],[x,y+.024,.676],.023,P.belt,6);
      m.rod([x,y+.026,.676],[x,y+.026,.868],.047,P.iron,7);
    }
  }
}

function fenders(m:Sculpt,s:Shape) {
  const {width:w,length:l,height:h,level:n,heavy,light,belt,paint}=s;
  const y=h+.045;
  const guard = heavy ? n>=5 : !light && n>=6;
  const continuous = light ? n!==1 && n!==6 : n!==1;
  for(const k of sides) {
    const x=(w-belt)*.5*k;
    const a=l*.461;
    const depth=belt+.104;
    if(continuous) {
      m.box([x,y,0],[depth,.091,a*2],P.darkOlive,.017);
      m.box([x,y+.048,0],[depth*.964,.038,a*2],paint);
    }
    if(!guard || n!==7) {
      for(const u of sides) {
        m.box([x,y,u*(a-.327)],[depth,.095,.705],paint,.026);
        m.beam([x,y,u*(a-.038)],[x,y-.359,u*(a+.247)],depth,.091,paint);
        if(u>0) {
          m.box([x,y+.051,a-.225],[depth*.68,.014,.174],light?P.ivory:P.worn);
          lamp(m,x,y+.176,a-.023,light?.088:.121,n>=4);
          m.box([x,y+.117,a-.093],[.153,.125,.159],P.iron);
        } else if(m.mid) m.box([x,y-.152,-a-.178],[.166,.084,.093],P.scarlet);
      }
    }
    if(continuous) {
      const qty=heavy && n>=2 ? 3 : n>=3 ? 2 : 1;
      for(let j=0;j<qty;j++) {
        const z= -a+.911+j*(light?.608:.722);
        const raised=heavy && n<=4;
        const bh=raised?.479:light?.235:.313;
        m.box([x,y+.066+bh*.5,z],[belt*.95,bh,light?.557:.681],raised?P.green:paint,.027);
        if(m.mid) {
          m.box([x,y+.088+bh,z],[belt,.052,light?.589:.719],raised?P.moss:P.darkOlive,.013);
          m.box([x+k*belt*.471,y+bh*.83,z],[.05,.129,.072],P.worn);
        }
      }
      if(heavy) {
        // A stepped shoulder spreads out in front of the side bins.
        const lower=y+.063;
        const edge=n===1?x-k*.093:x;
        if(n===4 || n===3 || n===7) {
          const start=n===4?.748:.603;
          m.panels([[start,belt*.931,.422,.079,lower+.212,edge],
            [a-.886,belt*.986,.537,.098,lower+.268,edge],
            [a-.428,belt*.912,.219,.075,lower+.108,edge],
            [a-.25,belt*.822,.093,.027,lower+.045,edge]],n===4?P.green:P.darkOlive,'z');
          if(m.mid) for(let j=0;j<3;j++)
            m.box([edge,lower+.516-.095*j,a-.857+.143*j],[belt*.702,.071,.061],P.iron);
        } else if(n!==2) {
          const z=n===1?-.036:.754;
          const long=n===1?1.87:1.04;
          m.panels([[lower,belt*.963,long,.136,z,edge],[lower+.259,belt*.96,long,.12,z,edge],
            [lower+.317,belt*.757,long-.124,.063,z-.054,edge]],P.green);
          if(m.mid) m.box([edge,lower+.294,z],[belt*.884,.097,.097],P.belt);
        }
        if(m.mid && n!==7) {
          const z=guard ? a-.391:a-.303;
          for(const j of [0,1]) {
            const dz=z-j*.193;
            const y0=y+(n===3||n===4? .234+.127*j:.075);
            m.box([edge,y0,dz],[belt*.847,.021,.109],j===0?P.ivory:P.scarlet);
          }
        }
      } else if(n>=3) {
        if(k>0) blanket(m,[x,y+.22,.585],[x,y+.22,a-.626],.153,light?P.wool:P.canvas);
        else baggage(m,[x,y+.225,.833],[belt*.849,.317,.751],light?P.web:P.ochre);
      }
      if(m.fine) studs(m,[k*(w*.5+.054),y,-a+.307],[k*(w*.5+.054),y,a-.314],18,.017,P.worn);
    }
    if(light) {
      const z=a-.038;
      m.beam([x,y+.047,z+.057],[x,y-.304,z+.327],depth*.414,.021,P.ivory);
      if(m.mid && n>=4) {
        const stop=n===6?.371:a-.881;
        m.rod([x+k*.184,y+.065,a-.605],[x+k*.184,y+.244,a-.622],.023,P.iron,5);
        m.rod([x+k*.184,y+.244,a-.622],[x+k*.184,y+.237,stop-.311],.022,P.sage,5);
        m.rod([x+k*.184,y+.237,stop-.311],[x+k*.184,y+.007,stop-.311],.023,P.iron,5);
      }
    }
    if(guard) {
      const split=n===7?4:heavy?5:6;
      const front=n===7?l*.487:a-.177;
      const bar=2*front/split;
      if(heavy) {
        m.box([k*w*.5,y-.018,0],[.162,.134,2*front],P.green,.023);
        if(n===6) m.box([k*(w*.5+.013),y-.288,0],[.11,.596,2*front-.217],P.undercoat);
      }
      const drop=heavy?(n===5?.363:n===6?.678:.684):(n===6?.371:.509);
      for(let i=0;i<split;i++){
        const z=-front+bar*(i+.5),end=i===0||i===split-1;
        const lo=y-drop+(end?.096:0);
        const tall=y+(n===7?.203:.061);
        const edge=k*(w*.5+.011);
        m.panels([[lo,.084,bar*.918,.034,z,edge],[tall-.084,.144,bar*.993,.049,z,edge],
          [tall,.143,bar*.974,.051,z,k*(w*.5-.034)]],heavy&&i%2===0 ? P.darkOlive:paint);
        if(m.mid) {
          for(const d of sides) m.box([edge+k*.064,tall-.117,z+d*bar*.295],[.04,.082,.139],P.undercoat);
          if(i===split-1) m.box([edge+k*.077,tall-.265,z],[.022,.177,.379],P.owner);
          if(heavy && n>5 && i===1) for (const j of sides) {
            m.place([edge+k*.063,(tall+lo)*.5-.033,z+j*.093],[-.227,0,-k*.063],()=>{
              m.box([0,0,0],[.021,tall-lo-.133,.123],j===1?P.ivory:P.scarlet);
            });
          }
          studs(m,[edge+k*.05,lo+.064,z-bar*.366],[edge+k*.05,lo+.064,z+bar*.366],4);
        }
      }
    }
  }
}

function turret(m:Sculpt,s:Shape) {
  const {level:n,deck:y,cabin:z,roofWidth:w,roofHeight:h,roofLength:d,style,light,heavy}=s;
  const x = light ? (n===4?-.187:n<3?.114:.028) : heavy && n<=3 ? -.061 : 0;
  const top = y+h+.117;
  const tint = heavy ? P.darkOlive : light ? P.fern : P.moss;
  const base=y+.083;
  const yoke = base + h*.474;
  m.joint('Turret',[x,base,z],()=>{
    const stepped = style==='upright' || style==='hex';
    const curved = style==='round' || style==='cast';
    m.rod([x,y-.024,z],[x,base+.061,z],w*.476,P.iron,m.n(22,12,8),w*.446);
    if(light && n<4) {
      // A riveted drum, eccentric to the driver's blister. Hexagonal
      // facets on the last interwar model catch the light very differently.
      const facets=n===3?8:12;
      m.oval([[base,w*.461,d*.474,z,x],[base+.075,w*.509,d*.526,z,x],
        [top-.131,w*.48,d*.476,z-.027,x],[top-.039,w*.423,d*.446,z-.059,x],
        [top,w*.414,d*.42,z-.061,x]],tint,'y',m.far?6:facets,false);
      m.rod([x,top-.117,z-.037],[x,top-.087,z-.044],w*.479,P.ivory,m.far?6:facets,w*.468);
      if(m.fine) for(let j=0;j<facets;j++) {
        const a=j*TAU/facets;
        const u=Math.cos(a), v=Math.sin(a);
        studs(m,[x+w*.504*u,base+.149,z+d*.521*v],[x+w*.484*u,top-.183,z+d*.482*v-.024],5,.017);
      }
    } else if(heavy && n===7) {
      // The late broad crown has a distinct pentagonal bustle.
      m.panels([[base,w*.826,d*.96,.294,z-.093,x],[base+.163,w,d,.328,z-.046,x],
        [top-.279,w*.97,d*.961,.493,z-.073,x],[top-.056,w*.801,d*.798,.43,z-.18,x],
        [top,w*.712,d*.779,.391,z-.192,x]],tint);
      m.box([x,yoke,z-d*.486],[w*.618,h*.637,.466],P.green,.067);
    } else if(curved) {
      const dome=style==='cast';
      m.oval([[base,w*.392,d*.404,z,x],[base+.092,w*.497,d*.458,z,x],
        [yoke,w*.513,d*.5,z-.054,x],[top-.161,w*.447,d*.444,z-.082,x],
        [top-.042,w*(dome?.342:.384),d*.39,z-.111,x],[top,w*.27,d*.307,z-.115,x]],
        tint,'y',m.n(22,13,7));
    } else {
      const cut=style==='upright'?.121:style==='hex'?.23:.222;
      const lo=w*cut;
      const profile:Slice[]=[
        [base,w*.919,d*.92,lo,z,x],[base+.127,w,d,lo,z-.018,x],
        [top-.111,w*(stepped?.912:.732),d*(stepped?.931:.758),w*.171,z-(stepped?.056:.239),x],
        [top,w*(stepped?.791:.64),d*(stepped?.86:.682),w*.133,z-(stepped?.096:.279),x]];
      m.panels(profile,tint);
      if(style==='wedge') {
        m.box([x,yoke,z-d*.489],[w*.67,h*.631,.344],P.undercoat,.06);
        m.box([x,top-.161,z-d*.47],[w*.649,.146,.391],P.green,.037);
      }
    }

    // The asymmetric hatch, handrails and roundel remain visible in plan.
    const hatch:V=[x+w*(n===1?.021:.116),top,z-d*.123];
    const radius=light?.215:heavy?.331:.29;
    const ringHeight=heavy?(n<4?.247:.154):n===1?.199:(n===4 || n===6)?.165:.107;
    m.rod(hatch,plus(hatch,[0,ringHeight,0]),radius*1.094,P.darkOlive,m.n(14,9,6));
    m.rod(plus(hatch,[0,ringHeight-.008,0]),plus(hatch,[0,ringHeight+.063,0]),radius,tint,m.n(14,9,6));
    m.rod(plus(hatch,[0,ringHeight+.061,0]),plus(hatch,[0,ringHeight+.074,0]),radius*.7,P.owner,m.n(12,8,5));
    if(heavy) {
      // Scalloped observation crown, second lid and a cast roof spine.
      if(m.mid) for(let i=0;i<10;i++) {
        const a=TAU*(i+.5)/10;
        m.place(plus(hatch,[Math.sin(a)*radius*1.078,ringHeight*.61,Math.cos(a)*radius*1.078]),[0,a,0],()=>{
          m.box([0,0,0],[.151,ringHeight*.527,.074],P.iron,.022);
          m.box([0,.021,.036],[.127,ringHeight*.26,.03],P.sky);
        });
      }
      const dx=x-w*.157;
      const dz=z-d*.198;
      if(n>2) {
        m.rod([dx,top-.067,dz],[dx,top+.077,dz],radius*.834,P.iron,m.n(13,9,6));
        m.rod([dx,top+.076,dz],[dx,top+.111,dz],radius*.744,P.green,m.n(13,9,6));
        if(m.mid) m.box([dx,top+.112,dz],[.302,.039,.061],P.worn);
      }
      m.panels([[top-.189,.299,d*.542,.094,z,x],[top+.045,.181,d*.43,.045,z-.098,x]],P.green);
      if(n>=5) for(const sign of sides) {
        const u=x+w*.165*sign;
        m.beam([u,top-.062,z+d*.281],[u*1.092,yoke+.131,z+d*.448],.193,.116,P.green);
      }
    } else if(light) {
      // Racing pennant across the lid and paired glazed sights.
      m.rod(plus(hatch,[0,ringHeight+.073,0]),plus(hatch,[0,ringHeight+.087,0]),radius*.377,P.ivory,m.n(12,8,5));
      if(n>=3) for(const sign of sides) {
        m.box([x+sign*.122,top-.018,z+.239],[.167,.152,.173],P.laurel,.029);
        if(m.mid) m.box([x+sign*.122,top+.016,z+.333],[.123,.067,.028],P.glint);
      }
    } else if(m.mid) {
      // The oblong raised roof ventilator is shared by the medium series.
      m.panels([[top-.069,.453,.213,.063,z+.281,x+.157],[top+.061,.374,.207,.059,z+.266,x+.157]],P.green);
      for(let j=0;j<4;j++) m.box([x+.043+j*.073,top+.067,z+.266],[.038,.016,.148],P.iron);
    }
    if(n>=2) {
      const side=x-w*.206;
      m.box([side,top+.036,z+.109],[.195,.144,.247],P.darkOlive,.024);
      m.box([side,top+.108,z+.176],[.18,.065,.132],P.glass);
      if(m.mid && n>=4) {
        const mast:V=[x-w*.177,top,z-d*.279];
        m.rod(mast,plus(mast,[0,.184,0]),.054,P.iron,8);
        m.rod(plus(mast,[0,.144,0]),plus(mast,[-.052,.967,-.286]),.014,P.steel,5,.008);
      }
    }
    if(m.mid) for(const side of sides) {
      const e=x+side*w*.5;
      const k=e+side*.059;
      m.box([e-side*.083,yoke,z-.106],[.189,.225,.521],P.darkOlive,.048);
      m.box([e+side*.016,yoke+.034,z-.106],[.022,.114,.341],P.owner);
      m.box([e+side*.017,yoke+.136,z-.106],[.075,.045,.528],tint);
      if(heavy && n>4) {
        // External gallery with slotted handrails.
        const lower=base+.128, upper=top-.169;
        const center=e-side*.056;
        m.box([center,lower,z-d*.33],[.363,.11,d*.396],P.green,.023);
        for(let i=0;i<4;i++) {
          const sz=z-d*(.153+i*.119);
          m.beam([center+side*.151,lower,sz],[center+side*.094,upper,sz],.045,.044,P.iron);
        }
        m.rod([center+side*.098,upper,z-d*.517],[center+side*.098,upper,z-d*.143],.052,P.sage,6);
        if(n===6) baggage(m,[center,lower+.196,z-d*.339],[.32,.314,d*.291],P.canvas);
        else if(n===7) m.box([center,lower+.21,z-d*.339],[.322,.399,d*.344],P.undercoat,.043);
      }
      if(heavy && n<=4) {
        m.box([e,yoke+.054,z-d*.304],[.357,.35,.544],P.undercoat,.037);
        m.box([e,yoke+.235,z-d*.304],[.372,.062,.559],P.moss);
      }
      if(m.fine) {
        m.rod([k,yoke-.166,z-.307],[k,yoke-.166,z+.234],.018,P.worn,5);
        for(const t of [-.307,.234]) m.rod([k,yoke-.166,z+t],[e-side*.131,yoke-.166,z+t],.019,P.steel,5);
        if(side>0) for(let i=0;i<6;i++) {
          const t=TAU*i/6;
          const pt=plus(hatch,[radius*.833*Math.cos(t),ringHeight+.063,radius*.833*Math.sin(t)]);
          m.rod(pt,plus(pt,[0,.023,0]),.022,P.worn,5);
        }
        if(stepped && !light) studs(m,[e-side*.016,base+.173,z-d*.273],[e-side*.016,base+.173,z+d*.237],9);
      }
    }
    if(n===2 || n===5 || n===7 || (light && n===4)) {
      const rear=z-d*.466;
      m.box([x,yoke-.122,rear],[w*.67,.143,.537],P.iron,.029);
      if(light && (n===2 || n===4)) {
        const a:V=[x,yoke+.055,rear];
        m.rod(a,plus(a,[0,0,-.165]),.286,P.tyre,m.n(15,9,6));
        m.rod(plus(a,[0,0,-.166]),plus(a,[0,0,-.211]),.204,P.laurel,m.n(13,8,5));
        m.rod(plus(a,[0,0,-.209]),plus(a,[0,0,-.241]),.084,P.steel,7);
      }
      else if(n===7) baggage(m,[x,yoke+.084,rear-.056],[w*.577,.286,.37],P.ochre);
      else blanket(m,[x-w*.342,yoke+.081,rear-.119],[x+w*.342,yoke+.081,rear-.119],.149,P.canvas);
    }
    const front=z+d*.435;
    const extension=(light?.581:heavy?1.194:.947)+n*(light?.167:.231);
    const r=light?.069:heavy?.125:.098;
    const tip:V=[x,yoke+extension*.052,front+extension];
    m.joint('Gun',[x,yoke,front],()=>{
      if(curved) m.ball([x,yoke,front],[r*3.018,r*2.568,r*2.423],P.darkOlive,m.n(16,9,6));
      else m.box([x,yoke,front],[r*5.916,r*4.143,r*4.664],P.undercoat,.073);
      m.rod([x,yoke,front],[x,yoke+.038,front+extension*.376],r*1.724,tint,m.n(14,8,5),r*1.194);
      m.rod([x,yoke+.03,front+extension*.317],tip,r,P.iron,m.n(12,7,5),r*.844);
      if(m.mid) {
        m.rod(plus(tip,[0,-.015,-.201]),tip,r*1.081,n>=5?P.green:P.steel,9);
        m.rod(tip,plus(tip,[0,0,.007]),r*.62,P.soot,8);
        m.rod([x,yoke+.037,front+extension*.367],[x,yoke+.043,front+extension*.397],r*1.304,P.worn,9);
      }
      m.joint('Muzzle',tip);
    });
  });
}
