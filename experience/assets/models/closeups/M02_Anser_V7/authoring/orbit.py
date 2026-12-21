"""White-fronted goose orbital anatomy. +Y rostral, metres. No reference pixels."""
from math import cos, sin, pi, exp, sqrt
from mathutils import Vector
from pathlib import Path
import bpy
CY=.3190
CZ=.1516
AY=.00675
AZ=.00472

def ease(a,b,v):
 t=min(1,max(0,(v-a)/(b-a)))
 return t*t*(3-2*t)

def coords(y,z):
 u=(y-CY)/AY
 v=(z-CZ-.00058*u)/AZ
 return u,v

def orbit_offset(y,z):
 u,v=coords(y,z)
 r=sqrt(u*u+(v*.95)**2)
 # Eye nest cut into skull and feather bed. Narrow brow reads as shadow,
 # not a separate ring: converges at the rear canthus; fades into cheek.
 hollow=-.0039*(1-ease(.61,1.86,r))
 brow=.00043*exp(-((v-1.06)/.36)**2-(u/.94)**2)*ease(.75,1.32,r)
 return hollow+brow

def add_eye(vert,face,mat,rgb,M,low,head_x,head_uv):
 def material(name,color,rough,spec=.5):
  m=mat(name,rgb(color),rough);shader=m.node_tree.nodes.get('Principled BSDF')
  shader.inputs['Specular IOR Level'].default_value=spec
  M.append(m)
  return len(M)-1,m,shader
 lid,_m,_p=material('Eye / warm shadowed upper and lower lid','4b362d',.77,.33)
 margin,_m,_p=material('Eye / medial canthus','39251d',.72,.28)
 lens,m,p=material('Eye / transparent film over umber iris','3c2820',.425,.275)
 # Effective optical response while keeping the entire iris readable in
 # native glTF: one dielectric, no double glass, no emission or painted catchlights.
 p.inputs['IOR'].default_value=1.357
 tx=m.node_tree.nodes.new('ShaderNodeTexImage')
 tx.image=bpy.data.images.load(str(Path(__file__).resolve().with_name('iris_v7.png')));tx.image.pack()
 m.node_tree.links.new(tx.outputs['Color'],p.inputs['Base Color'])
 n=48 if low else 80
 for k in (-1,1):
  def ring(a,r,depth,follow):
   u,v=cos(a),sin(a)
   y=CY+AY*r*u
   # natural lidding: narrower upper nasal corner, flatter outer lower edge
   z=CZ+AZ*r*v*(.76+.24*abs(v))+.00058*r*u-.00017*r*(1-abs(v))*u
   x=head_x(y,z)+depth+follow*orbit_offset(y,z)
   return (k*x,y,z)
  rows=[]
  # Subsurface bulb with limbal shade, pinched knitted tips of the
  # aperture, then feather-tinted surround. Blend at the HEAD SURFACE, not a disc.
  for r,d,f in [(.001,-.00066,.08),(.24,-.00073,.08),(.51,-.00084,.09),(.72,-.00098,.11),
                (.89,-.00112,.18),(.985,-.00135,.24),(1.022,-.00045,.60),
                (1.069,.00015,.87),(1.127,.00015,1.),(1.203,.00002,1.),(1.35,-.00062,1.)]:
   ids=[]
   for j in range(n):
    a=2*pi*j/n; pt=ring(a,r,d,f)
    coord=(.5+.486*r*cos(a),.5+.486*r*sin(a)) if r<=.985 else head_uv(pt[0],pt[1],pt[2])
    ids.append(vert(pt,'head',coord))
   rows.append(ids)
  for i,q in enumerate((lens,lens,lens,lens,lens,margin,lid,0,0,0)):
   for j in range(n):
    b=(j+1)%n
    face((rows[i][j],rows[i+1][j],rows[i+1][b],rows[i][b]),q,flip=k<0)
  c=vert(ring(0,0,-.00066,.08),'head',(.5,.5))
  for j in range(n):face((c,rows[0][j],rows[0][(j+1)%n]),lens,flip=k<0)

def cheek_ruff(vert,face,body_point,body_norm,skin,normal_map,low):
 """Skin-conforming tapered individual contours, intentionally sparse around orbit."""
 rows=(-1.9,-1.69,-1.47,-1.24,-1.01,-.78,.77,.99,1.21,1.43,1.65,1.87)
 def patch(y,a):
  # smooth loft sample, not endpoint placement.
  p=body_point(y,a);return p,body_norm(y,a)
 for i,a in enumerate(rows):
  for j in range(6 if low else 8):
   # begin just behind white lore; feather direction points back/down.
   Y=.339-.00685*j+.0017*sin(j*2.88+i*1.77)+.0019*(i%2)
   a0=a+.027*sin(j*3.76+i*1.42)
   L=.0102*(1+.17*sin(i*1.98+j*1.07))
   W=.079*(1+.11*cos(i*2.23+j*4.18))
   centers=[body_point(Y-L*v,a0+(1 if a>0 else -1)*.086*v) for v in (0,.5,1)]
   if any((p.y-CY)**2/((AY*1.55)**2)+(p.z-CZ)**2/((AZ*1.78)**2)<1. for p in centers):continue
   if min(Y-L,.33)<.278:continue
   part=[]
   for v in (0,.23,.5,.76,.93,1):
    y=Y-L*v
    w=W*(.13+.87*sin(v*pi)**.62)
    segment=[]
    for u in (-1,-.49,0,.49,1):
     angle=a0+(1 if a>0 else -1)*.077*v*(1+.28*sin(j+i))+w*u
     p,n=patch(y,angle)
     # Quill root below the shell. Low lip is not a hard edge or a plate.
     h=-.00020+.00029*ease(.38,1,v)-abs(u)**2*.00014+.00004*sin(pi*v)*(1-u*u)
     pt=p+n*h
     z=vert(pt,skin(p.x,p.y,p.z),((y+.286)/.656,angle/(2*pi)+.5));normal_map[z]=n;segment.append(z)
    part.append(segment)
   for s in range(len(part)-1):
    for u in range(len(part[s])-1):
     face((part[s][u],part[s][u+1],part[s+1][u+1],part[s+1][u]),0,flip=True)
