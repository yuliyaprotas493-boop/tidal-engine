"""Build material coefficients for the two *fixed public* teaching sites.

Use outside the checkout with a local cache. Only a missing source is fetched.
No flight file, route-dependent request or map credentials. Requires NumPy,
SciPy and Pillow, as for bake_orthophotos.py.
Source: Maa- ja Ruumiamet WMS of10000 (see ../README.md). Not 2014 data.
"""
from pathlib import Path
import argparse, hashlib, json, urllib.request
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from PIL import Image

# Survey rectangles in WGS84; samples are located at cell centres.
areas = {
    'koeru': ((25.924, 58.953, 26.040, 59.013), (3584, 3584)),
    'riisa': ((24.927, 58.460, 25.047, 58.522), (3072, 3072)),
}
service = ('https://kaart.maaamet.ee/wms/alus?SERVICE=WMS&VERSION=1.1.1&'
           'REQUEST=GetMap&LAYERS=of10000&STYLES=&SRS=EPSG:3301&')
dst = Path(__file__).resolve().parent.parent / 'topo'

def est97(lon, lat):
    """EPSG:3301 Lambert Conformal Conic 2SP on GRS80, east/north metres."""
    f = 1/298.257222101
    e = np.sqrt(f*(2-f))
    def t(x):
        s = e*np.sin(x)
        return np.tan(np.pi/4-x/2) / ((1-s)/(1+s))**(.5*e)
    def m(x):
        return np.cos(x) / np.sqrt(1-(e*np.sin(x))**2)
    p, q, origin = np.deg2rad([59+1/3, 58, 57.5175539305556])
    n = np.log(m(p)/m(q)) / np.log(t(p)/t(q))
    k = 6378137*m(p) / (n*t(p)**n)
    theta = n*np.deg2rad(lon-24)
    h = k*t(np.deg2rad(lat))**n
    return 500000+h*np.sin(theta), 6375000+k*t(origin)**n-h*np.cos(theta)

def request_for(site):
    (w,s,e,n), _ = areas[site]
    left = int(est97(w,n)[0]//100)*100-100
    bottom = int(est97(w,s)[1]//100)*100
    length = 7168 if site=='koeru' else 7424
    assert left < est97(w,n)[0]-3 and bottom < est97(w,s)[1]-3
    assert left+length > est97(e,s)[0]+3 and bottom+length > est97(e,n)[1]+3
    box = f'{left},{bottom},{left+length},{bottom+length}'
    url = service+f'BBOX={box}&WIDTH=4096&HEIGHT=4096&FORMAT=image/jpeg'
    return url, left, bottom, length

def obtain(site, cache):
    url, left, bottom, span = request_for(site)
    file = cache / (site+'-3301.jpg')
    if not file.exists():
        req = urllib.request.Request(url, headers={'User-Agent':'tidal-engine-public-cartography-build/1.0'})
        with urllib.request.urlopen(req, timeout=65) as res:
            raw = res.read(26000000)
        if raw[:2]!=b'\xff\xd8':
            raise ValueError(raw[:500])
        cache.mkdir(parents=True,exist_ok=True)
        file.write_bytes(raw)
    return file

def response(rgb):
    # Estimate material, not captured radiance. Compress the dark part of
    # cast shadows and bright roof/glint outliers against two neighbourhoods.
    # Preserve the narrower, coherent contrast of swaths and forest breaks.
    src = rgb.astype('f')/255
    y = .24*src[:,:,0]+.67*src[:,:,1]+.09*src[:,:,2]
    local = gaussian_filter(y, 1.55)
    area = gaussian_filter(y, 6.)
    detail = y-local
    body = np.clip(local, area*.58, area*1.39+.018)
    value = body + .10*(body-.40) + .065*np.tanh(detail/.060)
    value = np.clip(value, .112, .754)
    chroma = np.clip(src/(y[:,:,None]+.0001), .52, 1.47)
    # sqrt-encoded, bounded RGB coefficients; the shader supplies all lights.
    root = (value[:,:,None]*.91+.012)*(.12+.88*chroma)
    return np.clip(root*255+.5, 1, 245).astype('uint8')

def bake(site, cache):
    url, left, bottom, span = request_for(site)
    file = obtain(site, cache)
    with Image.open(file) as frame:
        assert frame.size==(4096,4096) and frame.mode=='RGB'
        values = np.asarray(frame)
    (w,s,e,n), (nx,ny) = areas[site]
    out = np.empty((ny,nx,3), dtype='uint8')
    xs = w+(np.arange(nx)+.5)*(e-w)/nx
    # Work in strips, halo > 4 sigma. No lighting seam at strip boundaries.
    for y in range(0,ny,256):
        a,b = max(0,y-26),min(ny,y+256+26)
        ys = n-(np.arange(a,b)[:,None]+.5)*(n-s)/ny
        u,v = est97(xs,ys)
        ij = ((bottom+span-v)*(4096/span)-.5,(u-left)*(4096/span)-.5)
        coefficients = np.stack([map_coordinates(values[:,:,k],ij,order=1) for k in range(3)],axis=-1)
        out[y:y+256] = response(coefficients)[y-a:y-a+256]
    target = dst / (site+'-land.webp')
    Image.fromarray(out).save(target,quality=82,method=5)
    digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
    return dict(id=site,source=url,sourceSHA256=digest(file),bounds=[w,s,e,n],size=[nx,ny],
                captured=None,bytes=target.stat().st_size,materialSHA256=digest(target))

if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    records = []
    for area in areas:
        records.append(bake(area, args.cache))
        print(area,records[-1]['bytes'],flush=True)
    Path(__file__).with_name('land-response.json').write_text(json.dumps(records, indent=2)+'\n',encoding='utf-8')
