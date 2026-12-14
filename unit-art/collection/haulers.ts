import { Sculpt, sides, type V, sub, plus, mul, TAU } from './sculpt';
import type { Pose } from './motion';
import { P } from './paints';
import { baggage, fender, lamp, runningGear, studs, windscreen } from './coachwork';

export interface Cab {
  width:number;
  floor:number;
  front:number;
  roof:number;
  door:number;
  bonnet:number;
  paint:number;
  style:number;
}

/** Cab forward on the short tow, conventional hood on long flatbeds.
 * Leave the rear datum fixed for the different cargo cradles. */
export function cab(m:Sculpt,spec:Cab) {
  const {width:w,roof:h,floor:y,door:d,bonnet:b,front:z,paint,style}=spec;
  const forward=b<.32;
  const pane=h-.593;
  const front=z-b;
  const rear=front-d;
  const c=(front+rear)*.5;
  const half=w*.5;
  const slope=forward?.183:style<2?.071:.238;
  m.panels([[y-.095,w*.87,d,.145,c],[y+.048,w,d,.104,c],
    [pane,w*.993,d,.11,c],[pane+.043,w*.935,d-.043,.105,c]],paint);
  m.panels([[pane-.073,w*.866,d-.161,.14,c],[h-.061,w*.803,d-slope-.111,.119,c-slope*.5]],
    P.undercoat);
  m.panels([[h-.114,w*.948,d-slope+.053,.083,c-slope*.5],[h-.053,w,d-slope+.084,.136,c-slope*.5],
    [h+.012,w*.924,d-slope+.027,.138,c-slope*.5],[h+.047,w*.63,d-slope-.21,.109,c-slope*.5]],paint);
  windscreen(m,[0,pane+.043,front-.01],[0,h-.091,front-.01-slope],w*.791,paint,style===1?2:1);
  m.box([0,y+.254,rear+.047],[w*.881,.582,.159],P.darkOlive,.028);
  m.box([0,(h+pane)*.5,rear+.048],[w*.791,h-pane-.081,.087],P.undercoat);
  const nose=w*(forward?.919:style<4?.656:.746);
  m.panels([[front-.122,nose,.637,.093,pane-.276],
    [z-.094,nose*.981,.638,.086,pane-.308],[z,nose*.88,.571,.116,pane-.349]],paint,'z');
  m.box([0,pane-.381,z+.006],[nose*.782,.468,.096],P.iron,.026);
  if(m.mid) {
    for(let i=0;i<8;i++) {
      if(forward) m.box([0,pane-.555+i*.051,z+.055],[nose*.713,.023,.052],P.steel);
      else m.box([(i-3.5)*nose*.085,pane-.382,z+.058],[.023,.408,.044],P.steel);
    }
    m.box([0,pane-.171,z+.077],[.121,.069,.032],P.brass,.011);
    m.box([0,pane-.036,(z+front)*.5],[.05,.047,b*.923],P.worn);
    studs(m,[-nose*.386,pane-.163,z+.056],[nose*.386,pane-.163,z+.056],7,.012);
  }
  for(const s of sides) {
    const near=half*s;
    const inset=near*.901;
    // Clipped inset side panes.
    for(const dir of [1,-1]) {
      const px=near*(dir>0?.934:.909);
      m.face([[px,pane+.034,rear+.151],[px,pane+.034,front-.12],
        [px,h-.103,front-.11-slope],[px,h-.103,rear+.164]],dir>0?P.glass:P.undercoat,[s,0,0]);
    }
    const a:V=[inset,pane+.046,front-.073],v:V=[inset,h-.059,front-.073-slope];
    m.beam(a,v,.113,.082,paint);
    m.box([inset,(h+pane)*.5-.036,rear+.111],[.122,h-pane-.046,.179],paint);
    m.box([near,pane-.226,c],[.021,.18,.251],P.owner);
    if(m.mid) {
      m.box([near*1.011,pane-.22,c],[.015,.043,.157],P.ivory);
      m.beam([near*.933,h-.153,rear+.166],[near*.929,h-.153,front-.093-slope],.039,.042,P.sky);
      m.beam([near*.943,pane+.061,rear+.22],[near*.942,h-.117,rear+.22],.027,.023,P.iron);
      m.box([near,pane-.085,rear+.247],[.053,.035,.149],P.worn);
      m.box([near,y-.057,c],[.291,.078,d*.717],P.iron,.021);
      m.beam([inset,pane+.028,front-.193],[near*1.228,pane+.263,front-.121],.027,.026,P.iron);
      m.box([near*1.224,pane+.274,front-.136],[.122,.182,.056],P.iron,.023);
      m.box([near*1.224,pane+.271,front-.17],[.089,.144,.012],P.alloy);
      if(!forward) for(let j=0;j<5;j++) {
        const x=s*nose*(.495-.001*j);
        m.rod([x,pane-.341,front+.109+j*.074],[x,pane-.119,front+.164+j*.074],.012,P.iron,5);
      }
    }
    lamp(m,near*.784,pane-.344,z+.058,forward?.102:.124,style>2);
    m.box([near*.782,pane-.347,z-.107],[.158,.217,.182],paint,.031);
    if(m.fine) {
      m.box([near,pane-.27,rear+.119],[.018,.407,.013],P.undercoat);
      m.rod([near*.825,h-.041,rear+.138],[near*.807,h+.126,rear+.161],.021,P.iron,6);
      m.box([near*.807,h+.103,rear+.16],[.162,.078,.073],P.nickel,.018);
    }
  }
  m.box([0,y-.033,z+.071],[w+.143,.136,.157],P.iron,.028);
  m.box([0,y-.03,z+.151],[.361,.115,.016],P.worn);
  if(style>=2) {
    m.rod([0,h-.04,c],[0,h+.105,c],w*.185,P.darkOlive,m.n(13,9,5));
    m.rod([0,h+.103,c],[0,h+.143,c],w*.166,paint,m.n(12,9,5));
  }
}

