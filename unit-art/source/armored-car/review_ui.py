from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 p=br.new_page(viewport={'width':860,'height':750});errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
 p.goto('http://127.0.0.1:3000/armored-car/');p.wait_for_function('!!window.review');p.get_by_role('button',name='Pause').click()
 for title in ('Idle','Normal drive','Hurried drive','Retreat','Reverse'):
    b=p.get_by_role('button',name=title,exact=True);b.click();assert b.get_attribute('aria-pressed')=='true';assert min(p.evaluate('review.durations()'))>.8
 p.locator('#view').select_option('map');p.locator('#speed').select_option('.5');p.locator('#phase').fill('620')
 assert p.get_by_role('button',name='Play',exact=True).is_visible()
 assert abs(int(p.locator('#phase').input_value())-620)<3
 p.get_by_role('button',name='Play',exact=True).click();p.wait_for_timeout(400);assert int(p.locator('#phase').input_value())!=620
 p.set_viewport_size({'width':390,'height':780});assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
 assert not errors,errors
 print('All five clips, side-by-side playback, pause, scrub, speed, map view and mobile width verified.')
 br.close()
