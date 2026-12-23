"""Run against a local HTTP-served public checkout. Requires Playwright/Chromium.
Checks actual GPU uploads, released backing buffers and a real context loss at one fixed
public teaching camera; does not claim a real-GPU FPS or physical VRAM measurement.
"""
from argparse import ArgumentParser
from shutil import which
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

cfg = ArgumentParser(description=__doc__)
cfg.add_argument('web', help='example: http://127.0.0.1:8000/experience/web/')
cfg.add_argument('--chromium', default=which('chromium'))
cfg.add_argument('--alpine', action='store_true', help='test the Tatra DEM and constant wetness instead of regional classes')
args = cfg.parse_args()
if urlparse(args.web).hostname not in ('localhost', '127.0.0.1', '::1'):
    cfg.error('serve the public checkout on localhost')
WATCH = """
(() => {
  const sizes = new Set(window.alpineProbe ? [9_437_184] : [10_800_000,43_200_000]);
  window.__refs = [];
  window.__sha = [];
  window.hex = buf => Array.from(new Uint8Array(buf), v => v.toString(16).padStart(2, '0')).join('');
  const prototype = WebGL2RenderingContext.prototype;
  for (const name of ['texSubImage2D', 'texImage2D']) {
    const upload = prototype[name];
    prototype[name] = function(...args) {
      const data = args.find(v => ArrayBuffer.isView(v) && (sizes.has(v.byteLength) ||
        (window.alpineProbe && v.byteLength === 1 && v[0] === 64)));
      if (data) {
        if (data.byteLength > 1) __refs.push([data.byteLength,new WeakRef(data.buffer)]);
        __sha.push(crypto.subtle.digest('SHA-256', data).then(hex));
      }
      return upload.apply(this, args);
    };
  }
})();
"""
SCENE = """
async alpine => {
  const {makeWorld} = await import('./passage-world.js');
  const {solar} = await import('./passage.mjs');
  const {teachingWeather} = await import('./passage-weather.mjs');
  const [lat, lon, altitude] = alpine ? [49.23,20.072,2100] : [58.967408535,26.030216975,435];
  const ms = Date.parse('2014-10-05T09:45Z');
  const sun = solar(ms, lat, lon);
  window.canvas = document.body.appendChild(document.createElement('canvas'));
  window.world = await makeWorld(canvas, alpine, true);
  window.gl = canvas.getContext('webgl2');
  const state = {lat, lon, ms, sun, manual:true, speed:0, altitude, cameraHeight:altitude,
    side:0, range:1, bank:0, escort:false, yaw:1.14064, displayMode:'large', inspectFrame:true,
    weather:teachingWeather(lat, lon, ms, sun.up, true)};
  window.draw = async () => {
    world.render({...state}, 0, 0, -.095, 0);
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return [hex(await crypto.subtle.digest('SHA-256', pixels)), gl.getError()];
  };
  return draw();
}
"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 400, 'height': 225}, service_workers='block')
    errors, requests = [], []
    page.on('pageerror', lambda exception: errors.append(str(exception)))
    page.on('request', lambda req: requests.append(req.url))
    page.add_init_script('window.alpineProbe=' + ('true;' if args.alpine else 'false;') + WATCH)
    # Static driver only: all scene code and assets are from the real served checkout.
    page.route('**/residency-probe.html', lambda r: r.fulfill(content_type='text/html',
        body='<script type=importmap>{"imports":{"three":"../flight-studio/lib/three.module.min.js"}}</script>'))
    page.goto(args.web.rstrip('/')+'/residency-probe.html')
    cdp = page.context.new_cdp_session(page)
    page.evaluate(SCENE, args.alpine)
    page.wait_for_load_state('networkidle')
    def capture():
        # Do not compare a pre-survey coarse frame with an already-refined one.
        image = None
        stable = 0
        for _ in range(45):
            page.wait_for_timeout(65)
            current = page.evaluate('draw()')
            ready = page.evaluate("canvas.dataset.alpineCover === 'esa-2021'" if args.alpine else "canvas.dataset.groundSurvey === 'koeru-dtm5'")
            stable = stable + 1 if current == image and ready else 0
            image = current
            if stable >= 4:
                break
        if stable < 4:
            raise AssertionError('fixed public survey camera did not settle')
        page.wait_for_load_state('networkidle')
        hashes = page.evaluate('Promise.all(__sha)')
        cdp.send('HeapProfiler.collectGarbage')
        page.wait_for_timeout(60)
        cdp.send('HeapProfiler.collectGarbage')
        retained = page.evaluate('__refs.filter(([, r])=>r.deref()).length')
        assert image[1] == 0 and retained == 0 and not errors, (image, retained, errors)
        return image[0], hashes, len(requests)
    first, original, count = capture()
    assert len(original) == 2 and page.evaluate('world.codes.length') == (1536*1536 if args.alpine else 10800000)
    page.evaluate("""()=>{window.events=[];canvas.addEventListener('webglcontextlost',e=>{events.push('lost');e.preventDefault()});canvas.addEventListener('webglcontextrestored',()=>events.push('restored'));window.loss=gl.getExtension('WEBGL_lose_context');loss.loseContext()}""")
    page.wait_for_function("events.includes('lost')")
    page.wait_for_timeout(160)
    page.evaluate('loss.restoreContext()')
    page.wait_for_function("events.includes('restored')")
    restored, all_uploads, count2 = capture()
    assert restored == first and all_uploads == original*2 and count2 == count, (first, restored, original, all_uploads, count, count2, requests[count:])
    print('Original and restored visible frame and both optical rasters match; no source refetch; CPU copies released.')
    browser.close()
