"""生成可循环采样的三通道材质参数。无航迹输入，数值不代表观测结果。"""
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter, maximum_filter, minimum_filter
from scipy.spatial import cKDTree
from PIL import Image
from pathlib import Path
import sys

n=1536
rng=np.random.default_rng(3104)
y,x=np.indices((n,n),dtype=np.float32)
def noise(freq):
    a=rng.standard_normal((freq,freq)).astype('f')
    return map_coordinates(a,[y*freq/n,x*freq/n],mode='grid-wrap',order=3)
def fractal(f,count,decay):
    return sum(noise(f*2**i)*decay**i for i in range(count))
def norm(a):
    return (a-a.mean())/a.std()
def warp(field,dx,dy):
    return map_coordinates(field,[y+dy,x+dx],mode='grid-wrap',order=1)

# 多尺度湿度场与风切变，保留云缘细丝。
cloud=fractal(5,9,.65)
cloud=warp(cloud,fractal(4,6,.53)*24,fractal(4,6,.53)*18)
cloud=norm(cloud+.24*abs(fractal(35,6,.66)))

# 随机冠幅与遮蔽。不同尺度的冠层相互交叠。
canopy=np.zeros_like(x)
for r in [2,4,7,11,16]:
    a=np.zeros_like(x)
    k=int(n*n/(r*r)*.48)
    a[rng.integers(n,size=k),rng.integers(n,size=k)]=rng.uniform(.5,1.4,k)
    b=gaussian_filter(a,r*.52,mode='wrap')*r*r
    canopy+=np.maximum(0,b-.12)**.55
canopy=warp(canopy,noise(430)*.8,noise(415)*.8)+noise(720)*.19
canopy=norm(canopy+.8*(canopy-np.roll(canopy,(2,-3),(0,1)))+.34*noise(13))
# 村落周边按不同方向分割狭长农田。保留不规则边界、树篱与暗沟。
sites=rng.uniform(0,n,(91,2))
u=x+fractal(4,6,.46)*6
v=y+fractal(4,6,.46)*6
ids=cKDTree(sites,boxsize=n).query(np.stack([u,v],axis=-1))[1]
theta=rng.uniform(-1.55,1.55,len(sites))[ids]
dx=(u-sites[ids,0]+n/2)%n-n/2
dy=(v-sites[ids,1]+n/2)%n-n/2
a=dx*np.cos(theta)+dy*np.sin(theta)
b=dy*np.cos(theta)-dx*np.sin(theta)
row=np.floor(a/rng.uniform(14,67,len(sites))[ids]).astype(int)
offset=rng.uniform(-34,34,(len(sites),256))[ids,row%256]
col=np.floor((b+offset)/rng.uniform(8,26,len(sites))[ids]).astype(int)
cells=(row*197+col*41+ids*1013)%65536
hedge=maximum_filter(cells,2,mode='wrap')!=minimum_filter(cells,2,mode='wrap')
parcels=rng.uniform(.27,.83,65536)[cells]+.04*noise(100)+.025*np.sin(2.7*b)
parcels-=hedge*(.19+.07*noise(150))
parcels+=.044*canopy+.05*noise(7)
atlas=np.stack([parcels,.49+canopy*.165,.5+cloud*.17],axis=-1)
with Path(sys.argv[1]).open('xb') as stream:
    Image.fromarray(np.clip(atlas*255,0,255).astype('uint8')).save(stream,format='PNG')

# 同一个独立生成器既支持单独重建林冠，也支持整套材质重建。
from build_woodland_volume import build as woodland_atlas
with Path(sys.argv[2]).open('xb') as stream:
    woodland_atlas().save(stream,format='PNG',optimize=True)
