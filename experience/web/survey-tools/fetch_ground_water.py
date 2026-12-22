import urllib.parse,subprocess,concurrent.futures,json,pathlib
from xml.etree import ElementTree as E
base='https://gsavalik.envir.ee/geoserver/etak/ows'
def fetch(a):
 site,b,n=a
 pars=dict(service='WFS',version='1.0.0',request='DescribeFeatureType',typeName='etak:'+n)
 call=lambda p: subprocess.check_output(['curl','-fsSL','--retry','2','--connect-timeout','15','--max-time','45',base+'?'+urllib.parse.urlencode(p)])
 typ=E.fromstring(call(pars));geom=next(el.get('name') for el in typ.iter('{http://www.w3.org/2001/XMLSchema}element') if el.get('type','').startswith('gml:'))
 pars.update(request='GetFeature',srsName='EPSG:4326',bbox=b+',EPSG:4326',propertyName=geom,outputFormat='application/json',maxFeatures=20000)
 raw=call(pars);d=json.loads(raw);assert len(d['features'])<20000 and d['type']=='FeatureCollection'
 pathlib.Path(f'{site}_{n}.geojson').write_bytes(raw);print(site,n,len(d['features']),len(raw),flush=True)
with concurrent.futures.ThreadPoolExecutor(4) as e:list(e.map(fetch,[(s,b,n) for s,b in [('riisa','24.947,58.459,25.025,58.499'),('koeru','25.974,58.946,26.057,59.013')] for n in ['e_202_seisuveekogu_a','e_203_vooluveekogu_a']]))
