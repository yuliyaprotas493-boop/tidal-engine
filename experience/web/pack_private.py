"""--demo 生成无定位档案的教学版。传入私人档案时禁止分享输出。"""
from pathlib import Path
from base64 import b64encode
import gzip, json, sys, hashlib, re

web=Path(__file__).resolve().parent
studio=web.parent/'flight-studio'
out=Path(sys.argv[2]).resolve()
if web.parents[1] in out.parents or out.suffix.lower()!='.html':
    raise SystemExit('请指定仓库之外的新 HTML 文件')
public=sys.argv[1]=='--demo'
if not public:
    rows=json.loads(Path(sys.argv[1]).read_text())
    raw=json.dumps(rows,separators=(',',':'))
    if hashlib.sha256(raw.replace('.0,',',').replace('.0]',']').encode()).hexdigest()!='c173eaa69ce7991a3228418802cf18547174cbba301bce58661f25f990cf53ef':
        raise SystemExit('需要已核验的 3104 track-points.json')
def uri(content,kind):
    return 'data:'+kind+';base64,'+b64encode(content).decode()

files=[web/n for n in ['passage-ui.js','passage-camera.js','passage-eye-sweep.mjs','eye-broadphase.mjs','passage-world.js','passage-ravine.mjs','survey-ground.mjs','passage-skylight.js','passage-light.js','passage-land.js','passage-weather.mjs','passage-rain.js','wingmates.js','passage-settlement.js','passage-streets.js','passage-roofs.mjs','passage-woodland.js','tree-sites.mjs','trunk-space.mjs','forest-pilot.mjs','wood-roof-mask.mjs','passage-log.js','passage-sound.js','passage-score.js','flight-dynamics.mjs','passage-cartography.js','passage-sea.js','passage.mjs','formation.mjs','wild-flock.mjs','pilot-input.mjs','study-cover.mjs','stand-survey.mjs','study-habitat.mjs','local-ground.mjs']]
if public:files+=[web/'passage-flyway.mjs',web/'passage-flyway.js']
files+=[studio/n for n in ['flock.js','ecology.mjs']]
files+=list((studio/'lib').glob('*.js'))
def name(path):
    return 'three' if path.name=='three.module.min.js' else 'tidal-'+path.name
terrain_args=[a.removeprefix('--terrain=') for a in sys.argv[3:] if a.startswith('--terrain=')]
if terrain_args and (not public or len(terrain_args)!=1 or terrain_args[0] not in ('riisa','koeru','tatra')):
    raise SystemExit('--terrain=riisa, --terrain=koeru or --terrain=tatra requires a public teaching pack')
if public and terrain_args==['riisa']:files.extend([web/'riisa-boardwalk.mjs',web/'passage-thicket.js'])
if public and terrain_args==['riisa']:files.extend([web/'riisa-field-guide.mjs',web/'habitat-scout.mjs',web/'ground-flight.mjs',studio/'ground-pose.mjs'])
canopy_detail='--detail-canopy' in sys.argv[3:]
if canopy_detail and not(public and terrain_args==['riisa']):raise SystemExit('--detail-canopy requires --demo --terrain=riisa')
if canopy_detail:files.append(web/'field-shape.mjs')
if terrain_args:files.append(web/'passage-orthophoto.js')
imports={}
for path in files:
    code=path.read_text()
    for other in files:
        for prefix in ['../flight-studio/lib/','./lib/','../flight-studio/','./']:
            code=code.replace(prefix+other.name,name(other))
    code=code.replace("new URL('land.png',import.meta.url).href","globalThis.maps.land")
    if path==studio/'flock.js':
        model_url="new URL('./models/'+id+'.glb',import.meta.url).href"
        load_call='new GLTFLoader().loadAsync('+model_url+')'
        if code.count(load_call)!=1:raise ValueError('recheck packaged GLTFLoader entry point')
        if public:code=code.replace(load_call,'new GLTFLoader().parseAsync(await globalThis.tidalBirdBytes(),"")')
        else:code=code.replace(model_url,'globalThis.maps.bird')
    imports[name(path)]=uri(code.encode(),'text/javascript')
