import { Sculpt, sides, type V, type Slice, TAU } from './sculpt';
import { P } from './paints';
import { baggage, blanket, fender, lamp, runningGear, studs, tyre, windscreen } from './coachwork';

/** The Marlow series. Same ivory fender flash, pilot lamps and rear
 * luggage rack as the short coachbuilt body gives way to a low wedge. */
export function scout(m: Sculpt, level: number) {
  switch (level) {
    case 1: case 2: return roadster(m, level === 2);
    case 3: return patrol(m);
    case 4: case 5: return longScout(m,level === 5);
    default: throw Error('Invalid scout level ' + level);
  }
}

function grille(m: Sculpt, width: number, height: number, y: number, z: number, polished: boolean) {
  m.box([0,y,z],[width,height,.088],polished?P.brass:P.undercoat,.043);
  m.box([0,y,z+.05],[width*.873,height*.876,.04],P.soot,.018);
  if (!m.mid) return;
  if (polished) {
    for(let i=-6;i<=6;i++) m.box([i*width*.062,y,z+.075],[.012,height*.802,.019],P.steel);
    m.rod([0,y+height*.48,z],[0,y+height*.61,z],.05,P.brass,8);
    m.rod([0,y+height*.6,z],[0,y+height*.627,z],.067,P.nickel,8);
  } else {
    for(let i=-3;i<=3;i++) m.place([0,y+i*.11*height,z+.094],[.45,0,0],() =>
      m.box([0,0,0],[width*.86,.048,.095],P.green));
  }
  studs(m,[-width*.42,y+height*.46,z+.047],[width*.42,y+height*.46,z+.047],6,.014);
}

