"""塔特拉山地形。公开 Terrarium 瓦片，输出每灰阶 11 米。"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
from PIL import Image
from check_tatra import validate
from scipy.ndimage import map_coordinates
import numpy as np
import sys

def xy(lon,lat):
    return (lon+180)/360*1024,512*(1-np.arcsinh(np.tan(np.radians(lat)))/np.pi)

def tile(pair):
    x,y=pair
    path=cache/f'{x}-{y}.png'
    if not path.exists():
        with urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/{x}/{y}.png',timeout=25) as r:
            data=r.read()
        with path.open('xb') as f:
            f.write(data)
    a=np.asarray(Image.open(path).convert('RGB'),dtype='f')
    return a[:,:,0]*256+a[:,:,1]+a[:,:,2]/256-32768

if __name__=='__main__':
    cache=Path(sys.argv[1])
    cache.mkdir(exist_ok=True)
    n=1536
    t=(np.arange(n)+.5)/n
    x,y=xy(18.8+2.4*t,50.2-1.8*t)
    a,b=int(x.min()),int(y.min())
    cols=int(x.max())-a+1
    with ThreadPoolExecutor(5) as pool:
        blocks=list(pool.map(tile,[(i,j) for j in range(b,int(y.max())+1) for i in range(a,a+cols)]))
    dem=np.block([blocks[i:i+cols] for i in range(0,len(blocks),cols)])
    # NumPy image axes are latitude row, then longitude column.
    # Default 'xy' silently transposes a square output.
    grid=map_coordinates(dem,np.meshgrid((y-b)*256-.5,(x-a)*256-.5,indexing='ij'),order=1)
    print(grid.min(),grid.max())
    assert 2300<grid.max()<2805 and grid.min()>=0
    image=Image.fromarray(np.rint(grid/11).astype('uint8'))
    validate(image)
    with Path(sys.argv[2]).open('xb') as f:
        image.save(f,format='PNG',optimize=True)
