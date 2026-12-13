import { quat, vec3 } from 'gl-matrix';
import { type V, sub, plus, mix, unit, sides, TAU } from './sculpt';
import type { Pose } from './motion';
import { type Side, ankleHeight, pelvis, knee, foot, hip, shoulder, hold, tilt,
  elbow, hand, palm, orient, rotate, sideName, lowerLeg, upperLeg } from './anatomy';

const relative=(parent:quat,child:quat)=>quat.multiply(quat.create(),quat.invert(quat.create(),parent),child);
function fromBind(a:V,b:V,c:V,d:V) {
  // Keep the tiny rotations of a breathing pose, even for an elbow
  // whose target is less than a tenth of a degree from the bind pose.
  const u=unit(sub(b,a)),v=unit(sub(d,c));
  const axis=vec3.cross(vec3.create(),u,v),w=1+vec3.dot(u,v);
  return w<1e-6 ? quat.rotationTo(quat.create(),u,v)
    : quat.normalize(quat.create(),quat.fromValues(axis[0],axis[1],axis[2],w));
}
const ease=(t:number)=>{
  const x=Math.min(1,Math.max(0,t));
  return x*x*(3-2*x);
};
const pulse=(t:number,start:number,peak:number,release:number,end:number)=>
  ease((t-start)/(peak-start))*(1-ease((t-release)/(end-release)));

interface Frame {
  turn: Record<string,quat>;
  move: Record<string,V>;
}

/** Root motion belongs to the order. The planted foot moves by the
 * inverse of that motion, then rolls from heel to toe before lifting.
 * The swing matches the ground velocity at both ends. */
function step(t:number,stride:number,s:Side,run:boolean) {
  const support=run?.433:.526;
  const u=Math.max(0,(t-support)/(1-support));
  const heel=t<.18?1-ease(t/.125):ease((t-.856)/.144);
  const toe=pulse(t,support-.137,support+.006,support+.071,.832);
  const pitch=toe*(run?.557:.443)-heel*.163;
  const pivot=pitch>=0?.211:-.083;
  const height=Math.sin(Math.PI*u)**2*(run?.203:.132);
  const forward=(support*.5-t+ease(u))*stride;
  const at:V=[
    s*(.098+.033*Math.sin(Math.PI*u)**2),
    height+Math.cos(pitch)*ankleHeight+pivot*Math.sin(pitch),
    forward+pivot*(1-Math.cos(pitch))-ankleHeight*Math.sin(pitch),
  ];
  return {at,pitch};
}

function figure(t:number,name:string,stride:number,militia:boolean,load:number):Frame {
  const turn:Record<string,quat>={},move:Record<string,V>={};
  const run=name==='Run';
  const walking=name==='Walk'||name==='Reverse'||run;
  if(name==='Reverse') t=1-t;
  const time=TAU*t;
  const effort=run?1.38:1;
  const cadence=walking?Math.sin(time)*effort:0;
  const bounce=walking?(1+Math.cos(time*2))*.5:0;
  const twist=walking?Math.cos(time)*effort:0;
  const breathing=Math.sin(time)*(walking?0:.006);
  const shifting=Math.sin(time)*(walking?0:militia?.036:.015);
  const sight=name==='Fire'?pulse(t,0,.111,.402,.816):0;
  const kick=name==='Fire'?pulse(t,.137,.178,.187,.251):0;
  const lower=name==='Reload'?pulse(t,0,.329,.563,.926):0;
  const fallen=name==='Death'?ease((t-.029)/.637):0;
  const slide=name==='Death'?ease((t-.24)/.545):0;
  const settle=name==='Death'?pulse(t,.541,.62,.635,.773):0;
  const brace=name==='Deploy'?ease(t/.83):0;
  const crouch=sight*.088+lower*.047+brace*.144+fallen*(.75-load)-settle*.048;
  const center:V=[
    cadence*.036+shifting*.5,
    pelvis[1]-crouch-(walking?(run?.048:.009)+bounce*.048:breathing*.57+.004),
    (walking?.021*Math.sin(time*2):0)-.083*sight-.543*fallen,
  ];
  const feet=sides.map(s=>walking?step((t+(s>0?0:.5))%1,stride,s,run):{at:foot(s),pitch:0});
  if(fallen)for(let i=0;i<2;i++) {
    const s=sides[i];
    feet[i].at=mix(foot(s),[s*.224,.139,.198+s*.077],slide);
    feet[i].pitch=-slide*.796;
    feet[i].at[1]+=.019*Math.sin(slide*Math.PI);
  }
  // Keep the solution within reach, even at the long stride's heel strike.
  for(let i=0;i<2;i++){
    const s=sides[i],a=hip(s),b=feet[i].at;
    const dx=center[0]+a[0]-b[0], dz=center[2]-b[2];
    const maxY=Math.sqrt(Math.max(.01,(upperLeg+lowerLeg-.003)**2-dx**2-dz**2));
    center[1]=Math.min(center[1],b[1]+maxY);
  }
  move.Body=sub(center,pelvis);
  for(let i=0;i<2;i++){
    const s=sides[i],suffix=sideName(s);
    const a=hip(s),c=foot(s),b=knee(a,c,s);
    const start=plus(a,move.Body),end=feet[i].at;
    const mid=knee(start,end,s);
    const upper=fromBind(a,b,start,mid);
    const shin=fromBind(b,c,mid,end);
    move['Thigh'+suffix]=move.Body;
    turn['Thigh'+suffix]=upper;
    turn['Calf'+suffix]=relative(upper,shin);
    turn['Boot'+suffix]=relative(shin,orient([feet[i].pitch,0,0]));
  }

  const lean=(walking?run?.192:.083:.016)+.113*sight-.056*kick+.138*lower+.152*brace-1.53*fallen-.084*settle;
  const yaw=twist*.104+.137*sight+shifting+.141*fallen;
  turn.Body=orient([lean+breathing,yaw,-cadence*.034-.042*sight+.447*fallen]);
  turn.Head=orient([-.48*lean+.111*lower-.873*slide+.022*bounce-.034*kick,
    -yaw*.644+shifting*(militia?7:10)+.041*cadence,-.213*sight+cadence*.024]);
  turn.Pack=orient([-.031*bounce-.014*cadence,.018*twist,-.028*cadence]);
  turn.Aerial=orient([.36*fallen+.076*Math.sin(time*2-.42),.038*cadence,.067*Math.sin(time+.43)]);
  const grip=mix(hold,[.083,1.411,.199],sight);
  grip[1]-=.083*slide;
  grip[1]+=breathing*1.41-.041*bounce-.097*lower-.009*kick;
  grip[2]+=.022*twist-.044*kick+.03*lower;
  grip[0]+=.019*cadence-.041*lower;
  const angle=mix(tilt,[-lean,-yaw,.016],sight);
  angle[0]+=-.048*twist+.648*lower-.054*kick+.186*fallen;
  angle[1]+=.063*cadence-.144*lower;
  angle[2]+=.14*lower;
  const current=orient(angle);
  move.Grip=sub(grip,hold);
  turn.Grip=quat.multiply(quat.create(),current,quat.invert(quat.create(),orient(tilt)));
  for(const s of sides) {
    const suffix=sideName(s),a=shoulder(s),c=hand(s),b=elbow(a,c,s);
    const end=plus(grip,rotate(palm(s),current));
    const mid=elbow(a,end,s);
    const upper=fromBind(a,b,a,mid),fore=fromBind(b,c,mid,end);
    turn['Arm'+suffix]=upper;
    turn['Forearm'+suffix]=relative(upper,fore);
  }
  return {turn,move};
}

