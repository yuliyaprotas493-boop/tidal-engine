"""从公开区域瓦片构建等经纬网。只接受本地缓存目录和新的输出路径。"""
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates, median_filter

def tile(xy):
    x,y=xy
    path=cache/f'{x}-{y}.png'
    if not path.exists():
        with urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/8/{x}/{y}.png',timeout=30) as r:
            data=r.read()
        with path.open('xb') as f:
            f.write(data)
    rgb=np.array(Image.open(path).convert('RGB'),dtype=np.float32)
    assert rgb.shape==(256,256,3)
    return rgb[:,:,0]*256+rgb[:,:,1]+rgb[:,:,2]/256-32768

if __name__=='__main__':
    cache=Path(sys.argv[1])
    cache.mkdir(parents=True,exist_ok=True)
    target=Path(sys.argv[2])
    with ThreadPoolExecutor(5) as pool:
        tiles=list(pool.map(tile,[(x,y) for y in range(74,86) for x in range(138,152)]))
    grid=np.block([tiles[i:i+14] for i in range(0,168,14)])
    # 只剔除孤立高差尖峰，保留正常山脊与河谷。
    mid=median_filter(grid,size=3)
    grid=np.where(abs(grid-mid)>65,mid,grid)
    w,h=3072,2560
    lon=15+(np.arange(w)+.5)*18/w
    lat=60-(np.arange(h)+.5)*9/h
    x=((lon+180)/360*256-138)*256-.5
    y=(128*(1-np.arcsinh(np.tan(np.radians(lat)))/math.pi)-74)*256-.5
    assert min(x.min(),y.min())>=0 and x.max()<grid.shape[1]-1 and y.max()<grid.shape[0]-1
    a=map_coordinates(grid,np.meshgrid(y,x,indexing='ij'),order=1)
    print(len(tiles),a.shape,np.percentile(a,[0,50,99,100]),np.mean(a>510))
    with target.open('xb') as f:
        Image.fromarray(np.clip(np.rint(a/2),0,255).astype('uint8')).save(f,format='PNG')
