from pathlib import Path
import numpy as np,struct,gzip,json
import sys
ref=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True);raw=gzip.decompress((ref/'samples.bin.gz').read_bytes());sizes=struct.unpack_from('<II',raw,4);o=12;typ=[('xyz','<i2',(3,)),('r','u1'),('wood','u1'),('n','i1',(3,)),('sky','u1'),('sun','u1',(4,))]; infos=[]
for k,n in enumerate(sizes):
 a=np.frombuffer(raw,dtype=typ,offset=o,count=n);o+=n*16;xyz=a['xyz'].astype('f')/24000.-np.array([0,.5,0]);normal=a['n'].astype('f')/127;directions=np.array([[.866*np.cos(az),.5,.866*np.sin(az)]for az in np.arange(4)*np.pi/2]);mom=a['sun'].astype('f')/255.*np.clip(.53+.50*normal@directions.T,.14,1.);dx=.5+.5*(mom[:,0]-mom[:,2]);dz=.5+.5*(mom[:,1]-mom[:,3]);r=np.empty(n,dtype=[('xyz','<i2',(3,)),('r','u1'),('sky','u1'),('xy','<u2',(2,))]);r['xyz']=a['xyz'];r['r']=a['r'];r['sky']=a['sky'];r['xy']=np.rint(np.column_stack([dx,dz])*65535).astype('<u2');cols=[(np.diff(r['xyz'][:,i].astype('<i2'),prepend=np.int16(0)).astype('<i2').tobytes())for i in range(3)]+[r['r'].tobytes(),r['sky'].tobytes()]+[r['xy'][:,i].astype('<u2').tobytes() for i in range(2)];source=b'PSE1'+struct.pack('<I',n)+b''.join(cols);file=out/f'pine-{k}.seed.gz';file.write_bytes(gzip.compress(source,6,mtime=0));print(k,n,len(file.read_bytes()))
 for key in range(k*24,k*24+24):
  b=gzip.decompress((ref/f'crown-{key:02}.bin.gz').read_bytes());W,H=struct.unpack_from('<II',b,4);md=np.frombuffer(b,offset=20,count=114,dtype='<f4').reshape(6,19);az=key%8*np.pi/4;el=[0,31,62][key%24//8]*np.pi/180;f=np.array([np.cos(az)*np.cos(el),np.sin(el),np.sin(az)*np.cos(el)]);u=np.array([-np.sin(az),0,np.cos(az)]);v=np.cross(u,f);U=xyz@u;V=xyz@v;Z=xyz@f;cuts=np.quantile(Z,np.linspace(0,1,7));tiles=[]
  for j in range(6):
   hit=(Z>=cuts[j])&((Z<cuts[j+1])if j<5 else Z<=cuts[j+1]);u0=float(U[hit].min()-.012);v0=float(V[hit].min()-.012);sx=int(round(md[j,15]*W-.5));sy=int(round(md[j,16]*H-.5));tw=round(float(md[j,17])*W)+1;th=round(float(md[j,18])*H)+1;tiles.append([sx,sy,tw,th,u0,v0]);
  infos.append({'key':key,'w':W,'h':H,'frame':[*f,*u,*v],'cuts':cuts[1:-1].tolist(),'tiles':tiles,'meta':md.ravel().tolist()})
(out/'meta.json').write_text(json.dumps(infos,separators=(',',':')));(out/'meta.json.gz').write_bytes(gzip.compress((out/'meta.json').read_bytes(),6,mtime=0))
