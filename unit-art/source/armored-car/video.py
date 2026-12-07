from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import base64,io,subprocess
root=(Path(__file__).resolve().parents[2]/'assets/armored-car')
w,h,fps=864,470,24
font=lambda size:ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',size)
body,big=font(16),font(24)
proc=subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r',str(fps),'-i','-','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(root/'armored-cars.mp4')],stdin=subprocess.PIPE)
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=br.new_page(viewport={'width':960,'height':750},device_scale_factor=1)
 page.goto('http://127.0.0.1:3000/armored-car/');page.wait_for_function('!!window.review');page.evaluate('review.paused(true)')
 page.add_style_tag(content='canvas{width:864px!important;height:382px!important;}')
 for key,label,seconds,angle in [('Idle','Engine idle',2.0,'three'),('Walk','Normal drive',2.8,'three'),('Run','Hurried drive',3.4,'side'),('Retreat','Retreat',3.8,'three'),('Reverse','Reverse',2.5,'side')]:
    page.evaluate('([k,v])=>{review.setClip(k);review.setView(v)}',[key,angle])
    for step in range(round(seconds*fps)):
        data=page.evaluate('(t)=>{review.frame(t);return document.querySelector("canvas").toDataURL("image/jpeg",.94)}',step/fps)
        im=Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGB')
        result=Image.new('RGB',(w,h),'#f4f2e9');result.paste(im,(0,47));draw=ImageDraw.Draw(result)
        draw.text((20,7),label,fill='#253424',font=big);draw.text((w-20,14),'Ironfronts',fill='#586356',font=body,anchor='ra')
        for x,title in [(w//4,'Levels 1–3  ·  Utility car'),(3*w//4,'Levels 4–8  ·  Scout car')]:draw.text((x,439),title,font=body,fill='#33432e',anchor='ma')
        proc.stdin.write(result.tobytes())
        if key=='Walk' and step==0:result.save(root/'poster.jpg',quality=90)
    print(label,flush=True)
 br.close()
proc.stdin.close()
if proc.wait():raise RuntimeError('video encoder failed')