# Public area extras must not enlarge private trace packs. The browser
# already uses lossless WebP for forest. Only the container changes here.
def map_asset(k):
    path=web/(k+'.png')
    if not public:return uri(path.read_bytes(),'image/png')
    # Offline public teaching reuses the same verified files as the live renderer.
    compact=path.with_suffix('.webp')
    if k in ('surface','tatra','relief') and compact.is_file():return uri(compact.read_bytes(),'image/webp')
    from offline_images import public_map_uri
    return public_map_uri(path)
# With --music, keep the two original playable recordings beside the public HTML instead of embedding 3.3 MB (plus base64).
# Private/local historical packages never load or copy these sounds.
with_music=public and '--music' in sys.argv[3:]
if '--music' in sys.argv[3:] and not public:raise SystemExit('--music is for the public teaching example only')
if with_music:
    if out.exists():raise SystemExit('output already exists')
    directory=out.parent/'tidal-music'
    audio=[(web.parent/'atlas'/'web'/n,directory/n) for n in ('bgm-escort-v3.ogg','bgm-sunshine-loop.ogg')]
    for src,dst in audio:
        if not src.is_file():raise SystemExit('missing original score: '+src.name)
        if dst.exists() and dst.read_bytes()!=src.read_bytes():raise SystemExit('existing different sidecar: '+dst.name)
    directory.mkdir(exist_ok=True)
    for src,dst in audio:
        if not dst.exists():
            with dst.open('xb') as f:f.write(src.read_bytes())
maps={k:map_asset(k) for k in ('land','relief','surface','tatra')}
# Optional single survey for portable teaching; never in a private package.
if terrain_args:
    from offline_images import site_photo,site_land_material
    k=terrain_args[0];maps[k+'Ground']=uri((web/(k+'-ground.bin.gz')).read_bytes(),'application/gzip')
    if k!='tatra':
        maps['sitePhoto']=site_photo(web,k,public)  # small chart and progressive preview
        maps['siteLand']=site_land_material(web,k,public)  # exact chosen site's full land response
    if public and k=='riisa':
        maps['swardRelief']=uri((web/'riisa-sward-relief.webp').read_bytes(),'image/webp')
        maps['forestThicket']=uri((web/'riisa-thicket.bin.gz').read_bytes(),'application/gzip')
        for patch in ('pool','bend'):
            maps[patch+'Relief']=uri((web/('riisa-'+patch+'-1m.bin.gz')).read_bytes(),'application/gzip')
    if public and k=='koeru':maps['koeruCropRoot']=uri((web/'koeru-crop-root.bin.gz').read_bytes(),'application/gzip')
    if public and k=='tatra':maps['tatraHabitat']=uri((web/'tatra-cover-2021.bin.gz').read_bytes(),'application/gzip')
    if public and k=='riisa':maps['rootBedMaterial']=uri((web/'riisa-forest-duff.webp').read_bytes(),'image/webp')
    if canopy_detail:
        maps['pineSeeds']=[uri((web/'seed-views'/n).read_bytes(),'application/gzip') for n in ['layout.bin.gz','pine-0.seed.gz','pine-1.seed.gz']]
        maps['pineWorker']=uri((web/'pine-project-worker.js').read_bytes(),'text/javascript')
if public:
    maps['meadowRaptor']=uri((web/'wildlife/rough-legged-hawk.glb.gz').read_bytes(),'application/gzip')
    maps['wetlandGoose']=uri((web/'wildlife/barnacle-goose.glb.gz').read_bytes(),'application/gzip')
    maps['musicSidecar']=with_music
    maps['streets']=uri((web/'koeru-streets.bin.gz').read_bytes(),'application/gzip')
    maps['estoniaStructure']=uri((web/'estonia-structure.webp').read_bytes(),'image/webp')
    maps['woodRoof']=uri((web/'koeru-wood-roofs.bin.gz').read_bytes(),'application/gzip')
    maps['riisaCanopy']=uri((web/'riisa-canopy-2023.bin').read_bytes(),'application/octet-stream')
    maps['riisaCover']=uri((web/'riisa-worldcover-2021.png').read_bytes(),'image/png')
    maps['village']=uri((web/'tutorial-villages.glb.gz').read_bytes(),'application/gzip')
