import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const units = [
  ['artillery', 2*Math.PI*.64, .82, 1.8],
  ['light-tank', 4*1.13+2*Math.PI*.39, .87, 1.48],
  ['medium-tank', 4*1.43+2*Math.PI*.47, 1.13, 1.87],
  ['heavy-tank', 4*1.75+2*Math.PI*.54, 1.40, 2.23],
];
const $ = id => document.getElementById(id);
const canvas = $('stage');
const renderer = new T.WebGLRenderer({canvas, antialias:true, preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setScissorTest(true);
const loader = new GLTFLoader();
const camera = new T.OrthographicCamera(-1,1,1,-1,.1,65);
const views = units.map(([name, stride, width, length]) => {
  const scene = new T.Scene();
  scene.background = new T.Color('#bec1b4');
  scene.add(new T.HemisphereLight(0xfff0d7,0xb5b8ab,1.8));
  const sun = new T.DirectionalLight(0xffecd4,2.1);
  sun.position.set(3,6,5); scene.add(sun);
  const floor = new T.ShaderMaterial({
    uniforms:{offset:{value:0}, footprint:{value:new T.Vector2(width,length)}},
    vertexShader:'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 v; uniform float offset; uniform vec2 footprint;
    void main(){vec2 grid=vec2(v.x,-v.y+offset);
    vec2 a=abs(fract(grid-.5)-.5)/max(fwidth(grid),vec2(.0001));
    float line=1.-min(min(a.x,a.y),1.);
    vec3 c=mix(vec3(.526,.546,.490),vec3(.39,.412,.36),line*exp(-length(v.xy)*.19)*.54);
    vec2 p=abs(v.xy/footprint); float shade=exp(-pow(p.x,4.)-pow(p.y,4.))*.39;
    gl_FragColor=vec4(c*(1.-shade),1.);
    #include <colorspace_fragment>
    }`
  });
  const ground = new T.Mesh(new T.PlaneGeometry(90,90),floor);
  ground.rotation.x=-Math.PI/2; ground.position.y=-.018; scene.add(ground);
  return {name,stride,width,length,scene,floor,levels:[]};
});

let family='all', clip='Walk', level=0, time=0, playing=true, speed=1, yaw=.86, pitch=.46, zoom=1, phase=null, request=0;
function visible(){return family==='all'?views:views.filter(v=>v.name===family)}
function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(canvas._w!==w || canvas._h!==h){renderer.setSize(w,h,false); canvas._w=w;canvas._h=h}
  const group=visible();
  group.forEach((v,i)=>{
    const data=v.levels[level];
    if(!data || !data.actions)return;
    const action=data.actions[clip];
    for(const a of Object.values(data.actions))a.enabled=a===action;
    const duration=action.getClip().duration;
    const progress=phase===null?time/duration:phase;
    action.time=(progress%1)*duration;data.mixer.update(0);
    v.floor.uniforms.offset.value=progress*v.stride*(clip==='Idle'?0:clip==='Reverse'?-1:1);
    const cols=group.length===1?1:2,rows=group.length/cols;
    const x=Math.floor(i%cols*w/cols), y=Math.floor((rows-1-Math.floor(i/cols))*h/rows);
    const sw=Math.floor((i%cols+1)*w/cols)-x,sh=Math.floor((rows-Math.floor(i/cols))*h/rows)-y;
    const aspect=sw/sh;
    const span=group.length===1?Math.max(3.9,v.length*2.9):6.55;
    const height=zoom*Math.max(span*.70,span*1.13/aspect);
    const z=group.length===1?(.72+v.width*.26):1;
    camera.left=-height*aspect/2;camera.right=-camera.left;camera.top=height/2;camera.bottom=-camera.top;
    camera.position.set(9*Math.cos(pitch)*Math.sin(yaw),z+9*Math.sin(pitch),9*Math.cos(pitch)*Math.cos(yaw));
    camera.lookAt(0,z,0);camera.updateProjectionMatrix();
    renderer.setScissor(x,y,sw,sh);renderer.setViewport(x,y,sw,sh);renderer.render(v.scene,camera);
    if(i===0)$('phase').value=Math.round((progress%1)*1000);
  });
}
async function setLevel(n){
  const token=++request;
  $('status').textContent='Loading models…';
  try {
    await Promise.all(views.map(async v=>{
      if(!v.levels[n])v.levels[n]=loader.loadAsync(v.name+'/'+v.name+'-lod'+n+'.glb').then(g=>{
        const mixer=new T.AnimationMixer(g.scene),actions={};
        for(const a of g.animations)actions[a.name]=mixer.clipAction(a).play();
        g.scene.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false});
        g.scene.visible=false;v.scene.add(g.scene);
        return v.levels[n]={object:g.scene,mixer,actions};
      }).catch(e=>{delete v.levels[n];throw e});
      await v.levels[n];
    }));
    if(token!==request)return;
    level=n;$('lod').value=n;
    for(const v of views)v.levels.forEach((d,i)=>{if(d.object)d.object.visible=i===n});
    $('status').textContent='';draw();
  } catch(e){$('status').textContent='Could not load this detail level. The motion reel is available below.';throw e}
}
function setClip(k){clip=k;time=0;phase=null;document.querySelectorAll('[data-clip]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.clip===k)));draw()}
function setFamily(k){family=k;$('unit').value=k;document.querySelector('.stage').classList.toggle('single',k!=='all');draw()}
function setView(m){yaw=m==='side'?1.52:.86;pitch=m==='side'?.14:m==='map'?.95:.46;zoom=m==='map'?1.7:1;$('view').value=m;draw()}
function paused(on){playing=!on;$('play').textContent=playing?'Pause':'Play'}
function frame(t){time=t;phase=null;draw()}
document.querySelectorAll('[data-clip]').forEach(b=>b.onclick=()=>setClip(b.dataset.clip));
$('unit').onchange=e=>setFamily(e.target.value);$('view').onchange=e=>setView(e.target.value);
$('lod').onchange=e=>setLevel(+e.target.value);$('speed').onchange=e=>speed=+e.target.value;
$('play').onclick=()=>{if(phase!==null){time=phase*visible()[0].levels[level].actions[clip].getClip().duration;phase=null}paused(playing)};
$('phase').oninput=e=>{paused(true);phase=Math.min(.99999,+e.target.value/1000);draw()};
let drag;
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]};
canvas.onpointermove=e=>{if(!drag)return;yaw-=(e.clientX-drag[0])*.009;pitch=Math.max(.04,Math.min(1.48,pitch+(e.clientY-drag[1])*.007));drag=[e.clientX,e.clientY];draw()};
canvas.onpointerup=canvas.onpointercancel=()=>drag=null;
new ResizeObserver(draw).observe(canvas);
setLevel(0).then(()=>{
  const query=new URLSearchParams(location.search);
  if(units.some(([id])=>id===query.get('unit')))setFamily(query.get('unit'));
  if(Object.hasOwn(views[0].levels[0].actions,query.get('clip')))setClip(query.get('clip'));
  if(['three','map','side'].includes(query.get('view')))setView(query.get('view'));
  window.review={setLevel,setClip,setFamily,setView,paused,frame};
  let last=performance.now();
  function tick(t){const dt=Math.min(.1,(t-last)/1000);last=t;if(playing&&!document.hidden)frame(time+speed*dt);requestAnimationFrame(tick)}
  requestAnimationFrame(tick);
});
