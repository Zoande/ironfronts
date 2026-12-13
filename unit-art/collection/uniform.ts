import { Sculpt, type V, type Slice, sides, plus, mix, TAU } from './sculpt';
import { P } from './paints';
import { ankleHeight, tailor } from './anatomy';
import { type Dress } from './portraits';

export function boot(m:Sculpt,d:Dress) {
  m.place([0,-ankleHeight,0],[0,0,0],()=>{
    const toe=.064;
    m.panels([[0,.133,.294,.046,toe],[.029,.146,.312,.049,toe],[.046,.134,.301,.045,toe]],
      [P.soot,P.bootEdge]);
    m.oval([[.04,.074,.164,toe],[.07,.075,.16,toe],[.103,.069,.136,toe-.013],
      [.119,.064,.109,.024],[.162,.064,.075,.008],[.183,.066,.071,0]],P.boot,'y',m.n(15,9,6));
    if(m.mid) {
      m.oval([[.052,.065,.064,.156],[.081,.066,.059,.156],[.094,.047,.044,.154]],d.leather,'y',10);
      if(m.fine) for(let j=0;j<4;j++) {
        const a:V=[-.033,.111+j*.012,.127-j*.012];
        m.rod(a,plus(a,[.067,0,0]),.0047,P.crease,5);
      }
    }
  });
}

export function calf(m:Sculpt,a:V,b:V,d:Dress) {
  const high=d.leggings!==undefined;
  const color=d.leggings ?? d.leather;
  const k=high?.367:.514;
  tailor(m,a,b,[[-.128,.074,.064],[.028,.084,.085],[.14,.079,.084],[.211,.092,.091],
    [k-.004,.089,.092],[k+.041,.067,.066],[k+.077,.064,.064]],d.trousers);
  tailor(m,a,b,[[k,.077,.081],[k+.031,.083,.086],[k+.087,.076,.08],
    [.766,.068,.07],[.934,.062,.07],[1.019,.051,.056]],color);
  if(!m.mid) return;
  const cuff=mix(a,b,k);
  m.rod(cuff,mix(a,b,k+.054),.085,high?d.trim:P.boot,10,.084);
  if(high) {
    for(let i=0;i<(m.fine?6:3);i++) {
      const t=k+.082+i*(m.fine?.078:.153);
      const y=mix(a,b,t), z=mix(a,b,t+.033);
      m.rod(y,z,.082-(t-k)*.031,d.leggings===P.web?P.crease:d.trim,10,.08-(t-k)*.031);
    }
  } else m.rod(mix(a,b,.772),mix(a,b,.824),.073,P.boot,10,.072);
}

export function thigh(m:Sculpt,a:V,b:V,d:Dress,cargo:boolean) {
  const flare=d.greatcoat?.108:.109;
  tailor(m,a,b,[[-.109,.079,.085],[.036,.109,.108],[.23,flare,.122],
    [.467,.108,.107],[.727,.084,.089],[.774,.094,.1],[.881,.083,.09],[1,.083,.086],
    [1.093,.065,.059],[1.157,.024,.026]],d.trousers);
  const s=Math.sign(a[0]);
  // Split skirt panels are carried by the corresponding thighs. A real
  // opening between the two panels lets the legs move independently.
  const length=d.greatcoat?.683:d.bulky?.365:.29;
  const n=m.n(18,12,7);
  const skirt=(k:number,r:number)=>{
    const at=mix(a,b,k);
    return Array.from({length:n},(_,i):V=>{
      const t=TAU*i/n;
      const x=Math.sign(Math.cos(t))*Math.abs(Math.cos(t))**.744;
      const z=Math.sign(Math.sin(t))*Math.abs(Math.sin(t))**.766;
      const fold=m.fine && i%4===0 ? k*.008:0;
      return [s*(.113+k*.007)+x*(r+fold),at[1],at[2]-z*(r+.034+fold)-.017];
    });
  };
  m.skin([skirt(length,.137),skirt(length-.038,.14),skirt(.023,.126),skirt(-.169,.107)],d.coat,true);
  if(m.mid && d.greatcoat) {
    const near=plus(mix(a,b,.027),[-s*.064,0,.136]);
    const edge=plus(mix(a,b,length),[-s*.086,0,.152]);
    m.beam(near,edge,.024,.016,d.trim);
  }
  if(!m.mid) return;
  if(cargo) {
    const p=plus(mix(a,b,.534),[s*.106,.013,.012]);
    m.box(p,[.062,.146,.149],d.coat,.018);
    m.box(plus(p,[s*.035,.044,0]),[.022,.052,.131],d.trim,.007);
    m.ball(plus(p,[s*.047,.021,.019]),[.007,.009,.009],P.worn,6,3);
  }
  if(m.fine) {
    for(const t of [.72,.826]) {
      const p=plus(mix(a,b,t),[s*.072,0,.014]);
      m.rod(plus(p,[s*.005,-.014,-.061]),plus(p,[-s*.052,.019,.079]),.012,d.trousers,6,.007);
    }
  }
}

