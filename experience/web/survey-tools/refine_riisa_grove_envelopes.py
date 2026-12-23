"""Bound illustrative Riisa grove heights using the public 2023 forest flight.
Offline authoring only. Requires GDAL CLI, laspy[lazrs], numpy, Pillow and Node.
Run the documented original national CHM bake first. Read only the named open
LAZ and EPSG:3301 / EH2000 DTM. No network, GPU, bird records or private inputs.
"""
from pathlib import Path
import argparse,hashlib,json,collections,tempfile,subprocess,sys
import numpy as np
import laspy
arg=argparse.ArgumentParser(description=__doc__)
for name in ('las','dtm','input','web','output','receipt'):arg.add_argument('--'+name,type=Path,required=True)
args=arg.parse_args()
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
for path,expected in [(args.las,'adff9b61f60115cfbdf9df55f95224a0166b787107a210048830b6573084510f'),(args.dtm,'8c0b761cf9f0f4a5508496636e822f50861ed8f8bf1ad505008d28f25d59e842'),(args.input,'fc2b17a7227cb2a8ad5000f07402f27b29f938fe5fe120be7d85a3cd34376112')]:
 if sha(path)!=expected:raise SystemExit('Unknown input revision: '+str(path))

node=r"""// Reconstruct only public illustrative root candidates, not an inventory of real trees.
import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';import {pathToFileURL} from 'node:url';import path from 'node:path';
const W=path.resolve(process.argv[1]),mod=f=>import(pathToFileURL(path.join(W,f)));
const [{seedCell,calcStems},{standCell},{studyCell}]=await Promise.all([mod('tree-sites.mjs'),mod('stand-survey.mjs'),mod('study-cover.mjs')]);
const py=(s,f)=>execFileSync(process.argv[3],['-c',s,path.join(W,f)],{maxBuffer:3e6});
const meta=py("from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert('RGBA').crop((0,0,416,2)).tobytes())","woodland.webp"),cover=py("from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert('L').tobytes())",'riisa-worldcover-2021.png'),stand=readFileSync(process.argv[2]);
const grain=new Uint8Array(512*512);let sd=3104;for(let i=0;i<grain.length;i++){sd=(Math.imul(1664525,sd)+1013904223)>>>0;grain[i]=sd>>>24}
const cs=[],env={grain,meta,canopy:{code:(u,v)=>stand[standCell(u,v)]||0},floor:()=>0};
for(let j=23267;j<23267+76;j++)for(let i=17149;i<17149+70;i++){const [u,v]=seedCell(i,j),lon=u*18+15,lat=v*9+51;if(Math.abs(lon-24.971086)>.0046||Math.abs(lat-58.486446)>.0026)continue;
  for(const s of calcStems(u,v,env))cs.push([15+18*s.u,51+9*s.v,s.H,s.R,s.sp,s.id,cover[studyCell(lon,lat)],cover[studyCell(15+18*s.u,51+9*s.v)]]);
}console.log(JSON.stringify(cs));
"""
s=json.loads(subprocess.check_output(['node','--input-type=module','-e',node,str(args.web.resolve()),str(args.input.resolve()),sys.executable]))
a=laspy.read(args.las);x0,y0,w,step=556420,6483110,432,4;n=w//step
xyz=a.xyz; keep=(xyz[:,0]>=x0)&(xyz[:,0]<x0+w)&(xyz[:,1]>=y0)&(xyz[:,1]<y0+w)&~np.asarray(a.synthetic).astype(bool)&~np.asarray(a.withheld).astype(bool)
q=xyz[keep];c=np.asarray(a.classification)[keep]
with tempfile.TemporaryDirectory() as tmp:
 p=Path(tmp)/'ground.xyz';subprocess.run(['gdal_translate','-q','-of','XYZ','-projwin',str(x0),str(y0+w),str(x0+w),str(y0),str(args.dtm),str(p)],check=True);dem=np.loadtxt(p)[:,2].reshape(w,w)[::-1]
xi=(q[:,0]-x0).astype(int);yi=(q[:,1]-y0).astype(int);h=q[:,2]-dem[yi,xi];i=xi//step;j=yi//step
nG=np.zeros((n,n),'u2');nQ=nG.copy();z=np.full((n,n),-100.,float)
np.add.at(nG,(j[c==2],i[c==2]),1)
# Include UNCLASSIFIED returns; no-return and insufficient ground support never imply canopy gaps.
v=~np.isin(c,[7,18]);np.add.at(nQ,(j[v],i[v]),1);np.maximum.at(z,(j[v],i[v]),h[v]);known=(nG>=4)&(z>=-1)

loc=''.join(f'{x[0]} {x[1]}\n' for x in s);pt=np.array([tuple(map(float,l.split()[:2]))for l in subprocess.run(['gdaltransform','-s_srs','EPSG:4326','-t_srs','EPSG:3301'],input=loc,text=True,capture_output=True,check=True).stdout.splitlines()])
h=z;ng=nQ; groups=collections.defaultdict(list);codes=bytearray(args.input.read_bytes())
for k,t in enumerate(s):groups[t[5].split(':')[0]].append(k)
out=[];unchecked=0;nfull=0;variants=[]
for name,idx in groups.items():
 k=np.array(idx);xy=pt[k];floor=(xy.min(axis=0)-[556420,6483110])/4;ceil=(xy.max(axis=0)-[556420,6483110])/4
 # Cover every representative root *and* its footprint across a conservative buffer, not a pinpoint cell.
 # R is a scale, not a bound: the pine solid extends to 1.973 R.
 # A view-dependent 64-texel crown has half-width <= 32R/10. Its up axis
 # projects into the footprint by sin(t); height adds at most 16H/52
 # since |sin(t)cos(t)| <= 1/2. Horizontal squared envelope is at most
 # 2*(32R/10)^2 + (16H/52)^2, including the uncropped billboard corners.
 # It encloses the solid, too. Pad every root by the largest such radius and
 # another 2 metres; this accepts more unrelated neighbours, never less.
 radius=max(np.hypot(np.sqrt(2.)*(32./10.)*s[j][3],(16./52.)*s[j][2]) for j in k)+2;lo=np.floor(floor-radius/4).astype(int);hi=np.floor(ceil+radius/4).astype(int)
 if min(lo)<0 or max(hi)>107:continue
 sl=np.s_[lo[1]:hi[1]+1,lo[0]:hi[0]+1];known=ng[sl]
 if np.min(known)<4:unchecked+=1;continue
 nfull+=1;maxh=h[sl].max();H=np.array([s[j][2] for j in k]);i,j=map(int,name.split(','));pos=(j-23267)*70+(i-17149);orig=codes[pos]
 if orig<=1:continue
 threshold=maxh+2.0 # generous headroom for missed tips and seasons; never lowers an individual based merely upon its own sparsely sampled spot.
 if H.max()-threshold<3:continue
 scale=threshold/H.max();codes[pos]=max(2,1+int(np.ceil((orig-1)*scale)));r={'id':name,'max_mesh':round(float(H.max()),3),'highest_observed':round(float(maxh),3),'existing_code':orig,'candidate':codes[pos],'strong_support_area_m2':int(16*known.size),'min_laser_returns_per_cell':int(np.min(known)),'count':len(k),'ground_class_count':sum(s[t][7]==10 for t in k)}
 out.append(r)

args.output.write_bytes(codes);args.receipt.write_text(json.dumps(out,indent=2)+"\n");print("Measured / adjusted groves:",nfull,len(out),"SHA-256",sha(args.output))