function roadster(m: Sculpt, enclosed: boolean) {
  const x = enclosed ? .84 : .802, r = enclosed ? .483 : .444;
  const front=1.365, rear=-1.24;
  const olive=enclosed ? P.green : P.darkOlive;
  runningGear(m,[rear,front],x,r,enclosed ? .278 : .202,olive,!enclosed);
  m.box([0,.511,0],[1.17,.257,3.54],P.iron,.035);
  m.box([0,.71,-.19],[1.37,.208,3.37],olive,.057);
  m.panels([[.72,1.51,2.162,.125,-.682],[1.23,1.48,2.12,.156,-.702],
    [1.32,1.406,2.039,.11,-.687]],olive);
  // Long faceted bonnet narrows toward the radiator shell.
  m.panels([[.267,.973,.61,.087,1.076],[.557,.954,.597,.103,1.072],
    [1.732,.831,.572,.125,1.048],[1.868,.82,.556,.121,1.044]],P.green,'z');
  grille(m,.801,.665,1.01,1.898,!enclosed);
  for (const sign of sides) {
    const sx=sign*x;
    for(const z of [front,rear]) fender(m,sx,r,z,r+.06,.381,olive,z>0);
    m.box([sx,.56,.05],[.363,.068,1.695],P.worn,.027);
    if (m.mid) {
      for (let i=0;i<3;i++) m.box([sx+(i-1)*.075,.596,0],[.035,.012,1.55],P.iron);
      m.rod([sx,r+.18,1.48],[sx*.79,1.328,1.589],.025,P.iron,5);
      lamp(m,sx*.79,1.253,1.664,.134,enclosed);
      m.beam([sx*.83,.783,-1.622],[sx,.976,-1.769],.055,.052,P.iron);
      m.box([sx,.941,-1.779],[.19,.132,.061],P.iron,.015);
      m.box([sx,.946,-1.815],[.162,.095,.044],P.scarlet,.019);
      m.box([sx,.979,-1.818],[.164,.036,.051],P.nickel);
      baggage(m,[sx,.78,-.125],[.343,.355,.681],P.ochre);
      m.box([.754*sign,1.157,-.13],[.023,.038,.251],P.brass,.008);
      m.beam([.693*sign,1.319,.311],[.747*sign,.802,.328],.028,.026,P.undercoat);
      m.beam([.703*sign,1.293,-.591],[.747*sign,.849,-.602],.026,.028,P.undercoat);
      for (let i=0;i<(m.fine ? 10 : 4);i++) {
        const z=1.37-i*.058, w=.483-.044*(z-.5);
        m.rod([sign*w,.937,z],[sign*(w-.009),1.197,z-.033],.014,P.undercoat,4);
      }
    }
    if (m.fine) {
      m.rod([sx,.481,1.67],[sx,.481,2.038],.045,P.iron,7);
      m.rod([sx,.466,-1.68],[sx,.498,-1.967],.045,P.iron,7);
      m.rod([.702*sign,1.44,.192],[.951*sign,1.668,.203],.015,P.brass,5);
      m.rod([.951*sign,1.668,.185],[.951*sign,1.668,.233],.068,P.steel,10);
      studs(m,[sign*.741,1.207,-1.58],[sign*.741,1.207,.229],10,.017);
    }
  }
  for(const z of [2.019,-1.936]) m.box([0,.527,z],[1.832,.092,.102],P.iron,.022);
  if (m.mid) {
    m.beam([0,1.381,.406],[0,1.333,1.821],.021,.014,P.worn);
    for(const z of [.633,1.48]) {
      const row = 1.073-.024*(z-.6);
      m.box([0,row+.292,z],[.71,.034,.054],P.belt);
      for(const s of sides) m.beam([s*.341,row+.293,z],[s*.453,row+.16,z],.04,.061,P.belt);
    }
  }

  if (enclosed) {
    m.panels([[1.26,1.51,1.781,.114,-.483],[1.886,1.34,1.587,.114,-.5],
      [1.945,1.262,1.52,.087,-.514]],P.green);
    windscreen(m,[0,1.394,.398],[0,1.786,.329],1.169,P.worn);
    for(const s of sides) {
      m.place([s*.722,1.6,-.119],[0,0,s*.138],()=>{
        m.box([0,0,0],[.026,.371,.574],P.glass);
        m.box([0,.129,0],[.03,.095,.566],P.sky);
        m.box([0,.202,0],[.044,.033,.636],P.worn);
      });
      if(m.mid) m.box([s*.711,1.504,-.838],[.032,.168,.363],P.undercoat,.013);
      studs(m,[s*.681,1.864,-1.101],[s*.681,1.864,.121],7);
    }
    m.box([0,1.949,-.463],[.676,.084,.712],P.darkOlive,.039);
    m.box([0,1.991,-.463],[.625,.022,.666],P.moss);
    m.box([0,2.005,-.405],[.143,.013,.516],P.owner);
  } else {
    // Open-sided fabric roof over a leather bench. Leave a real opening.
    m.box([0,1.336,-.694],[1.195,.297,.203],P.belt,.053);
    m.box([0,1.302,-.161],[1.104,.126,.658],P.hide,.031);
    for(const sign of sides) for(const [a,b] of [[.391,.225],[-1.42,-1.19]]) {
      m.rod([.678*sign,1.226,a],[.647*sign,1.97,b],.025,P.brass,6);
      if(m.mid) m.rod([.676*sign,1.338,-1.313],[.676*sign,1.91,-.637],.019,P.hide,5);
    }
    windscreen(m,[0,1.341,.394],[0,1.828,.25],1.283,P.brass);
    m.panels([[1.881,1.571,1.804,.16,-.536],[1.964,1.518,1.793,.134,-.524],
      [2.067,1.094,1.296,.177,-.565]],P.canvas);
    if (m.mid) {
      for(const z of [-1.25,-.674,.179]) for (const s of sides) {
        m.beam([0,2.071,z*.894-.054],[.564*s,2.064,z*.9-.056],.021,.016,P.linen);
        m.beam([.564*s,2.064,z*.9-.056],[.772*s,1.963,z],.019,.017,P.linen);
        m.face([[.77*s,1.966,z-.086],[.77*s,1.966,z+.12],[.8*s,1.864,z+.025]],P.ochre,[s,0,0]);
      }
    }
    m.box([0,1.179,-1.764],[.503,.136,.018],P.owner);
  }
  m.box([0,1.315,-1.648],[1.541,.066,.379],P.undercoat);
  if (m.mid) for(const s of sides) {
    m.beam([s*.61,.96,-1.77],[s*.61,1.301,-1.827],.055,.055,P.worn);
    m.box([s*.71,1.419,-1.771],[.042,.206,.041],P.iron);
    m.box([s*.659,1.485,-1.806],[.107,.046,.048],P.brass);
    m.box([s*.595,.751,-1.766],[.131,.217,.022],P.belt);
    m.box([s*.595,.778,-1.784],[.104,.038,.023],P.worn);
    if(enclosed) m.box([s*.261,1.613,-1.379],[.364,.177,.081],P.glass);
  }
  blanket(m,[-.712,1.497,-1.628],[.712,1.497,-1.628],.174,enclosed?P.ochre:P.canvas);
  m.place([0,.888,-1.877],[0,Math.PI/2,0],()=>tyre(m,0,0,0,r*.805,.183,olive,!enclosed));
  // A small enamel badge remains visible from above.
  m.box([0,1.368,.952],[.25,.019,.193],P.owner);
  if (m.mid) {
    m.box([0,1.381,.952],[.041,.009,.12],P.ivory);
    for(const s of sides) {
      m.rod([s*.673,1.29,.341],[s*.706,1.29,-1.321],.021,P.worn,6);
      m.box([s*.742,.919,.241],[.064,.145,.081],P.iron);
      m.box([s*.753,1.208,.241],[.065,.124,.081],P.iron);
    }
  }
  m.joint('Muzzle',[0,1.212,1.967]);
}