export function sleeve(m:Sculpt,a:V,b:V,c:V,d:Dress,upper:boolean,regular:boolean) {
  const extra=d.bulky?.012:0;
  if(upper) {
    tailor(m,a,b,[[-.224,.033,.039],[-.158,.071,.075],[-.056,.087+extra,.096+extra],
      [.159,.092+extra,.097+extra],[.443,.077+extra,.076+extra],[.811,.069,.081],
      [.899,.078,.073],[.98,.067,.069],[1.104,.056,.046],[1.159,.022,.02]],d.coat);
    // Color is confined to the shoulder patch, cuff and enamel badge.
    const inlay=regular?.39:.318;
    m.rod(mix(a,b,inlay),mix(a,b,inlay+.157),.09+extra,P.owner,m.n(13,8,5),.084+extra);
    if(m.mid) {
      m.rod(mix(a,b,inlay+.145),mix(a,b,inlay+.17),.085+extra,P.ivory,10);
      if(regular) m.rod(mix(a,b,inlay-.017),mix(a,b,inlay+.012),.091+extra,d.trim,10);
      const s=Math.sign(a[0]);
      const near=plus(a,[-s*.073,.061,-.019]);
      const rim=plus(a,[s*.057,.058,-.017]);
      m.beam(near,rim,.062,.023,d.trim);
      if(m.fine) m.ball(plus(rim,[-s*.014,.012,-.003]),[.011,.005,.011],P.brass,6,3);
    }
  } else if(d.rolled) {
    tailor(m,b,c,[[-.089,.066,.061],[.127,.074,.069],[.227,.066,.058],
      [.292,.069,.069],[.369,.067,.066]],d.coat);
    tailor(m,b,c,[[.28,.071,.07],[.36,.08,.08],[.425,.073,.073]],P.linen);
    tailor(m,b,c,[[.39,.063,.065],[.52,.059,.057],[.882,.041,.039],[1,.045,.042]],P.skin);
    if(m.mid) m.rod(mix(b,c,.815),mix(b,c,.884),.049,P.belt,9);
  } else {
    tailor(m,b,c,[[-.136,.045,.048],[.018,.068,.071],[.144,.071+extra,.079+extra],
      [.302,.081+extra,.076+extra],[.397,.069+extra,.067+extra],[.502,.076,.071],
      [.744,.068,.064],[.883,.055,.057],[.935,.051,.051]],d.coat);
    m.rod(mix(b,c,.748),mix(b,c,.897),.067,d.trim,m.n(12,7,5),.061);
    m.rod(mix(b,c,.87),c,.046,d.gloves?P.boot:P.skin,m.n(10,6,5));
    if(m.fine) {
      const s=Math.sign(a[0]);
      m.ball(plus(mix(b,c,.812),[s*.059,0,.017]),[.008,.009,.009],P.brass,6,3);
    }
  }
}