export const towStand:V=[-1.785,0,-.565];
export const towDrive:V=[0,0,1.756];
export const trainStand:V=[.733,0,.269];
export const trainDrive:V=[0,0,-1.759];

export function tug(m:Sculpt,air:boolean,r:number) {
  const paint=air?P.spruce:P.green;
  const w=1.644;
  m.joint('Hauler',towStand,()=>{
    m.place(towStand,[0,0,0],()=>{
      runningGear(m,[-1.084,1.035],.821,r,.29,P.darkOlive,false,'Tow.');
      m.box([0,.549,0],[1.365,.218,3.257],P.undercoat,.035);
      cab(m,{width:w,floor:.779,roof:2.021,door:1.403,front:1.521,bonnet:.237,paint,style:air?4:3});
      m.box([0,.826,-.79],[1.787,.246,1.624],paint,.063);
      m.box([0,1.099,-1.573],[1.814,.439,.09],paint,.019);
      for(const s of sides) {
        const x=s*.834;
        fender(m,x,r,1.035,r+.056,.382,paint,true);
        m.box([x,1.01,-.803],[.351,.09,1.448],paint,.024);
        m.box([x,1.207,-.786],[.118,.414,1.541],paint,.023);
        if(m.mid) {
          m.box([x,1.425,-.772],[.146,.053,1.589],P.worn,.012);
          m.box([x,.624,-1.629],[.184,.134,.069],P.scarlet,.019);
          for(let j=0;j<3;j++) m.box([x+s*.056,1.234,-.201-j*.601],[.053,.408,.053],P.iron);
          if(m.fine) studs(m,[x+s*.061,1.111,-.174],[x+s*.061,1.111,-1.457],7,.012);
        }
        baggage(m,[x*.456,1.119,-.923],[.63,.365,.81],air?P.web:P.ochre);
      }
      m.box([0,.509,-1.657],[.296,.145,.193],P.iron);
      m.rod([0,.469,-1.746],[0,.65,-1.746],.066,P.worn,9);
    });
  });
}

function ease(start:number,end:number,t:number) {
  const x=Math.min(1,Math.max(0,(t-start)/(end-start)));
  return x*x*(3-2*x);
}

/** The tractor clears the front before the carriage comes alongside it.
 * A reversed take brings both hitch markers back together for the road. */
export function towMotion(pose:Pose,name:string,moving:boolean,air:boolean) {
  if(!moving&&name!=='Deploy')return;
  const phase=(t:number)=>moving?0:t;
  const n=moving?1:30;
  pose.model.bones.forEach(({name:part},i)=>{
    if(!moving&&part.startsWith('Tow.Axle.'))pose.turn(i,t=>{
      const back=towStand[2]-towDrive[2];
      const roll=back*ease(.447,.965,t)+.526*Math.sin(Math.PI*ease(.003,.71,t));
      return [roll*TAU/pose.model.stride,0,0];
    },n);
    if(!moving&&part.startsWith('Axle.'))pose.turn(i,t=>{
      const roll=(trainStand[2]-trainDrive[2])*ease(.443,.973,t);
      return [roll*TAU/pose.model.stride,0,0];
    },n);
    if(part==='Carriage') pose.move(i,t=>{
      const u=phase(t),d=sub(trainDrive,trainStand);
      return [d[0]*(1-ease(.013,.427,u)),0,d[2]*(1-ease(.443,.973,u))];
    },n);
    if(part==='Hauler') {
      pose.move(i,t=>{
        const u=phase(t),d=sub(towDrive,towStand);
        return plus([d[0]*(1-ease(.03,.46,u)),0,d[2]*(1-ease(.447,.965,u))],
          mul([-.392,0,.526],Math.sin(Math.PI*ease(.003,.71,u))));
      },n);
      pose.turn(i,t=>[0,-.477*Math.sin(Math.PI*ease(.013,.438,phase(t))),0],n);
    }
    if(part==='Drawbar')pose.turn(i,t=>[-1.056*ease(.373,.724,phase(t)),0,0],n);
    if(part==='Gun' && !air)pose.turn(i,t=>[-.284*(1-ease(.399,.906,phase(t))),0,0],n);
  });
}