maps['woodland']=uri((web/'woodland.webp').read_bytes(),'image/webp')
maps['wingmate']=uri((web/'wingmate.idx').read_bytes(),'application/octet-stream')
# All public packs store the original GLB only once, with lossless transport encoding.
bird=(studio/'models/white-fronted-goose.glb').read_bytes()
if public:
    # parseAsync receives a self-contained GLB, never an implicit external dependency.
    gltf=json.loads(bird[20:20+int.from_bytes(bird[12:16],'little')])
    if any('uri' in a for kind in ('buffers','images') for a in gltf.get(kind,[])):raise ValueError('external URI in offline bird')
    imports['tidal-offline-bird']=uri((web/'offline-bird.mjs').read_bytes(),'text/javascript')
    imports['tidal-fflate-gunzip']=uri((web/'vendor/fflate-gunzip-0.8.4.mjs').read_bytes(),'text/javascript')
    maps['packedBird']=uri(gzip.compress(bird,compresslevel=9,mtime=0),'application/gzip')
else:maps['bird']=uri(bird,'model/gltf-binary')
src=(web/'index.html').read_text()
def excerpt(a,b):
    return src[src.index(a):src.index(b,src.index(a))]
ui=excerpt('<style>\n#journey','</dialog>')+'</dialog>'
js=excerpt('const FIRST=','// 仅保留旧版研究工具源码')
doc='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>潮汐重影 · 3104 私人离线版</title>
<style>body{margin:0;background:#081323}button,select{font:inherit}*{box-sizing:border-box}</style>'''
doc+='<!-- '+(studio/'lib/LICENSE').read_text()+' -->'
if public:doc+='<!-- '+(web/'vendor/fflate-LICENSE.txt').read_text()+' -->'
if terrain_args and terrain_args[0]!='tatra':
    doc+='<meta name="dc.rights" content="Orthophoto: Republic of Estonia Land and Spatial Development Board (Maa- ja Ruumiamet), foto. Retrieved 2026-12-22; capture date unknown. https://geoportaal.maaruum.ee/opendata-licence">'
if public and terrain_args==['tatra']:
    doc+='<meta name="dc.rights" content="produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. https://doi.org/10.5270/ESA-c5d3d65">'
    doc+='<meta name="dc.rights" content="Tatra habitat (resampled class fractions): © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/ ; https://doi.org/10.5281/zenodo.7254221">'
if public:from offline_modules import portable_importmap
doc+=(portable_importmap(imports) if public else '<script type="importmap">'+json.dumps(dict(imports=imports))+'</script>')+ui
if public:
    doc+='<script>globalThis.maps='+json.dumps(maps)+'</script><script type="x/tidal-main">'
    doc+='import {startPassage} from "tidal-passage-ui.js";'
else:doc+='<script type="module">import {startPassage} from "tidal-passage-ui.js";globalThis.maps='+json.dumps(maps)+';'
if public:
    doc+='import {packedBirdBytes} from "tidal-offline-bird";globalThis.tidalBirdBytes=packedBirdBytes(globalThis.maps,'+str(len(bird))+');'
doc+=js
if public:
    doc=doc.replace('3104 私人离线版','秋迁伴飞 · 教学版')
    doc+='startPassage({parseTrack,greatCircle,GAP})</script></html>'
else:
    doc+='startPassage({parseTrack,greatCircle,GAP,localFile:new Blob(['+json.dumps(raw)+'])})</script></html>'
with out.open('x',encoding='utf-8') as f:
    f.write(doc)