export function gloves(m:Sculpt,d:Dress,sign:number) {
  const color=d.gloves?P.boot:P.skin;
  m.ball([0,0,0],[.052,.058,.07],color,m.n(13,8,5),m.n(7,4,3));
  if(!m.mid) return;
  for(let i=0;i<4;i++) {
    const z=(i-1.5)*.026;
    m.rod([-sign*.037,.002,z],[-sign*.037,.043-Math.abs(z)*.323,z],.016,color,7,.013);
    if(m.fine) m.ball([-sign*.036,.039-Math.abs(z)*.323,z],[.013,.018,.014],color,7,4);
  }
  m.rod([sign*.042,.003,-.036],[sign*.024,.051,.002],.022,color,8,.018);
}

export function tunic(m:Sculpt,d:Dress,militia:boolean,l:number) {
  const w=d.bulky?.019:0;
  const edge=.966;
  const n=m.n(19,11,7);
  const rows:Slice[]=[
    [edge,.211+w,.136,-.012],[edge+.028,.223+w,.14,-.014],
    [1.062,.183,.125],[1.114,.176+w,.128],
    [1.167,.193+w,.144,.012],[1.257,.209+w,.137,.018],[1.354,.226+w,.141,.02],
    [1.414,.236+w,.134,.015],[1.457,.216,.108,.006],
    [1.484,.141,.098,.003],[1.509,.089,.061,.003],
  ];
  m.oval(rows,d.coat,'y',n);
  // Belt and piping over the front opening.
  const belt=militia?d.leather:l>3?P.web:P.belt;
  m.oval([[1.032,.201+w,.141],[1.049,.211+w,.144],[1.112,.205+w,.143],[1.123,.192+w,.135]],belt,'y',n);
  m.box([0,1.076,.152],[.086,.066,.021],P.worn,.008);
  if(m.mid) {
    m.box([0,1.076,.165],[.067,.044,.01],P.crease);
    m.box([.013,1.076,.173],[.056,.011,.01],P.brass);
    m.beam([.016,1.113,.134],[.016,1.36,.163],.028,.017,d.trim);
    for(let j=0;j<4;j++) {
      m.ball([.012,1.17+j*.062,.16+j*.003],[.01,.012,.008],l>5?P.iron:P.brass,7,3);
    }
    for(const s of sides) {
      // Lapels have thickness and a turned corner in profile.
      m.beam([.092*s,1.476,.073],[.039*s,1.328,.148],.089,.035,d.trim);
      m.beam([.101*s,1.482,.076],[.15*s,1.416,.116],.089,.034,d.coat);
      if(!militia||l>1) {
        const x=s*(.103+w);
        m.place([x,1.263,.139],[0,s*.276,0],()=>{
          m.panels([[-.062,.073,.022,.01],[-.039,.109,.033,.014],[.063,.107,.04,.011]],d.coat);
          m.box([0,.045,.02],[.111,.039,.023],d.trim,.007);
          if(m.fine) m.ball([0,.034,.033],[.008,.008,.006],P.brass,6,3);
        });
      }
    }
  }
  if(d.scarf!==undefined) {
    m.oval([[1.445,.121,.136,.021],[1.491,.152,.147,.024],
      [1.545,.123,.123,.024],[1.556,.096,.103,.024]],d.scarf,'y',n);
    m.ball([-.077,1.471,.134],[.051,.045,.037],d.scarf,8,4);
    m.beam([-.068,1.471,.14],[-.115,1.275,.171],.064,.022,d.scarf);
    if(m.mid) m.beam([-.051,1.474,.136],[.016,1.332,.184],.083,.024,d.scarf);
  } else {
    m.oval([[1.443,.104,.116,.019],[1.496,.115,.119,.021],[1.529,.097,.097,.018]],d.trim,'y',n);
  }
}
