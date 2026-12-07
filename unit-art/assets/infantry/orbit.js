export async function orbit(canvas) {
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:false});
  if (!gl) throw Error('This browser does not support WebGL 2.');
  const response=await fetch('infantry.glb');
  if (!response.ok) throw Error('Model download failed.');
  const bytes=await response.arrayBuffer(), header=new DataView(bytes);
  const jsonLength=header.getUint32(12,true);
  const asset=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,jsonLength)));
  const binaryStart=28+jsonLength, primitive=asset.meshes[0].primitives[0];
  const program=gl.createProgram();
  function shader(stage,source) {
    const s=gl.createShader(stage);gl.shaderSource(s, source);gl.compileShader(s);
    if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
    layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 uv;
    uniform vec3 right, up, eye; uniform vec2 scale;
    out vec3 normal; out vec2 texcoord;
    void main(){ vec3 q=p-vec3(0.,.935,0.);
      gl_Position=vec4(dot(q,right)*scale.x,dot(q,up)*scale.y,-dot(q,eye)*.22,1.);
      normal=n;texcoord=uv; }`);
  shader(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float; in vec3 normal;in vec2 texcoord;uniform sampler2D paint;out vec4 color;
    void main(){ vec3 n=normalize(normal);float k=.59+.53*max(dot(n,normalize(vec3(-.5,1.,.72))),0.)
      +.15*max(dot(n,normalize(vec3(.8,.3,-.4))),0.);
      color=vec4(texture(paint,texcoord).rgb*k,1.); }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  function bind(index,target) {
    const a=asset.accessors[index],v=asset.bufferViews[a.bufferView];
    const data=new Uint8Array(bytes,binaryStart+(v.byteOffset??0),v.byteLength);
    const buffer=gl.createBuffer();gl.bindBuffer(target,buffer);gl.bufferData(target,data,gl.STATIC_DRAW);
    return a;
  }
  ['POSITION','NORMAL','TEXCOORD_0'].forEach((name,i)=>{
    const a=bind(primitive.attributes[name],gl.ARRAY_BUFFER);gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,i===2?2:3,a.componentType,false,asset.bufferViews[a.bufferView].byteStride||0,a.byteOffset||0);
  });
  const indices=bind(primitive.indices,gl.ELEMENT_ARRAY_BUFFER);
  const src=asset.images[0],v=asset.bufferViews[src.bufferView];
  const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes,binaryStart+(v.byteOffset??0),v.byteLength)],{type:src.mimeType}));
  const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);bitmap.close();
  gl.generateMipmap(gl.TEXTURE_2D);gl.enable(gl.DEPTH_TEST);
  const uni=Object.fromEntries(['right','up','eye','scale'].map(n=>[n,gl.getUniformLocation(program,n)]));
  let yaw=.3,pitch=.18,zoom=1;
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
    const dpr=Math.min(devicePixelRatio,1.6);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(.66,.65,.60,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const a=Math.sin(yaw),b=Math.cos(yaw),c=Math.sin(pitch),d=Math.cos(pitch);
    gl.uniform3f(uni.right,b,0,-a);gl.uniform3f(uni.up,-a*c,d,-b*c);gl.uniform3f(uni.eye,a*d,c,b*d);
    gl.uniform2f(uni.scale,zoom*.97*h/w,zoom*.97);
    gl.drawElements(gl.TRIANGLES,indices.count,indices.componentType,indices.byteOffset||0);
  }
  let drag=null;
  canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)};
  canvas.onpointermove=e=>{if(!drag)return;yaw-=(e.clientX-drag[0])*.012;pitch=Math.max(-.55,Math.min(1.48,pitch+(e.clientY-drag[1])*.009));drag=[e.clientX,e.clientY];draw()};
  canvas.onpointerup=canvas.onpointercancel=()=>{drag=null};
  canvas.onkeydown=e=>{const step=.15;if(e.key==='ArrowLeft')yaw-=step;else if(e.key==='ArrowRight')yaw+=step;else if(e.key==='ArrowUp')pitch=Math.min(1.48,pitch+step);else if(e.key==='ArrowDown')pitch=Math.max(-.55,pitch-step);else return;e.preventDefault();draw()};
  canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.65,Math.min(2.5,zoom*Math.exp(-e.deltaY*.001)));draw()};
  new ResizeObserver(draw).observe(canvas);draw();return draw;
}
