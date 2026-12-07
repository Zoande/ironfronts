/** Off-game flight study of the exported GLBs. Canvas coordinates are fixed for the reel. */
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const fleet=[
  ['light-fighter','Light fighter',11.9],
  ['medium-bomber','Medium bomber',19.2],
  ['heavy-bomber','Heavy bomber',29.4],
];

function cloudTexture() {
  const size=384, canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(size,size);
  // Periodic noise tiles the horizon without scrolling across a visible texture seam.
  function noise(x,y,n) {
    const ix=Math.floor(x*n),iy=Math.floor(y*n);
    const smooth=t=>t*t*(3-2*t);
    const fx=smooth(x*n-ix),fy=smooth(y*n-iy);
    const hash=(a,b)=>{
      const s=Math.sin((a%n)*127.1+(b%n)*311.7+n*14.3)*43758.5453;
      return s-Math.floor(s);
    };
    return ((1-fx)*hash(ix,iy)+fx*hash(ix+1,iy))*(1-fy)
      +((1-fx)*hash(ix,iy+1)+fx*hash(ix+1,iy+1))*fy;
  }
  for (let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const v=[3,6,12,24,48].reduce((s,n,i)=>s+noise(x/size,y/size,n)*(.54**i),0)/2.07;
    const cloud=Math.max(0,Math.min(1,(v-.31)*2.65));
    const a=4*(y*size+x);
    for(let i=0;i<3;i++) pixels.data[a+i]=[151,174,187][i]+[78,58,47][i]*cloud;
    pixels.data[a+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const texture=new T.CanvasTexture(canvas);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.colorSpace=T.SRGBColorSpace;
  texture.repeat.set(28,28);
  return texture;
}

export async function makeStudy() {
  const width=960,height=540;
  const canvas=document.createElement('canvas');
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(width,height,false);
  renderer.outputColorSpace=T.SRGBColorSpace;
  const scene=new T.Scene();
  scene.background=new T.Color(0xbfced3);
  scene.fog=new T.FogExp2(0xc8d4d7,.0025);
  const clouds=cloudTexture();
  const floor=new T.Mesh(new T.PlaneGeometry(2000,2000),new T.MeshBasicMaterial({map:clouds}));
  floor.rotation.x=-Math.PI/2;
  scene.add(floor);
  scene.add(new T.HemisphereLight(0xfff6df,0xc3cdd0,2.4));
  const sun=new T.DirectionalLight(0xffefd7,3.0);
  sun.position.set(-5,9,7);
  scene.add(sun);
  const rim=new T.DirectionalLight(0xd8ebff,1.25);
  rim.position.set(6,4,-7);
  scene.add(rim);
  const camera=new T.PerspectiveCamera(29,width/height,.05,1600);
  const loader=new GLTFLoader(), models=[];
  for(const [id,title,span] of fleet) {
    const url=new URL('../../assets/aircraft/'+id+'/'+id+'-lod0.glb',import.meta.url);
    const glb=await loader.loadAsync(url.href);
    const mixer=new T.AnimationMixer(glb.scene);
    const actions=Object.fromEntries(glb.animations.map(clip=>[clip.name,mixer.clipAction(clip)]));
    if(!['Cruise','BankLeft','BankRight'].every(k=>actions[k])) throw Error('Missing clip on '+id);
    glb.scene.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false;});
    scene.add(glb.scene);
    models.push({id,title,span,mesh:glb.scene,mixer,actions});
  }
  const output=document.createElement('canvas');
  output.width=width; output.height=height;
  const ctx=output.getContext('2d');
  function label(title,clip) {
    const shade=ctx.createLinearGradient(0,height-97,0,height);
    shade.addColorStop(0,'rgba(14,32,39,0)');
    shade.addColorStop(1,'rgba(14,32,39,.63)');
    ctx.fillStyle=shade;ctx.fillRect(0,height-97,width,97);
    ctx.fillStyle='#fffbec';ctx.font='bold 30px Georgia, serif';ctx.fillText(title,30,height-29);
    ctx.font='17px sans-serif';ctx.textAlign='right';ctx.fillText(clip,width-30,height-31);
    ctx.textAlign='left';
  }
  return (index,clip,time,totalTime)=>{
    const lineup=index===3;
    models.forEach((v,i)=>{
      v.mesh.visible=lineup || i===index;
      if(!v.mesh.visible)return;
      v.mesh.position.set(lineup?[-16.4,.15,26.6][i]:0,0,lineup?[3,-3,-1][i]:0);
      v.mixer.stopAllAction();
      const action=v.actions[clip];action.reset().play();
      v.mixer.update(time%action.getClip().duration);
    });
    const v=models[index] ?? models[2];
    floor.position.y=lineup?-21:-v.span*.77;
    clouds.offset.set(totalTime*.006,-totalTime*.026);
    if(lineup){
      const look=new T.Vector3(8,0,-1);
      camera.position.set(8,65,58);
      camera.lookAt(look);
    }else{
      const angle=.66+Math.sin(totalTime*.32)*.18;
      const distance=v.span*[1.72,1.56,1.48][index];
      camera.position.set(distance*Math.sin(angle),distance*(.45+.08*Math.cos(totalTime*.3)),distance*Math.cos(angle));
      camera.lookAt(0,0,0);
    }
    renderer.render(scene,camera);
    ctx.drawImage(canvas,0,0);
    const labels={Cruise:'Cruise',BankLeft:'Bank left',BankRight:'Bank right'};
    label(lineup?'Aircraft silhouettes':v.title,lineup?'Shared scale':labels[clip]);
    return output.toDataURL('image/jpeg',.94).split(',')[1];
  };
}
