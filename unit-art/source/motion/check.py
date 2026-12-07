from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw
import base64,io
w=(Path(__file__).resolve().parents[1] / 'motion')
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=br.new_page(viewport={'width':960,'height':750});page.on('pageerror',lambda m:print('PAGE ERROR',m));page.on('console',lambda m:print(m.text[:500]) if m.type=='error' else None);page.goto('http://127.0.0.1:3000/motion/');page.wait_for_function('!!window.review');page.evaluate('review.paused(true)');sheet=Image.new('RGB',(960,760),'#eee')
 for j,k in enumerate(['Walk','Retreat','HurriedWalk','Idle']):
    page.evaluate('(k)=>{review.setClip(k);review.setView("side")}',k)
    for i,f in enumerate([0,.16,.32,.5]):
        data=page.evaluate('(f)=>{review.scrub(f);return document.querySelector("canvas").toDataURL("image/jpeg",.91)}',f)
        im=Image.open(io.BytesIO(base64.b64decode(data.split(',')[1])));im.thumbnail((240,160));sheet.paste(im,(240*i,190*j));ImageDraw.Draw(sheet).text((240*i,190*j+160),f'{k}  {f}',fill='black')
 sheet.save(w/'check.jpg');br.close()
