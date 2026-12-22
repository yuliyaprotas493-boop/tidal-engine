import urllib.parse,concurrent.futures, subprocess,json
from pathlib import Path
from xml.etree import ElementTree as E
p=Path('estonia-structure');p.mkdir(exist_ok=True)
base='https://gsavalik.envir.ee/geoserver/etak/ows'
layers=['e_501_tee_j','e_303_haritav_maa_a','e_305_puittaimestik_a','e_203_vooluveekogu_j']
def get(params):
 url=base+'?'+urllib.parse.urlencode(params)
 return subprocess.check_output(['curl','-fsSL','--retry','2','--connect-timeout','12','--max-time','90',url]),url
def fetch(n):
 try:
  schema,_=get(dict(service='WFS',version='1.0.0',request='DescribeFeatureType',typeName='etak:'+n))
  props=[(x.get('name'),x.get('type','')) for x in E.fromstring(schema).iter('{http://www.w3.org/2001/XMLSchema}element')];geom=next(k for k,v in props if v.startswith('gml:'));fields=[geom]+[k for k,v in props if k in ('tyyp','katte_liik','laius','korgus_m','korgus')]
  params=dict(service='WFS',version='1.0.0',request='GetFeature',typeName='etak:'+n,srsName='EPSG:4326',bbox='25.84,58.92,26.075,59.05,EPSG:4326',outputFormat='application/json',propertyName=','.join(fields),maxFeatures=20000)
  raw,url=get(params);obj=json.loads(raw);assert obj['type']=='FeatureCollection' and obj.get('features'),raw[:280]
  assert len(obj['features'])<20000, 'Incomplete feature response'
  (p/(n+'.json')).write_bytes(raw);print(n,len(obj['features']),len(raw),url,fields,flush=True)
 except Exception as e:raise RuntimeError(n) from e
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:list(ex.map(fetch,layers))
