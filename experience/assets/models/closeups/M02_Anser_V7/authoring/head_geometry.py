"""Adult Anser head: closed bill with sculpted tomia and nostrils, embedded cornea and lids.
Reference images are observation only; materials do not contain third-party imagery.
Coordinate frame: +Y nose, +Z up; length units metres.
"""
from math import sin,cos,pi,sqrt,exp,atan2
from mathutils import Vector
import bpy
from pathlib import Path
from orbit import add_eye

def sculpt(vert,face,mat,rgb,M,low,head_x,head_uv):
 def material(name,color,rough):
  M.append(mat(name,rgb(color),rough))
  return len(M)-1
 pink=material('Bill / keratin, tomia and nares','b37a60',.53)
 tex=bpy.data.images.load(str(Path(__file__).resolve().with_name('bill_horn_v6.png')));tex.pack()
 nt=M[pink].node_tree;node=nt.nodes.new('ShaderNodeTexImage');node.image=tex
 nt.links.new(node.outputs['Color'],nt.nodes.get('Principled BSDF').inputs['Base Color'])
 # Station: y, half-width, seam height, dorsal rise, ventral fall.
 rows=[(.338,.0245,.1265,.024,.0080),(.348,.0275,.1250,.023,.0100),(.357,.0284,.1239,.021,.0105),
       (.368,.0260,.1228,.017,.0100),(.380,.0223,.1210,.014,.0095),(.392,.0193,.1198,.0118,.0086),
       (.404,.0163,.1189,.0103,.0071),(.4105,.0144,.1189,.0092,.0059),(.416,.0114,.1193,.0074,.0046),
       (.420,.0074,.1198,.0054,.0036),(.422,.0038,.1201,.0032,.0023),(.4227,.0006,.1201,.0010,.0010)]
 def smooth(a,b,t):
  t=min(1,max(0,(t-a)/(b-a)));return t*t*(3-2*t)
 def params(y):
  i=next((i for i in range(len(rows)-1) if y<=rows[i+1][0]),len(rows)-2)
  p,a,b,n=rows[max(0,i-1)],rows[i],rows[i+1],rows[min(len(rows)-1,i+2)]
  h=b[0]-a[0];t=(y-a[0])/h
  out=[]
  for j in range(1,5):
   m0=h*(b[j]-p[j])/(b[0]-p[0]);m1=h*(n[j]-a[j])/(n[0]-a[0])
   out.append((2*t**3-3*t*t+1)*a[j]+(t**3-2*t*t+t)*m0+(-2*t**3+3*t*t)*b[j]+(t**3-t*t)*m1)
  return out
 def sample(y,a):
  w,seam,roof,floor=params(y)
  x=sin(a);z=cos(a);side=abs(x)
  # The hollow is cut into the side of the bill, not an oval laid on its surface.
  q=sqrt(((y-.3702)/.0064)**2+((z-.34-(y-.3702)*12)/.128)**2)
  notch=(1-smooth(.46,1.03,q)) if z>0 else 0
  lip=(1-smooth(.020,.11,abs(z)))*smooth(.343,.355,y)*(1-smooth(.411,.422,y))
  x*=w-.00105*lip-.00305*notch
  z=seam+(roof if z>=0 else floor)*z+.00075*side**5
  return (x,y,z),q,lip
 n=46 if low else 96;ny=28 if low else 48
 ys=sorted({rows[0][0]+(rows[-1][0]-rows[0][0])*i/ny for i in range(ny+1)}|{.3642+.00065*i for i in range(19)})
 rr=[]
 for y in ys:
  rr.append([vert(sample(y,2*pi*j/n)[0],'head',((y-.338)/.0847,j/n)) for j in range(n+1)])
 for i in range(len(ys)-1):
  for j in range(n):
   face((rr[i][j],rr[i][j+1],rr[i+1][j+1],rr[i+1][j]),pink)
 for i,y in [(0,ys[0]),(len(ys)-1,ys[-1])]:
  c=vert((0,y,params(y)[1]),'head',((y-.338)/.0847,0))
  for j in range(n):
   face((c,rr[i][j+1],rr[i][j]) if i else (c,rr[i][j],rr[i][j+1]),pink)
 add_eye(vert,face,mat,rgb,M,low,head_x,head_uv)