function patrol(m: Sculpt) {
  runningGear(m,[-1.435,1.442],.93,.536,.361,P.green);
  m.box([0,.631,-.061],[1.412,.348,3.911],P.undercoat,.027);
  m.panels([[.662,1.763,4.105,.171,0],[1.227,1.732,4.101,.152,0],[1.44,1.587,3.967,.13,-.062]],P.green);
  m.panels([[1.214,1.681,2.526,.13,-.449],[1.961,1.471,2.094,.154,-.527],
    [2.023,1.402,2.03,.177,-.548]],P.green);
  m.box([0,1.491,1.221],[1.262,.126,1.372],P.moss,.049);
  m.panels([[1.958,1.545,2.131,.203,-.527],[2.043,1.502,2.128,.19,-.527]],P.moss);
  grille(m,1.009,.774,1.046,2.024,false);
  windscreen(m,[0,1.554,.705],[0,1.879,.567],1.195,P.worn);
  m.joint('Turret',[0,2.061,-.53],()=>{
    const z=-.53;
    m.rod([0,2.027,z],[0,2.121,z],.579,P.iron,m.n(18,10,6));
    m.rod([0,2.101,z],[0,2.501,z],.514,P.green,m.n(16,10,6),.442);
    m.rod([0,2.471,z],[0,2.533,z],.474,P.moss,m.n(16,10,6));
    m.rod([0,2.531,z],[0,2.582,z],.327,P.darkOlive,m.n(12,9,5));
    m.box([0,2.583,z],[.125,.026,.477],P.owner);
    if(m.mid) for(let i=0;i<7;i++) {
      const t=TAU*i/7;
      m.place([.482*Math.sin(t),2.321,z+.482*Math.cos(t)],[0,t,0],()=>{
        m.box([0,0,0],[.218,.092,.036],P.glass);
        m.box([0,.059,0],[.24,.039,.078],P.worn);
      });
    }
    m.joint('Muzzle',[0,2.358,.051]);
  });
  for (const s of sides) {
    const x=s*.963;
    for(const z of [-1.435,1.442]) {
      fender(m,x,.536,z,.626,.487,P.moss,z>0);
      m.box([x,1.223,z],[.496,.078,.565],P.green);
    }
    m.box([x,.674,-.132],[.451,.074,1.541],P.undercoat);
    baggage(m,[x,.927,-.154],[.394,.46,1.225],P.darkOlive,P.iron);
    m.box([x,1.164,-.154],[.426,.061,1.278],P.moss,.024);
    m.place([s*.795,1.654,-.056],[0,0,s*.14],()=>{
      m.box([0,0,0],[.049,.453,.837],P.undercoat);
      m.box([s*.02,.062,.032],[.049,.199,.693],P.glass);
      if (m.mid) m.box([s*.036,.18,0],[.092,.07,.83],P.moss,.018);
    });
    if(m.far) continue;
    lamp(m,x*.924,1.337,1.625,.152,true);
    m.box([x,1.253,-1.729],[.192,.12,.099],P.scarlet);
    m.box([x,1.249,-1.63],[.196,.128,.183],P.iron);
    for(const z of [-1.15,-.784]) m.box([s*.791,1.65,z],[.057,.15,.166],P.darkOlive);
    for (const z of [-.443,.201]) m.box([s*1.168,.934,z],[.035,.166,.133],P.brass,.014);
    m.box([s*.932,1.268,1.481],[.187,.028,.534],P.ivory);
    m.rod([s*.609,1.556,1.851],[s*.611,1.558,.771],.019,P.steel,5);
    studs(m,[s*.881,1.205,-1.764],[s*.881,1.205,1.791],16,.024);
    studs(m,[s*.721,1.947,-1.382],[s*.721,1.947,.351],9,.023);
    studs(m,[s*.861,1.331,-.557],[s*.762,1.931,-.576],6,.021);
  }
  blanket(m,[-.711,1.767,-1.811],[.711,1.767,-1.811],.221);
  m.box([0,.617,2.091],[2.157,.102,.164],P.iron,.041);
  m.box([0,1.309,-2.059],[1.622,.434,.265],P.undercoat,.055);
  m.box([0,1.553,-1.667],[1.577,.091,.582],P.moss,.027);
  if(m.mid) {
    for(let i=0;i<7;i++) m.box([0,1.557,1.265+i*.078],[.852,.031,.034],P.undercoat);
    studs(m,[-.632,1.426,1.931],[.632,1.426,1.931],8);
  }
}

