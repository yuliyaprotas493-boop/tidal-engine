"""Build one fixed, public teaching habitat; never inspect tracks or fetch from the browser.

Usage: /usr/bin/python3 extract_riisa_cover.py OUTPUT_DIRECTORY [cached-official-tile.tif]
Requires system GDAL with GeoTIFF/cURL and Pillow. The crop stays on the native source
grid (no resampling, interpolation, or colour table conversion).
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

from osgeo import gdal, osr
from PIL import Image

DATASET = 'ESA_WorldCover_10m_2021_v200_N57E024_Map.tif'
URL = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/' + DATASET
SOURCE_SHA256 = 'd356f59d404a9a20d538752343d3ffe1ebc2bc887766326ae1715a1698aee8ef'
BOUNDS = (24.922, 58.458, 25.060, 58.529)
CODES = {0,10,20,30,40,50,60,70,80,90,95,100}
NAME = 'riisa-worldcover-2021'
def sha(b):
    return hashlib.sha256(b).hexdigest()

def build(out, cache=None):
    gdal.UseExceptions()
    for key, value in [('GDAL_DISABLE_READDIR_ON_OPEN','EMPTY_DIR'),('GDAL_HTTP_CONNECTTIMEOUT','15'),
                       ('GDAL_HTTP_TIMEOUT','40'),('GDAL_HTTP_MAX_RETRY','2'),('GDAL_HTTP_RETRY_DELAY','3')]:
        gdal.SetConfigOption(key, value)
    if cache:
        with Path(cache).open('rb') as f:
            dig=hashlib.sha256()
            for b in iter(lambda:f.read(1<<20),b''):dig.update(b)
        if dig.hexdigest()!=SOURCE_SHA256:raise ValueError('unexpected release of the source TIFF')
    src=gdal.Open(str(cache) if cache else '/vsicurl/' + URL)
    band=src.GetRasterBand(1)
    sr=osr.SpatialReference(wkt=src.GetProjection())
    if sr.GetAuthorityCode(None)!='4326':raise ValueError('expected the EPSG:4326 source')
    x,dx,skewx,y,skewy,dy=src.GetGeoTransform()
    if src.RasterXSize!=36000 or src.RasterYSize!=36000 or band.DataType!=gdal.GDT_Byte or max(abs(x-24),abs(y-60),abs(skewx),abs(skewy),abs(dx-1/12000),abs(dy+1/12000))>1e-9:
        raise ValueError('source geotransform does not match the native N57E024 grid')
    west,south,east,north=BOUNDS
    left,top,width,height=[round(a) for a in ((west-x)/dx,(north-y)/dy,(east-west)/dx,(south-north)/dy)]
    actual=[x+left*dx,y+(top+height)*dy,x+(left+width)*dx,y+top*dy]
    if (width,height)!=(1656,852) or any(abs(a-b)>1e-10 for a,b in zip(actual,BOUNDS)):
        raise ValueError('window is not aligned to native pixels')
    # ReadRaster at an equal source and destination size selects the actual full-resolution band.
    raw=bytes(band.ReadRaster(left,top,width,height))
    hist=Counter(raw)
    if len(raw)!=width*height or set(hist)-CODES or not {10,80,90}.issubset(hist):
        raise ValueError('unexpected size/classes for the Riisa forest, pool and wetland region')
    out.mkdir(exist_ok=True,parents=True)
    p=out/(NAME+'.png');img=Image.frombytes('L',(width,height),raw);img.save(p,compress_level=9,optimize=True)
    with Image.open(p) as check:
        if check.mode!='L' or check.tobytes()!=raw:raise ValueError('export changed scientific classes')
    meta={'id':'esa-worldcover-2021-v200-riisa','source_url':URL,'source_asset_sha256':SOURCE_SHA256,'doi':'10.5281/zenodo.7254221',
          'license':'CC-BY-4.0','attribution':'© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium',
          'usage':'Public regional 2021 habitat interpretation. Not private telemetry, a stem or ditch survey, or evidence of habitat in 2014.',
          'wgs84_outer_edges_wsen':BOUNDS,'source_window_xywh':[left,top,width,height],
          'pixel_pitch_degrees':[dx,dy],'stored_north_up':True,'nodata':0,'class_counts':dict(sorted(hist.items())),
          'decoded_sha256':sha(raw),'png_sha256':sha(p.read_bytes()),'png_bytes':p.stat().st_size}
    (out/(NAME+'.json')).write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(meta,ensure_ascii=False))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path);parser.add_argument('official_tile',type=Path,nargs='?');a=parser.parse_args()
    build(a.output,a.official_tile)
