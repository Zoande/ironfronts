from pathlib import Path
import struct,json
out=(Path(__file__).resolve().parents[2] / 'assets' / 'infantry')
b=(out/'infantry.glb').read_bytes();g=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]]);p=g['meshes'][0]['primitives'][0];tri=g['accessors'][p['indices']]['count']//3
html='''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Infantry · Ironfronts</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f2e9;color:#292d28;font:16px/1.45 "Instrument Sans",system-ui,sans-serif}
main{width:min(1120px,100%);margin:auto;padding:32px clamp(16px,5vw,60px) 60px}h1{font:normal clamp(40px,7vw,72px)/1.02 Georgia,serif;margin:4px 0 8px}small{letter-spacing:.13em;text-transform:uppercase;font-weight:650}p{margin:4px 0 16px}
header{display:flex;align-items:end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px}
a,button{color:inherit}a{font-weight:600;text-underline-offset:4px}.files{display:flex;gap:16px;margin-bottom:8px}nav{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}
button{border:1px solid #8e958b;border-radius:4px;padding:8px 14px;background:transparent;cursor:pointer;font:inherit;font-size:14px}button[aria-pressed=true]{background:#33453e;color:white;border-color:#33453e}
.stage{display:grid;place-items:center;overflow:hidden;background:#d1cdbf;border-radius:5px;height:min(72vh,720px);min-height:320px}
.stage img{height:100%;width:100%;object-fit:contain;min-height:0}canvas{width:100%;height:100%;touch-action:none;cursor:grab}canvas:active{cursor:grabbing}[hidden]{display:none!important}
h2{font:normal 32px Georgia,serif;margin:32px 0 7px}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
figure{margin:0;background:#bdc0ad;padding:12px;border-radius:4px;text-align:center}figcaption{font-weight:600}figure img{display:block;width:min(100%,235px);margin:auto}
.native{display:flex;align-items:center;justify-content:center;height:60px;gap:20px}.native img{margin:0}.note{font-size:14px;color:#4e594d;margin-top:8px}
@media(max-width:650px){.grid{grid-template-columns:1fr}.grid figure{display:grid;grid-template-columns:1fr 1.3fr;align-items:center}.native{grid-column:1/-1}}
</style><main><header><div><small>Ironfronts</small><h1>Infantry</h1><p>Close-detail model · COUNT triangles</p></div><div class="files"><a href="infantry.blend" download>Blender source ↓</a><a href="infantry.glb" download>GLB ↓</a></div></header>
<nav aria-label="Model view"><button data-view="front" aria-pressed="true">Front</button><button data-view="rear" aria-pressed="false">Rear</button><button data-view="orbit" aria-pressed="false">Orbit 3D</button></nav>
<div class="stage"><img id="still" src="infantry.png" alt="Infantry wearing a steel helmet and squared canvas field pack"><canvas hidden tabindex="0" aria-label="Orbit model with arrow keys or drag"></canvas></div><p class="note" id="status" aria-live="polite"></p>
<h2>Map-angle comparison</h2><p>All three figures use the same camera at a 45° pitch, the same lighting, and the same world scale. The lower row shows each view at 64 and 32 pixels wide.</p>
<div class="grid">FIGURES</div><p class="note"><a href="../militia/">Open the revised militia and centered cap</a></p></main>
<script type="module">
import {orbit} from './orbit.js';
const image=document.querySelector('#still'),cv=document.querySelector('canvas'),status=document.querySelector('#status');let viewer;
for(const btn of document.querySelectorAll('button[data-view]'))btn.onclick=async()=>{
  const view=btn.dataset.view,is3d=view==='orbit';cv.hidden=!is3d;image.hidden=is3d;
  for(const other of document.querySelectorAll('button'))other.setAttribute('aria-pressed',String(other===btn));
  status.textContent='';
  if(is3d){try{viewer??=orbit(cv);const draw=await viewer;draw();cv.focus();status.textContent='Drag or use the arrow keys to rotate. Scroll to zoom.'}catch(e){status.textContent=e.message+' Use Front or Rear for the rendered views.'}}
  else {image.src=view==='front'?'infantry.png':'rear.png';image.alt=view==='front'?'Infantry front three-quarter view':'Infantry rear three-quarter view'}
};
</script></html>'''
tiles=[]
for key,title in [('old','Current infantry'),('new','Revised infantry'),('../militia/new','Revised militia')]:
    tiles.append(f'<figure><figcaption>{title}</figcaption><img src="{key}-angle.png" alt="{title} at map angle"><div class="native"><img width="64" style="width:64px" src="{key}-angle.png" alt=""><img width="32" style="width:32px" src="{key}-angle.png" alt=""></div></figure>')
(out/'index.html').write_text(html.replace('COUNT',f'{tri:,}').replace('FIGURES',''.join(tiles)))
print(tri)