function scoutCrown(m: Sculpt, wedge: boolean) {
  const z = wedge ? -.128 : -.301, y = wedge ? 1.596 : 1.923;
  m.joint('Turret',[0,y,z],()=>{
    m.rod([0,y-.078,z],[0,y+.045,z],.694,P.iron,m.n(18,11,7));
    const h=wedge ? .508 : .632;
    const plates: Slice[] = wedge ?
      [[y,1.768,1.871,.35,z],[y+.168,1.889,1.824,.39,z-.035],[y+h,1.297,1.353,.349,z-.161]] :
      [[y,1.515,1.716,.235,z],[y+.513,1.356,1.53,.237,z-.08],[y+h,1.228,1.421,.269,z-.143]];
    m.panels(plates,wedge ? P.green : P.darkOlive);
    const roof=y+h;
    m.rod([.177,roof-.008,z-.18],[.177,roof+.119,z-.18],.353,P.undercoat,m.n(14,9,6));
    m.rod([.177,roof+.113,z-.18],[.177,roof+.162,z-.18],.327,P.moss,m.n(14,9,6));
    m.box([.187,roof+.158,z-.151],[.146,.029,.447],P.owner);
    if (m.mid) {
      m.box([-.32,roof+.07,z+.087],[.246,.155,.224],P.green,.023);
      m.box([-.32,roof+.073,z+.201],[.193,.072,.037],P.glass);
      for(const s of sides) {
        const x=s*(wedge?.832:.733);
        m.box([x,y+.231,z-.15],[.107,.122,.439],P.iron,.029);
        m.box([x,y+.298,z-.15],[.137,.061,.477],P.moss,.017);
        studs(m,[x,y+.134,z-.55],[x,y+.14,z+.54],7);
      }
      m.rod([-.445,roof,z-.512],[-.445,roof+.157,z-.512],.064,P.iron,8);
      m.rod([-.445,roof+.157,z-.512],[-.493,roof+.869,z-.811],.013,P.steel,5,.008);
    }
    m.joint('Gun',[0,y+.27,z+.715],()=>{
      m.box([0,y+.27,z+.737],[.474,.355,.491],P.undercoat,.061);
      m.rod([0,y+.27,z+.837],[0,y+.333,z+1.316],.139,P.green,9,.096);
      const tip: V=[0,y+.377,z+(wedge ? 2.441:2.068)];
      m.rod([0,y+.329,z+1.244],tip,.079,P.iron,m.n(12,7,5),.059);
      if(m.mid) m.rod([0,tip[1]-.005,tip[2]-.162],tip,.089,P.steel,8);
      m.joint('Muzzle',tip);
    });
  });
}

