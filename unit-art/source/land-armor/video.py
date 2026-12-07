"""Film the exported GLBs. Serve unit-art/assets locally and pass its land-armor URL."""
import base64
import io
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]/'assets/land-armor'
url = sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:3000/land-armor/'
w, h, fps = 768, 432, 20
font = lambda size: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', size)
title, text = font(22), font(15)
shots = [
    ('heavy-tank','Heavy tank','Walk','Normal travel','three',2.45),
    ('artillery','Field artillery','Idle','Parked','three',1.45),
    ('artillery','Field artillery','Run','Hurried travel  ←','side',2.00),
    ('light-tank','Light tank','Run','Hurried travel','three',2.35),
    ('medium-tank','Medium tank','Reverse','Reverse','side',2.05),
    ('heavy-tank','Heavy tank','Retreat','Retreat','three',2.7),
    ('all','Field artillery and tanks','Walk','Shared map scale','map',2.0),
]
encoder = subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r',str(fps),'-i','-','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(root/'land-armor.mp4')],stdin=subprocess.PIPE)
with sync_playwright() as pw:
    with pw.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']) as browser:
        page=browser.new_page(viewport={'width':960,'height':750},device_scale_factor=1)
        page.on('pageerror',lambda e: print(e,flush=True))
        page.goto(url);page.wait_for_function('!!window.review');page.evaluate('review.paused(true)')
        page.add_style_tag(content=f'canvas{{width:{w}px!important;height:{h-47}px!important}}')
        for lod in (1,2,0):page.evaluate('(n)=>review.setLevel(n)',lod)
        for unit, name, clip, label, angle, seconds in shots:
            page.evaluate('([u,k,a])=>{review.setFamily(u);review.setClip(k);review.setView(a)}',[unit,clip,angle])
            for i in range(round(seconds*fps)):
                result=page.evaluate('(t)=>{review.frame(t);return document.querySelector("canvas").toDataURL("image/jpeg",.94)}',i/fps)
                img=Image.open(io.BytesIO(base64.b64decode(result.split(',')[1]))).convert('RGB')
                frame=Image.new('RGB',(w,h),'#f4f2e9');frame.paste(img,(0,47));draw=ImageDraw.Draw(frame)
                draw.text((16,8),name,fill='#293329',font=title)
                draw.text((w-16,15),label,fill='#455143',font=text,anchor='ra')
                if unit=='all':
                    for j,n in enumerate(['Field artillery','Light tank','Medium tank','Heavy tank']):
                        draw.text((9+(j%2)*w//2,49+(j//2)*(h-47)//2),n,font=text,fill='#273427')
                encoder.stdin.write(frame.tobytes())
            print(name,label,flush=True)
encoder.stdin.close()
if encoder.wait():raise RuntimeError('video encoder failed')
