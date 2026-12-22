"""从 ESA WorldCover 2021 v200 的分类金字塔生成地理分块。"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess, sys
from PIL import Image
import numpy as np

def build(pair):
    y,x=pair
    key=f'{y}-{x}'
    src=cache/(key+'.tif')
    if not src.exists():
        url=f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{y}E{x:03d}_Map.tif'
        subprocess.run(['curl','-fsSL','--retry','1',url,'-o',str(src)],check=True)
    raw=subprocess.check_output(['gdal_translate','-q','-of','PNG','-ovr','2',str(src),'/vsistdout/'])
    import io
    a=np.asarray(Image.open(io.BytesIO(raw)))
    assert a.shape==(4500,4500)
    assert set(np.unique(a))<={0,10,20,30,40,50,60,70,80,90,95,100}
    for j in range(3):
        for i in range(3):
            out=target/f'{y+2-j}-{x+i}.png'
            with out.open('xb') as f:
                Image.fromarray(a[j*1500:(j+1)*1500,i*1500:(i+1)*1500]).save(f,format='PNG',compress_level=7)
    print(key,flush=True)

if __name__=='__main__':
    cache,target=map(Path,sys.argv[1:3])
    for d in (cache,target): d.mkdir(exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(build,[(y,x) for y in (57,54,51) for x in (24,21,18,27,15,30)]))
