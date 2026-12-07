import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const $=q=>document.querySelector(q);
const descriptions={Idle:'Breathing and a slow weight shift. The militia scans a wider arc.',Walk:'A measured stride. The infantry keeps a slightly quicker cadence.',Retreat:'Short, heavy steps with lowered heads and a low carry. Both figures face the direction of retreat.',HurriedWalk:'Longer strides, a forward lean, and quicker foot recovery.'};
const stride={militia:{Idle:0,Walk:1.08,Retreat:.78,HurriedWalk:1.38},infantry:{Idle:0,Walk:1.22,Retreat:.90,HurriedWalk:1.49}};
let playing=true, selected='Walk', now=0, rate=1, mode='three', yaw=.98, pitch=.17, map=false;
const canvas=$('canvas'),views=[],loader=new GLTFLoader();
async function start(){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65));
 renderer.setScissorTest(true);renderer.outputColorSpace=T.SRGBColorSpace;
 for(const unit of ['militia','infantry']){
  const file=await loader.loadAsync(unit+'.glb'),scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,45);
  scene.background=new T.Color('#c4c6b9');scene.fog=new T.FogExp2('#c4c6b9',.09);
  scene.add(new T.HemisphereLight(0xfff6df,0xb6b8a8,2.1));const key=new T.DirectionalLight(0xffefcf,2.1);key.position.set(-3,6,3);scene.add(key);
  scene.add(file.scene);const floorMat=new T.ShaderMaterial({uniforms:{offset:{value:0}},vertexShader:`varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec3 v;uniform float offset;void main(){vec2 grid=vec2(v.x,-v.y+offset)*2.;vec2 a=abs(fract(grid-.5)-.5)/max(fwidth(grid),vec2(.0001));float line=1.-min(min(a.x,a.y),1.);float fade=exp(-length(v.xy)*.27);vec3 c=mix(vec3(.550,.569,.498),vec3(.39,.421,.36),line*fade*.53);gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  }`});const ground=new T.Mesh(new T.PlaneGeometry(38,38),floorMat);ground.rotation.x=-Math.PI/2;ground.position.y=-.004;scene.add(ground);
  const textureCanvas=document.createElement('canvas');textureCanvas.width=textureCanvas.height=64;const ctx=textureCanvas.getContext('2d');const grad=ctx.createRadialGradient(32,32,1,32,32,31);grad.addColorStop(0,'rgba(35,38,27,.56)');grad.addColorStop(.55,'rgba(35,38,27,.19)');grad.addColorStop(1,'rgba(35,38,27,0)');ctx.fillStyle=grad;ctx.fillRect(0,0,64,64);
  const texture=new T.CanvasTexture(textureCanvas);texture.colorSpace=T.SRGBColorSpace;
  function shadow(w,h,o){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:texture,transparent:true,opacity:o,depthWrite:false}));m.rotation.x=-Math.PI/2;scene.add(m);return m;}
  shadow(.83,1.12,.35).position.y=.0001;
  const feet=['RFoot','LFoot'].map(n=>({bone:file.scene.getObjectByName(n),mark:shadow(.27,.44,.72)}));
  const mixer=new T.AnimationMixer(file.scene),actions=Object.fromEntries(file.animations.map(clip=>[clip.name,mixer.clipAction(clip)]));
  for(const a of Object.values(actions))a.play();
  views.push({unit,scene,camera,feet,mixer,actions,floorMat,offset:0});
 }
 const v=new T.Vector3();
 function draw(){
  const w=Math.round(canvas.clientWidth),h=Math.round(canvas.clientHeight);
  if(w!==canvas._w||h!==canvas._h){renderer.setSize(w,h,false);canvas._w=w;canvas._h=h;}
  views.forEach((s,i)=>{
   const a=s.actions[selected], duration=a.getClip().duration;
   for(const action of Object.values(s.actions))action.enabled=action===a;
   const t=(now+s.offset)%duration;a.time=t;s.mixer.update(0);s.scene.updateMatrixWorld(true);
   s.floorMat.uniforms.offset.value=(now+s.offset)*stride[s.unit][selected]/duration;
   for(const foot of s.feet){foot.bone.getWorldPosition(v);foot.mark.position.set(v.x,.001,v.z+.05);foot.mark.material.opacity=Math.max(.22,.85-(v.y-.18)*3);}
   const x=Math.floor(i*w/2),sw=Math.floor((i+1)*w/2)-x,aspect=sw/h,H=(map?3.9:2.24)*Math.max(1,.7/aspect),aimY=map?.75:.91;
   const camera=s.camera;camera.left=-H*aspect/2;camera.right=H*aspect/2;camera.top=H/2;camera.bottom=-H/2;camera.updateProjectionMatrix();camera.position.set(6*Math.cos(pitch)*Math.sin(yaw),aimY+6*Math.sin(pitch),6*Math.cos(pitch)*Math.cos(yaw));camera.lookAt(0,aimY,0);
   renderer.setViewport(x,0,sw,h);renderer.setScissor(x,0,sw,h);renderer.render(s.scene,camera);
  });
  const a=views[0];$('#phase').value=String(Math.round(1000*((now+a.offset)%a.actions[selected].getClip().duration)/a.actions[selected].getClip().duration));
 }
 function setClip(k){selected=k;now=0;views.forEach(s=>s.offset=0);document.querySelectorAll('[data-clip]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.clip===k)));$('#description').textContent=descriptions[k];draw();}
 function setView(m){mode=m;map=m==='map';pitch=map?.78:m==='side'?.04:.17;yaw=m==='side'?1.56:map?.54:.98;draw();}
 function paused(val){playing=!val;$('#play').textContent=playing?'Pause':'Play';}
 function scrub(f){now=0;views.forEach(s=>s.offset=Math.min(.999999,f)*s.actions[selected].getClip().duration);draw();}
 document.querySelectorAll('[data-clip]').forEach(b=>b.onclick=()=>setClip(b.dataset.clip));$('#play').onclick=()=>paused(playing);$('#speed').onchange=e=>rate=Number(e.target.value);$('#view').onchange=e=>setView(e.target.value);
 $('#phase').oninput=e=>{paused(true);scrub(+e.target.value/1000);};
 let drag;canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]};canvas.onpointermove=e=>{if(!drag)return;yaw-=(e.clientX-drag[0])*.009;pitch=Math.max(.025,Math.min(1.35,pitch+(e.clientY-drag[1])*.007));drag=[e.clientX,e.clientY];draw()};canvas.onpointerup=canvas.onpointercancel=()=>drag=null;
 let last=performance.now();function tick(t){const d=Math.min(.08,(t-last)/1000);last=t;if(playing&&!document.hidden){now+=d*rate;draw();}requestAnimationFrame(tick);}new ResizeObserver(draw).observe(canvas);
 window.review={setClip,setView,paused,scrub,frame(t){now=t;views.forEach(s=>s.offset=0);draw()},durations:()=>views.map(s=>s.actions[selected].getClip().duration)};
 setClip('Walk');requestAnimationFrame(tick);
}
start().catch(e=>{const box=$('.err');box.hidden=false;box.textContent='The 3D viewer could not start. Use “Watch all four as video” below.';console.error(e);});
