import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const $=q=>document.querySelector(q);
const types=[{path:'utility/',radius:.555},{path:'',radius:.485}];
const turns={Idle:0,Walk:1,Run:2,Retreat:1,Reverse:-1};
const canvas=$('canvas'),views=[];let play=true,clip='Walk',time=0,speed=1,yaw=.9,pitch=.38,mode='three',mark=performance.now();
async function start(){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setScissorTest(true);renderer.outputColorSpace=T.SRGBColorSpace;
 const loader=new GLTFLoader();
 for(const type of types){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,60);
  scene.background=new T.Color('#c0c3b9');scene.add(new T.HemisphereLight(0xfff1de,0xc0c7c0,2.1));
  const sun=new T.DirectionalLight(0xffedd2,2.4);sun.position.set(-3,6,4);scene.add(sun);
  const vehicle=await loader.loadAsync(type.path+'armored-car-lod0.glb');scene.add(vehicle.scene);
  vehicle.scene.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false;});
  const mixer=new T.AnimationMixer(vehicle.scene),actions=Object.fromEntries(vehicle.animations.map(a=>[a.name,mixer.clipAction(a)]));
  for(const a of Object.values(actions))a.play();
  const floor=new T.ShaderMaterial({uniforms:{offset:{value:0}},vertexShader:`varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec3 v;uniform float offset;void main(){vec2 grid=vec2(v.x,-v.y+offset);
  vec2 a=abs(fract(grid-.5)-.5)/max(fwidth(grid),vec2(.0001));float line=1.-min(min(a.x,a.y),1.);
  vec3 c=mix(vec3(.526,.546,.490),vec3(.39,.412,.36),line*exp(-length(v.xy)*.19)*.54);
  float shade=exp(-pow(v.x/.95,4.)-pow(v.y/1.76,4.))*.38;
  gl_FragColor=vec4(c*(1.-shade),1.);
  #include <colorspace_fragment>
  }`});
  const ground=new T.Mesh(new T.PlaneGeometry(90,90),floor);ground.rotation.x=-Math.PI/2;ground.position.y=-.01;scene.add(ground);
  views.push({scene,camera,actions,mixer,type,floor,phase:0});
 }
 function draw(){
  const w=Math.round(canvas.clientWidth),h=Math.round(canvas.clientHeight),stack=w<550;
  if(w!==canvas._w||h!==canvas._h){renderer.setSize(w,h,false);canvas._w=w;canvas._h=h;}
  views.forEach((v,i)=>{
   const a=v.actions[clip],duration=a.getClip().duration;for(const c of Object.values(v.actions))c.enabled=c===a;
   const t=time+v.phase*duration;a.time=t%duration;v.mixer.update(0);v.floor.uniforms.offset.value=t/duration*turns[clip]*2*Math.PI*v.type.radius;
   const x=stack?0:Math.floor(i*w/2),y=stack?Math.floor((1-i)*h/2):0,sw=stack?w:Math.floor((i+1)*w/2)-x,sh=stack?Math.floor(h/2):h;
   const aspect=sw/sh,H=Math.max(mode==='map'?5:3.85,(mode==='map'?6.85:clip==='Run'?7.15:5.62)/aspect),z=1.13;
   const c=v.camera;c.left=-H*aspect/2;c.right=H*aspect/2;c.top=H/2;c.bottom=-H/2;c.updateProjectionMatrix();c.position.set(8*Math.cos(pitch)*Math.sin(yaw),z+8*Math.sin(pitch),8*Math.cos(pitch)*Math.cos(yaw));c.lookAt(0,z,clip==='Run'?-.30:0);
   renderer.setScissor(x,y,sw,sh);renderer.setViewport(x,y,sw,sh);renderer.render(v.scene,c);
  });
  const dur=views[0].actions[clip].getClip().duration;$('#phase').value=String(Math.round(1000*((time/dur+views[0].phase)%1)));
 }
 function setClip(k){clip=k;time=0;views.forEach(v=>v.phase=0);document.querySelectorAll('[data-clip]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.clip===k)));draw();}
 function setView(m){mode=m;yaw=m==='side'?1.48:m==='map'?.58:.90;pitch=m==='side'?.18:m==='map'?.78:.38;draw();}
 function pause(on){play=!on;$('#play').textContent=play?'Pause':'Play';}
 function scrub(f){time=0;views.forEach(v=>v.phase=Math.min(.99999,f));draw();}
 document.querySelectorAll('[data-clip]').forEach(b=>b.onclick=()=>setClip(b.dataset.clip));$('#play').onclick=()=>pause(play);$('#speed').onchange=e=>speed=Number(e.target.value);$('#view').onchange=e=>setView(e.target.value);
 $('#phase').oninput=e=>{pause(true);scrub(+e.target.value/1000);};
 let drag;canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]};canvas.onpointermove=e=>{if(!drag)return;yaw-=(e.clientX-drag[0])*.009;pitch=Math.max(.04,Math.min(1.43,pitch+(e.clientY-drag[1])*.007));drag=[e.clientX,e.clientY];draw()};canvas.onpointerup=canvas.onpointercancel=()=>drag=null;
 function tick(t){const dt=Math.min(.08,(t-mark)/1000);mark=t;if(play&&!document.hidden){time+=dt*speed;draw()}requestAnimationFrame(tick);}
 new ResizeObserver(draw).observe(canvas);window.review={setClip,setView,paused:pause,scrub,frame(t){time=t;views.forEach(v=>v.phase=0);draw()},durations:()=>views.map(v=>v.actions[clip].getClip().duration)};setClip('Walk');requestAnimationFrame(tick);
}
start().catch(e=>{document.querySelector('[role=status]').textContent='The 3D view could not start. Use the video below to watch both cars.';console.error(e)});
