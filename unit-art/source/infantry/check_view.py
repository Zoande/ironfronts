from playwright.sync_api import sync_playwright
from pathlib import Path
w=(Path(__file__).resolve().parents[1] / 'infantry')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    p=browser.new_page(viewport={'width':1024,'height':800})
    p.goto('http://127.0.0.1:3000/infantry/')
    p.get_by_role('button',name='Rear',exact=True).click()
    assert p.locator('#still').get_attribute('src')=='rear.png'
    p.get_by_role('button',name='Orbit 3D').click()
    p.get_by_text('Drag or use the arrow keys',exact=False).wait_for(timeout=15000)
    p.locator('canvas').screenshot(path=str(w/'orbit-check.png'))
    p.locator('canvas').press('ArrowRight')
    p.locator('canvas').screenshot(path=str(w/'orbit-turned.png'))
    assert (w/'orbit-check.png').read_bytes()!=(w/'orbit-turned.png').read_bytes()
    print('Orbit and view switching verified')
    browser.close()
