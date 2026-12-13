import { Sculpt, type V, mix, plus, sides } from './sculpt';
import { P } from './paints';
import { type Dress, portrait } from './portraits';
import { type Side, pelvis, neck, hip, foot, knee, shoulder, elbow, sideName } from './anatomy';

const uniforms:Dress[]=[
  {cover:'field',brim:P.moss,coat:P.wool,trousers:P.cloth,trim:P.belt,leather:P.boot},
  {cover:'brim',brim:P.green,coat:P.green,trousers:P.undercoat,trim:P.darkOlive,leather:P.boot},
  {cover:'steel',brim:P.laurel,coat:P.laurel,trousers:P.green,trim:P.undercoat,leather:P.belt},
  {cover:'deep',brim:P.cadet,coat:P.denim,trousers:P.navy,trim:P.navy,leather:P.boot},
];

/** Mid-sized figures for carriage decks, service platforms and open cabs. */
function worker(m:Sculpt,d:Dress,seated:boolean) {
  const high=m.fine;
  const facets=m.n(9,6,4);
  const waist=seated?.59:pelvis[1];
  for(const s of sides) {
    const suffix=sideName(s);
    const a=seated?[s*.112,waist,0] as V:hip(s);
    const c=seated?[s*.153,.118,.454] as V:foot(s);
    const b=seated?[s*.153,.521,.4] as V:knee(a,c,s);
    m.joint('Thigh'+suffix,a,()=>{
      m.rod(a,b,.116,d.trousers,facets,.086);
      m.joint('Calf'+suffix,b,()=>{
        m.rod(mix(b,c,-.136),mix(b,c,.598),.097,d.trousers,facets,.076);
        m.rod(mix(b,c,.527),c,.081,P.boot,facets,.065);
        m.joint('Boot'+suffix,c,()=>{
          m.box(plus(c,[0,-.046,.058]),[.133,.118,.279],P.boot,.032);
          if(high) m.box(plus(c,[0,-.09,.051]),[.144,.034,.287],P.tyre,.011);
        });
      });
    });
  }
  m.joint('Body',[0,waist,0],()=>{
    const reach=seated?.472:.496;
    const dz=seated?.038:0;
    m.place([0,waist-pelvis[1],0],[0,0,0],()=>{
      m.oval([[.859,.221,.147],[1.047,.209,.151],[1.146,.177,.142,.017],
        [1.341,.225,.141,.064],[1.411,.235,.129,.072],[1.484,.109,.081,.079]],
        d.coat,'y',m.n(13,8,5));
      if(m.mid) m.rod([0,1.465,.074],[0,1.535,.084],.114,d.trim,facets);
      m.oval([[1.031,.221,.152],[1.098,.213,.156]],d.leather,'y',facets);
      if(high) {
        m.box([0,1.068,.157],[.09,.062,.032],P.worn,.012);
        m.beam([.139,1.471,.116],[-.093,1.101,.152],.053,.042,P.web);
        m.beam([.146,1.451,-.01],[-.148,1.05,-.136],.057,.05,P.belt);
      }
      const crown=plus(neck,[0,0,.053]);
      m.joint('Head',crown,()=>m.place(crown,[0,0,0],()=>{
        const head=new Sculpt(m.fine?1:2);
        if(m.mid) portrait(head,d);
        else {
          head.rod([0,-.066,0],[0,.209,0],.094,P.skin,6,.121);
          head.rod([0,.148,0],[0,.292,0],.182,d.brim,6,.079);
        }
        m.include(head.finish(),'Portrait.');
      }));
      for(const s of sides) {
        const a=plus(shoulder(s),[0,0,.061]);
        const c:V=[s*.188,1.103+dz,reach];
        const b=elbow(a,c,s);
        m.rod(mix(a,b,-.124),mix(a,b,1.105),.101,d.coat,facets,.074);
        m.rod(b,c,.077,d.coat,facets,.052);
        m.rod(mix(a,b,.277),mix(a,b,.482),.098,P.owner,facets,.092);
        if(m.mid) m.rod(mix(b,c,.78),mix(b,c,.951),.063,d.trim,facets,.055);
        m.ball(c,[.058,.064,.067],high?P.skin:P.cheek,facets,m.n(5,3,2));
      }
    });
  });
}

export const porterScale=.936;
export function porter(m:Sculpt,s:Side,at:V,uniform:number,seated:boolean) {
  const name=s===1?'Mate.':'Lead.';
  const build=new Sculpt(m.lod);
  worker(build,uniforms[uniform],seated);
  m.place(at,[0,0,0],()=>m.include(build.finish(),name),porterScale);
  // Side rail aligns with both hand contacts on the figure.
  const rail=plus(at,[0,(seated?.773:1.103)*porterScale,(seated?.472:.496)*porterScale]);
  m.rod(plus(rail,[-.27,0,0]),plus(rail,[.27,0,0]),.038,P.iron,m.n(9,6,4));
  for (const dir of sides) {
    const x=rail[0]+dir*.222;
    const start:V=[x,rail[1],rail[2]];
    const end:V=[x,at[1]+(seated?.045:.569),rail[2]+.32];
    m.beam(start,end,.056,.055,P.green);
    if(m.mid)m.rod(start,plus(start,[0,-.079,.054]),.041,P.worn,6);
  }
  if(seated) {
    m.box(plus(at,[0,.385,-.014]),[.484,.105,.431],P.belt,.024);
    m.box(plus(at,[0,.59,-.193]),[.465,.443,.068],P.undercoat,.022);
    m.rod(plus(at,[0,0,0]),plus(at,[0,.369,0]),.086,P.iron,8);
  }
}
