"""Exercise only the public Riisa demo on a supplied local server. No coordinates are injected.
Usage: python experience/web/check_wetland_visitors.py http://localhost:8000/experience/web/"""
import os,sys
from playwright.sync_api import sync_playwright

assert len(sys.argv)==2,'Pass the public game root served on localhost.'
url=sys.argv[1].rstrip('/')+'/?habitat=riisa'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=b.new_page(viewport={'width':800,'height':470})
    pending=[];errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.route('**/wildlife/barnacle-goose.glb.gz',lambda req:pending.append(req))
    page.goto(url,wait_until='domcontentloaded')
    page.wait_for_function("passageCanvas.dataset.groundSurvey==='riisa-dtm5' && passageCanvas.dataset.sample",timeout=60000)
    page.locator('#passageRange').fill('13800') # The normal player controls pause at a usable viewpoint.
    page.wait_for_function("quickPause.textContent.includes('继续')",timeout=10000)
    for _ in range(80):
        if pending:break
        page.wait_for_timeout(100)
    assert len(pending)==1,'Expected one shared optional model request'
    before=page.evaluate("()=>[passageTime.textContent,passageRange.value,passageCanvas.dataset.sample]")
    assert not page.locator('#passageCanvas').get_attribute('data-wetland-birds')
    pending[0].continue_()
    page.wait_for_function("Number(passageCanvas.dataset.wetlandBirds)>0",timeout=20000)
    after=page.evaluate("()=>[passageTime.textContent,passageRange.value,passageCanvas.dataset.sample]")
    assert before==after,'Asset arrival must not resume flight or advance a bird'
    assert not errors and len(pending)==1,errors
    print('Optional public bird appeared while paused, one GLB request, no clock change, no page error.')
    b.close()