function longScout(m: Sculpt, wedge: boolean) {
  const axles=wedge ? [-2.121,-.763,.721,2.088] : [-1.907,-.578,1.687];
  const r=wedge ? .579 : .607, half=wedge ? 1.098 : .968;
  const upper=wedge ? 1.574 : 1.9;
  runningGear(m,axles,half,r,.419,P.darkOlive);
  const hull: Slice[] = wedge ? [
    [-2.886,1.622,.434,.167,1.134],[-2.401,1.981,.938,.168,1.041],
    [-1.872,2.107,1.086,.199,1.031],[.945,2.137,1.132,.15,1.008],
    [1.672,1.998,.904,.164,.981],[2.665,1.927,.472,.141,.954],[2.966,1.791,.142,.043,.977],
  ] : [
    [-2.563,1.683,.728,.107,1.243],[-2.248,1.872,1.133,.171,1.128],
    [-1.393,1.978,1.403,.146,1.167],[.79,1.974,1.425,.239,1.184],
    [1.37,1.811,1.019,.151,.992],[2.078,1.681,.724,.129,.948],[2.496,1.482,.303,.105,.792],
  ];
  m.panels(hull,P.green,'z');
  if (wedge) {
    windscreen(m,[0,1.369,1.996],[0,1.54,1.324],1.254,P.moss,2);
    m.box([0,1.06,2.7],[.542,.061,.099],P.darkOlive);
  } else {
    windscreen(m,[0,1.544,1.339],[0,1.851,.905],1.164,P.moss);
    m.box([0,.661,2.461],[1.623,.106,.183],P.iron,.027);
    grille(m,.778,.263,.796,2.47,false);
  }

  for(const s of sides) {
    const x=half*s, edge=(half+.302)*s;
    const nose=wedge ? 2.456 : 1.974;
    const l=wedge ? 5.254 : 4.66;
    m.box([x,1.292,-.125],[.613,.134,l],P.green,.032);
    for(const z of [1,-1]) {
      const start=z<0 ? -l*.5-.125 : l*.5-.125;
      const end = start+(z>0 ? .437 : -.254);
      m.beam([x,1.294,start-.05*z],[x,.893,end],.613,.133,P.green);
      if(m.mid && z<0) {
        m.beam([x,1.283,start],[x,1.044,end+.18],.585,.269,P.darkOlive);
        m.box([x,.88,end+.024],[.499,.082,.141],P.iron);
      }
      if(z>0) {
        m.beam([x,1.362,start-.015],[x,.977,start+.431],.182,.035,P.ivory);
        m.box([x,1.37,start-.446],[.186,.027,.905],P.ivory);
      }
    }
    if (wedge) {
      for (let k=0;k<4;k++) {
        const z=1.927-k*1.314;
        m.place([edge,1.032,z],[0,0,s*.119],()=>{
          m.panels([[.0,.078,1.301,.014],[.313,.087,1.257,.038]],k%2?P.moss:P.green);
          m.box([0,-.026,0],[.082,.054,1.302],P.undercoat);
          studs(m,[s*.042,.261,-.55],[s*.042,.261,.512],6);
        });
      }
      m.panels([[1.355,.575,1.073,.086,-1.908,x*.912],[1.619,.457,.942,.074,-1.857,x*.903]],P.green);
      if (m.mid) {
        m.box([x*.893,1.518,-1.373],[.333,.062,.157],P.iron,.015);
        m.box([x,1.372,-1.044],[.21,.047,.325],P.undercoat);
        m.box([x,1.433,-1.056],[.024,.129,.291],P.steel);
      }
    } else {
      baggage(m,[x,.97,.526],[.451,.519,.812],P.darkOlive);
      m.box([x,1.371,-1.903],[.565,.065,1.293],P.iron);
      baggage(m,[x,1.562,-2.116],[.501,.346,.646]);
      blanket(m,[x,1.61,-1.737],[x,1.61,-1.186],.193,P.canvas);
    }
    m.box([x,1.367,nose],[.311,.116,.346],P.undercoat,.047);
    if(m.mid) {
      lamp(m,x,1.47,nose+.108,.132,true);
      m.box([x,1.233,-l*.5-.172],[.223,.122,.134],P.scarlet,.029);
      m.box([x,1.414,.009],[.291,.115,.808],P.darkOlive,.022);
      for (const z of [-.254,.258]) m.box([x,1.416,z],[.319,.148,.043],P.belt);
      const guard: V = [s*.746,1.379,nose-.144];
      m.beam(guard,[s*.746,1.207,nose-.144],.045,.061,P.iron);
      m.beam(guard,[s*.694,1.447,nose-.244],.043,.049,P.worn);
      m.beam([s*.694,1.447,nose-.244],[s*.646,1.456,nose-.693],.043,.049,P.worn);
      m.beam([s*.646,1.456,nose-.693],[s*.658,1.318,nose-.736],.04,.046,P.worn);
      if(wedge) {
        m.beam([s*.656,1.176,2.695],[s*.591,1.352,2.015],.027,.023,P.undercoat);
        studs(m,[s*.631,1.199,2.625],[s*.59,1.349,2.033],6);
      } else {
        m.beam([s*.723,1.299,2.089],[s*.643,1.499,1.335],.033,.026,P.undercoat);
        studs(m,[s*.678,1.32,2.056],[s*.61,1.495,1.376],6);
      }
      studs(m,[edge,1.29,-l*.5],[edge,1.29,l*.5-.12],18);
      studs(m,[s*.662,upper-.017,.774],[s*.669,upper-.026,-1.187],12);
    }
  }
  if(m.mid) {
    const y=wedge?1.57:1.824;
    m.place([0,y,-1.7],[wedge?-.088:-.194,0,0],()=>{
      m.box([0,0,0],[1.321,.078,.796],P.iron,.031);
      for(let i=0;i<8;i++) m.box([0,.055,i*.089-.31],[1.186,.065,.044],P.moss);
    });
    if(wedge) blanket(m,[-.799,1.646,-2.394],[.787,1.646,-2.394],.149,P.ochre);
    else baggage(m,[0,1.764,-2.303],[1.431,.316,.506],P.canvas);
  }
  scoutCrown(m,wedge);
}