export function animatePerson(pose:Pose,name:string,militia:boolean) {
  const n=30;
  const load=pose.model.bones.some(b=>b.name==='Aerial')?.23:
    pose.model.bones.some(b=>b.name==='Pack')?.16:0;
  const frames=Array.from({length:n+1},(_,i)=>figure(i/n,name,pose.model.stride,militia,load));
  pose.model.bones.forEach(({name:part},id)=>{
    if(frames[0].move[part]) pose.move(id,t=>frames[Math.round(t*n)].move[part],n);
    if(frames[0].turn[part]) pose.add(id,'rotation',t=>Array.from(frames[Math.round(t*n)].turn[part]),n);
  });
}

/** A turn of the wheels fits a whole number of steps. Give the pair a
 * different lead foot. The hands stay on the rail as their weight shifts. */
export function animateCrew(pose:Pose,name:string,seated:boolean,size:number) {
  const marching=!seated&&(name==='Walk'||name==='Run'||name==='Reverse');
  const strides=Math.max(2,Math.round(pose.model.stride/(1.242*size)));
  const stride=pose.model.stride/size/strides;
  const n=marching?30:12;
  for(const [side,delay] of [['Lead.',0],['Mate.',.428]] as const) {
    const phases=Array.from({length:n+1},(_,i)=>(i/n*strides+delay)%1);
    const legs=marching?phases.map(t=>figure(t,name,stride,false,0)):[];
    pose.model.bones.forEach((b,id)=>{
      if(!b.name.startsWith(side))return;
      const part=b.name.slice(side.length);
      const frame=(t:number)=>legs[Math.round(t*n)];
      if(marching && part!=='Head' && part!=='Body') {
        if(legs[0].move[part]) pose.move(id,t=>{
          const [x,y,z]=frame(t).move[part];
          return [x*size,y*size,z*size];
        },n);
        if(legs[0].turn[part]) pose.add(id,'rotation',t=>Array.from(frame(t).turn[part]),n);
      }
      const beat=(t:number)=>Math.sin((t*(marching?strides:1)+delay)*TAU);
      const duck=(t:number)=>name==='Fire'?pulse(t,.067,.168,.192,.527):0;
      if(part==='Body') {
        pose.turn(id,t=>[.153*duck(t)+(marching?.046:.011)*beat(t),0,-.013*beat(t)],n);
        pose.move(id,t=>[0,(marching?frame(t).move.Body[1]*.65:0)-.044*duck(t),0],n);
      }
      if(part==='Head')pose.turn(id,t=>[.078*duck(t),-.182*beat(t)+(delay-.24)*.655,.023*beat(t)],n);
    });
  }
}
