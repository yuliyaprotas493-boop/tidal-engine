# Blender 4.3+: blender -b -P make.py. All geometry in metres. Z up, nose +Y.
import bpy, math, os, json, struct, sys
from pathlib import Path
from mathutils import Vector
from math import sin, cos, pi
sys.path.insert(0,str(Path(__file__).resolve().parent))
from head_geometry import sculpt
from orbit import orbit_offset,cheek_ruff
from wing_research import STATIONS, pspline, surface, normal as shell_normal, uv_at, smooth as ss
P=Path(__file__).resolve().parent; D=P.parent; OUT=D/'hero'; E=D/'evidence'; OUT.mkdir(parents=True,exist_ok=True); E.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; sc.unit_settings.system='METRIC';sc.render.fps=24
def mat(name,color,rough=.81):
 m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True;p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=rough;return m
def rgb(h):
 return tuple(((int(h[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4))
M=[mat('Plumage / hand-painted contours',rgb('887a68')),mat('Slate remiges',rgb('514c48')),mat('Large coverts',rgb('887e6f')),mat('Secondary feather tips',rgb('b0a796')),mat('Inner coverts',rgb('70685c')),mat('Rachis',rgb('716959')),mat('Bill / warm salmon',rgb('bc7753'),.55),mat('Tomia and nostril',rgb('5c493c'),.57),mat('Bill nail',rgb('dfbe9f')),mat('Tarsus and palm',rgb('ca8144')),mat('Eye',rgb('171513'),.20),mat('Eye rim',rgb('5c4b3c')),mat('White tail coverts',rgb('d7d3be')),mat('Scapulars',rgb('796e5f'))]
im=bpy.data.images.load(str(P/'plumage_head_v7.png'));im.pack();nt=M[0].node_tree;n=nt.nodes.new('ShaderNodeTexImage');n.image=im;nt.links.new(n.outputs['Color'],nt.nodes.get('Principled BSDF').inputs['Base Color'])
M.append(mat('Plumage / feather vane atlas',rgb('817565')));vim=bpy.data.images.load(str(P/'vanes.png'));vim.pack();nt=M[-1].node_tree;n=nt.nodes.new('ShaderNodeTexImage');n.image=vim;nt.links.new(n.outputs['Color'],nt.nodes.get('Principled BSDF').inputs['Base Color'])
for m,name,strength in ((M[0],'plumage_head_normal_v7.png',.57),(M[-1],'vanes_micro_normal.png',.56)):
 image=bpy.data.images.load(str(P/name));image.colorspace_settings.name='Non-Color';image.pack()
 nt=m.node_tree;tx=nt.nodes.new('ShaderNodeTexImage');tx.image=image;normal=nt.nodes.new('ShaderNodeNormalMap');normal.inputs['Strength'].default_value=strength
 nt.links.new(tx.outputs['Color'],normal.inputs['Color']);nt.links.new(normal.outputs['Normal'],nt.nodes.get('Principled BSDF').inputs['Normal'])

wing_m=mat('Covert field / matte continuous upper & underwing',rgb('8b7c6c'),.87)
texture=bpy.data.images.load(str(P/'wing_field.png'));texture.pack();nt=wing_m.node_tree
tx=nt.nodes.new('ShaderNodeTexImage');tx.image=texture
nt.links.new(tx.outputs['Color'],nt.nodes.get('Principled BSDF').inputs['Base Color'])
M.append(wing_m)
def primary_specs(k):
 # Use the same anatomical leading-edge anchors for model and rig.
 anchors=[(.35,.091,.099),(.43,.091,.085),(.49,.082,.075),(.55,.051,.058)]
 values=[]
 for i in range(10):
  t=i/9;x=.36+.164*t
  for a,b in zip(anchors,anchors[1:]):
   if x<=b[0]:
    q=max(0,(x-a[0])/(b[0]-a[0]));f,z=[a[j]*(1-q)+b[j]*q for j in (1,2)];break
  dest=(k*(.39+.345*t),-.174+.091*t-.010*sin(t*pi),.074-.045*t+.008*sin(5.2*t))
  values.append(((k*x,f-.018,z+.006),dest,.043-.019*t))
 return values

A=bpy.data.armatures.new('Anser skeletal articulation');rig=bpy.data.objects.new('3104 | Anser albifrons',A);sc.collection.objects.link(rig);bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
def bone(n,a,b,p=None):
 k=A.edit_bones.new(n);k.head=a;k.tail=b
 if p:k.parent=A.edit_bones[p]
 k.align_roll(Vector((0,0,1)));return k
bone('root',(0,-.18,.017),(0,.02,.017));bone('spine',(0,-.17,.04),(0,.105,.06),'root');bone('neck',(0,.105,.06),(0,.188,.083),'spine');bone('neck_upper',(0,.188,.083),(0,.25,.11),'neck');bone('head',(0,.25,.11),(0,.385,.143),'neck_upper');bone('tail',(0,-.17,.04),(0,-.335,.048),'spine')
for k,S in [(1,'.L'),(-1,'.R')]:
 bone('upperwing'+S,(k*.063,.05,.085),(k*.27,.044,.095),'spine')
 bone('forewing'+S,(k*.27,.044,.095),(k*.47,.047,.084),'upperwing'+S)
 bone('hand'+S,(k*.47,.047,.084),(k*.706,-.07,.047),'forewing'+S)
 bone('alula'+S,(k*.449,.077,.09),(k*.522,.084,.083),'hand'+S)
 bone('thigh'+S,(k*.048,-.094,-.018),(k*.052,-.142,-.030),'spine')
 bone('tarsus'+S,(k*.052,-.142,-.030),(k*.058,-.196,-.045),'thigh'+S)
 bone('ankle'+S,(k*.058,-.196,-.045),(k*.058,-.216,-.046),'tarsus'+S)
 bone('digits'+S,(k*.058,-.216,-.046),(k*.058,-.254,-.052),'ankle'+S)
 for j,(a,b,w) in enumerate(primary_specs(k)):
  base='remex%02d_base'%j+S;tip='remex%02d_tip'%j+S
  mid=Vector(a).lerp(Vector(b),.55)
  bone(base,a,mid,'hand'+S)
  bone(tip,mid,b,base)
bpy.ops.object.mode_set(mode='OBJECT');rig.select_set(False)
verts=[];faces=[];mi=[];uv=[];ws=[];smooth=[];norms={}
def vert(p,w,vt=(0,0)):
 verts.append(tuple(p));ws.append({w:1} if isinstance(w,str) else w);uv.append(vt);return len(verts)-1
def face(v,m,sm=True,flip=False):faces.append(tuple(reversed(v)) if flip else tuple(v));mi.append(m);smooth.append(sm)
def mixweight(a,b,t):return {a:1-t,b:t}
def segweight(t,stops,names):
 for i,(at,span) in enumerate(stops):
  if t<at-span:return names[i]
  if t<=at+span:return mixweight(names[i],names[i+1],(t-at+span)/(2*span))
 return names[-1]
def wb(y):return segweight(y,[(.105,.033),(.188,.022),(.249,.022)],['spine','neck','neck_upper','head'])
def ww(x,k):return segweight(x,[(.079,.025),(.256,.064),(.462,.048)],['spine','upperwing'+k,'forewing'+k,'hand'+k])
def shoulder_weight(x,y,z,base):
 s='.L' if x>0 else '.R'; x=abs(x)
 f=.38*ss((x-.069)/.041)*(1-ss(abs(y-.016)/.105))*ss((z-.020)/.060)*(1-ss((z-.103)/.035))
 if f<1e-6:return base
 q={base:1} if isinstance(base,str) else dict(base)
 return {**{k:v*(1-f) for k,v in q.items()},'upperwing'+s:f}
def ringmesh(rows,mfn,flip=False):
 for i,(a,b) in enumerate(zip(rows,rows[1:])):
  for j in range(len(a)-1):face((a[j],a[j+1],b[j+1],b[j]),mfn(i,j),flip=flip)
def spline(rows,i,t):
 p0,p1,p2,p3=rows[max(0,i-1)],rows[i],rows[i+1],rows[min(len(rows)-1,i+2)]
 return [(1-t)*p1[0]+t*p2[0]]+[.5*(2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t) for a,b,c,d in list(zip(p0,p1,p2,p3))[1:]]
# longitudinal section: y, width, height, centre z. tapered neck, cheeks, crown and forehead
body=[(-.286,.002,.004,.055),(-.254,.045,.033,.05),(-.204,.082,.056,.044),(-.128,.107,.079,.04),(-.045,.119,.09,.04),(.025,.116,.095,.045),(.084,.094,.085,.05),(.128,.068,.066,.062),(.175,.047,.05,.078),(.219,.039,.043,.092),(.254,.035,.037,.108),(.274,.038,.039,.124),(.294,.043,.039,.136),(.311,.044,.040,.139),(.325,.041,.037,.139),(.339,.0345,.033,.139),(.351,.028,.027,.135),(.362,.017,.017,.128),(.369,.002,.003,.123)]

def head_params(y):
 i=next((i for i in range(len(body)-1) if y<=body[i+1][0]),len(body)-2)
 return spline(body,i,max(0.,min(1.,(y-body[i][0])/(body[i+1][0]-body[i][0]))))
def head_x(y,z):
 _,rx,rz,cz=head_params(y)
 return rx*max(0,1-((z-cz)/rz)**2)**.5
def head_uv(x,y,z):
 _,rx,rz,cz=head_params(y)
 from math import acos
 a=acos(max(-1,min(1,(z-cz)/rz)))
 return ((y+.286)/.656,.5+(1 if x>=0 else -1)*a/(2*pi))
def body_point(y,a):
 _,rx,rz,cz=head_params(y); x=sin(a)*rx;z=cz+cos(a)*rz
 if .301<y<.337 and abs(x)>.010:
  x+=(1 if x>0 else -1)*orbit_offset(y,z)
 return Vector((x,y,z))
def body_norm(y,a):
 dy=body_point(y+.00023,a)-body_point(y-.00023,a)
 da=body_point(y,a+.0019)-body_point(y,a-.0019)
 return da.cross(dy).normalized()
def trunk(low):
 # Keep the original torso/neck grid. Additional knots are needed only in
 # the orbit and close feather belt instead of subdividing the whole head.
 nr=26 if low else 56;sub=2 if low else 4
 src=[spline(body,min(q//sub,len(body)-2),q/sub-min(q//sub,len(body)-2))[0] for q in range((len(body)-1)*sub+1)]
 coarse=[j/nr for j in range(nr+1)]
 angles=[]
 for j in range(nr):
  a=abs(((j+.5)/nr-.5)*2*pi)
  dens=3 if .82<a<1.78 and not low else 1
  angles.extend((j+q/dens)/nr for q in range(dens))
 angles.append(1.)
 idx=[min(range(len(angles)),key=lambda i:abs(angles[i]-u)) for u in coarse]
 def knot(y,ts):
  row=[]
  for t in ts:
   a=(t-.5)*2*pi
   x,_,z=body_point(y,a)
   row.append(vert((x,y,z),shoulder_weight(x,y,z,wb(y)),((y+.286)/.656,t)))
  return row
 ylo=[y for y in src if y<.295]
 mid=sorted(set([y for y in src if .295<=y<=.343]+[.296+.00095*q for q in range(50)]))
 yhi=[y for y in src if y>.343]
 pre=[knot(y,coarse) for y in ylo]; hi=[knot(y,angles) for y in mid]; aft=[knot(y,coarse) for y in yhi]
 for r in (pre,hi,aft):ringmesh(r,lambda i,j:0)
 for j in range(nr):
  u=idx[j];v=idx[j+1];a=pre[-1][j];b=pre[-1][j+1];c=hi[0][v]
  face((a,b,c),0)
  for q in reversed(range(u,v)):face((a,hi[0][q+1],hi[0][q]),0)
  a=aft[0][j];b=aft[0][j+1];c=hi[-1][u];d=hi[-1][v]
  face((d,b,a),0)
  for q in range(u,v):face((a,hi[-1][q],hi[-1][q+1]),0)
 cheek_ruff(vert,face,body_point,body_norm,shoulder_weight_for_point,norms,low)
def shoulder_weight_for_point(x,y,z):return shoulder_weight(x,y,z,wb(y))
def ell(center,radii,m,w,low=False):
 n=10 if low else 18;k=6 if low else 10;R=[]
 for i in range(k+1):
  b=-pi/2+pi*i/k;r=max(.0001,cos(b));R.append([vert((center[0]+radii[0]*r*cos(t*2*pi/n),center[1]+radii[1]*r*sin(t*2*pi/n),center[2]+radii[2]*sin(b)),w) for t in range(n+1)])
 ringmesh(R,lambda i,j:m)
def bill(low):
 sculpt(vert,face,mat,rgb,M,low,head_x,head_uv)
def feather(start,end,r,matid,w,tip=1,shaft=True,side=1,along=None):
 # Cambered vane with a tapered tip and narrow pale distal fringe.
 a,b=Vector(start),Vector(end);v=b-a;u=Vector((-v.y,v.x,0)).normalized();rows=[]
 tile={1:0,2:1,3:2,4:3,5:4,12:5,13:6}.get(matid,7);r0,c0=divmod(tile,4)
 steps=[0,.07,.14,.24,.36,.48,.60,.71,.8,.88,.94,.977,1] if along else [0,.16,.36,.60,.79,.91,.965,1]
 span=[-1,-.74,-.42,-.13,0,.14,.42,.76,1] if along else [-1,-.42,0,.42,1]
 for t in steps:
  c=a+v*t;w0=max(.00012,r*(sin(pi*t)**.55)*(1.16-.34*t))
  c.z+=r*.18*sin(pi*t)
  S=[]
  for j in span:
   edge=1-.043*abs(j)**5*(.5+.5*sin(117*t+j*9)) if along else 1
   pos=c+u*w0*j*(1 if j*side<0 else .8)*edge;pos.z+=r*(.16*(1-abs(j))-.12*j*j)*sin(pi*t)
   S.append(vert(pos,along(t) if along else w(pos) if callable(w) else w,((c0+.007+.986*(j+1)/2)/4,(1-r0+.007+.986*t)/2)))
  rows.append(S)
 for i in range(len(rows)-1):
  for j in range(len(span)-1):face((rows[i][j],rows[i+1][j],rows[i+1][j+1],rows[i][j+1]),14,flip=side<0)
 if shaft:
  c0=a+v*.24;c1=a+v*.89
  for c,t in [(c0,.24),(c1,.89)]:c.z+=r*.345*sin(pi*t)+.00015
  f=[c0-u*r*.022,c1-u*r*.005,c1+u*r*.005,c0+u*r*.022];face([vert(z,along(.24 if i in (0,3) else .89) if along else w(z) if callable(w) else w) for i,z in enumerate(f)],5)
def wing_shell(k,S):
 # Contiguous ruled skin with duplicated UV seams at the leading/trailing edges.
 # Back and belly use different pigment while the geometric edge remains coincident.
 for side in (-1,1):
  rows=[]
  for i in range(47):
   x=.052+.597*i/46
   rr=[]
   for j in range(25):
    q=(1-cos(pi*j/24))/2
    pt=surface(k,x,q,side)
    idx=vert(pt,ww(x,S),uv_at(x,q,side,k))
    norms[idx]=shell_normal(k,x,q,side);rr.append(idx)
   rows.append(rr)
  ringmesh(rows,lambda i,j:15,flip=(k*side)<0)
def covert_field(k,S):
 # Chordwise-staggered rows on the skin. Quill roots are recessed; tips
 # rise only 0.5-0.82 mm, with the feather sides still conforming to the loft.
 for side,defs in [(-1,[(.128,.279,.565,20),(.370,.338,.555,18),(.579,.285,.492,17)]),
                   ( 1,[(.114,.245,.526,20),(.334,.285,.556,19),(.551,.268,.529,17)])]:
  for row,(q0,length,xmax,count) in enumerate(defs):
   x0=.115 if row==0 else .12
   for i in range(count):
    u=(i+.33*(row%2))/(count-.52+.34*(row%2))
    x=x0+(xmax-x0)*u+.00215*sin(2.14*i+4.66*row+k*1.2)
    q=q0+.025*sin(15*x+row*.8)+.017*cos(i*1.78+row*2+k*.46)
    L=length*(1-.18*u+.07*sin(i*2.06+row*4.1+k*.18))
    width=.014*(1-.31*u)*(.94+.14*sin(i*2.9+k*.4+row*1.1))
    rows=[]
    for v in (0,.18,.42,.67,.86,1):
     # Feathers sweep a hair outward with the local chord. Rounded ends rather
     # than pointed roof-shingle shapes, and no shell-independent random roll.
     across=width*(.18+.82*sin(pi*(.12+.86*v))**.73)
     pts=[]
     for s in (-1,-.55,0,.55,1):
      xx=x+.019*v*(1+.12*row)+across*s
      qq=q+L*v
      n=shell_normal(k,xx,qq,side)
      # The matte underside is almost flush, with no contrasting free roots.
      # Sink the outer side edges slightly: the rolled centre emerges last.
      ht= (-.00061+.00111*ss(v)-.00037*abs(s)**3+.00012*(1-s*s)*sin(pi*v)) if side<0 else (-.00071+.00153*ss(v)-.00032*abs(s)**3+.00019*(1-s*s)*sin(pi*v))
      pt=surface(k,xx,qq,side)+n*ht
      z=vert(pt,ww(xx,S),uv_at(xx,qq,side,k))
      norms[z]=n
      pts.append(z)
     rows.append(pts)
    # Face orientation follows the outward shell normal. The old underside
    # contour feathers pointed into the wing and were shaded like deep bowls.
    ringmesh(rows,lambda i,j:15,flip=(k*side)>0)
def wing(k,S,low):
 w=lambda v:ww(abs(v.x),S)
 def edge(x):return pspline(x)[:3]
 wing_shell(k,S)
 covert_field(k,S)
 # Low-profile alula, articulated with the existing bone at the wrist.
 for i in range(3 if not low else 2):
  feather((k*(.452+.007*i),.074-.007*i,.089-.001*i),
          (k*(.491+.008*i),.086-.007*i,.080-.003*i),
          .006-.0008*i,13,'alula'+S,shaft=False,side=k)
 # Primaries; tips overlap a little, then separate into fingers only on last third.
 for i,(a,b,r) in enumerate(primary_specs(k)):
  base='remex%02d_base'%i+S;tip='remex%02d_tip'%i+S
  root_skin=ww(abs(a[0]),S)
  if isinstance(root_skin,str):root_skin={root_skin:1.}
  def weight(t,base=base,tip=tip,root_skin=root_skin):
   ttip=ss((t-.37)/.37)
   bind=ss(t/.26)
   return {base:bind*(1-ttip),tip:ttip*bind,**{n:(1-bind)*v for n,v in root_skin.items()}}
  feather(a,b,r,1,w,tip=False,shaft=not low,side=k,along=weight if not low else None)
 for i in range(14 if not low else 9):
  t=i/(13 if not low else 8);x=.08+.292*t;f,b,z=edge(x)
  feather((k*x,f-.036,z+.008), (k*(x+.046+.023*t),b-.037,z-.006),.035 if not low else .042,4,w,shaft=not low,side=k)
def extras(low):
 for k,S in [(1,'.L'),(-1,'.R')]:
  wing(k,S,low)
  ell((k*.050,-.123,-.025),(.019,.035,.020),4,'thigh'+S,low)
  ell((k*.054,-.166,-.037),(.012,.036,.010),9,'tarsus'+S,low)
  ell((k*.058,-.205,-.046),(.012,.016,.007),9,'ankle'+S,low)
  ell((k*.058,-.222,-.047),(.014,.016,.005),9,{'ankle'+S:.48,'digits'+S:.52},low)
  # Webbing has base, knuckle and distal seams (not a stiff triangle).
  toe=[(.041,-.241,-.048),(.054,-.237,-.046),(.058,-.254,-.052),(.065,-.238,-.047),(.079,-.242,-.049)]
  mid=[vert((k*(.058+(x-.058)*.54),-.218+(y+.218)*.51,z+.002),
            {'ankle'+S:.24,'digits'+S:.76}) for x,y,z in toe]
  tips=[vert((k*x,y,z),'digits'+S) for x,y,z in toe]
  base=vert((k*.058,-.213,-.046),'ankle'+S)
  for j in range(4):
   face((base,mid[j],mid[j+1]),9,flip=k<0)
   face((mid[j],tips[j],tips[j+1],mid[j+1]),9,flip=k<0)
  if not low:
   for j in (0,2,4):
    x,y,z=toe[j];ell((k*x,y-.002,z+.0004),(.0018,.0041,.0012),8,'digits'+S,True)
 # 14 rectrices, creamy upper tail boundary and darker distal tips
 for i in range(14):
  t=(i-6.5)/6.5
  feather((t*.034,-.196,.07),(t*.079,-.338+.026*abs(t),.058-.013*abs(t)),.014,4,'tail',tip=True,shaft=not low)
 for i in range(9):
  t=(i-4)/4
  feather((t*.043,-.177,.084),(t*.066,-.282+.014*abs(t),.073),.020,12,'tail',shaft=False)
def bird(low):
 global verts,faces,mi,ws,uv,smooth,norms
 verts=[];faces=[];mi=[];ws=[];uv=[];smooth=[];trunk(low);bill(low);extras(low)
 me=bpy.data.meshes.new('Flight plumage');me.from_pydata(verts,[],faces);me.update()
 ob=bpy.data.objects.new('Adult white-fronted goose '+('LOD1' if low else 'LOD0'),me);sc.collection.objects.link(ob)
 for m in M:me.materials.append(m)
 coords=me.uv_layers.new(name='Painted Plumage')
 for p in me.polygons:
  p.material_index=mi[p.index];p.use_smooth=True
  for j in p.loop_indices:coords.data[j].uv=uv[me.loops[j].vertex_index]
 if norms:
  me.normals_split_custom_set_from_vertices([norms.get(i,Vector((0,0,0))) for i in range(len(me.vertices))])
 vg={bn.name:ob.vertex_groups.new(name=bn.name) for bn in A.bones}
 for i,weights in enumerate(ws):
  for bn,v in weights.items():
   if v>0:vg[bn].add([i],v,'REPLACE')
 ob.parent=rig;mod=ob.modifiers.new('Wing and spine articulation','ARMATURE');mod.object=rig;return ob
bird0=bird(False)
def animate(name,frames,profile):
 act=bpy.data.actions.new(name);act.use_fake_user=True;rig.animation_data_create().action=act
 for frame in range(1,frames+2,2):
  t=(frame-1)/frames*2*pi
  a=profile;d=pi/180
  for b in rig.pose.bones:
   n=b.name;sg=1 if n.endswith('.L') else -1
   angles=(0,0,0);loc=(0,0,0)
   if n=='root':
    angles=(d*(1.1*sin(t) if a=='beat' else .8*cos(t)),d*((7+4*sin(t)) if a=='bank' else 1.5*sin(t)),0)
    loc=(0,0,.005*cos(t)) if a=='beat' else (0,0,0)
   elif n.startswith('upperwing'):angles=(d*((6+30*sin(t)) if a=='beat' else (4+sg*5+2*sin(t) if a=='bank' else 6+2*sin(t))),d*2*sin(t),d*sg*(1.5*cos(t)))
   elif n.startswith('forewing'):angles=(d*((-4+15*sin(t-.56)) if a=='beat' else -2+2*sin(t-.4)),0,d*sg*(3+4*cos(t) if a=='beat' else 0))
   elif n.startswith('hand'):angles=(d*((1+12*sin(t-1.25)) if a=='beat' else -3+1.5*sin(t-.9)),0,d*sg*(3*sin(t-.4)))
   elif n=='neck':angles=(d*(-1.25+1.1*sin(t+.4)),d*(1.3*sin(t) if a=='bank' else 0),0)
   elif n=='neck_upper':angles=(d*(-.75+.95*sin(t+.2)),d*(.8*sin(t-.2) if a=='bank' else .35*sin(t)),0)
   elif n.startswith('remex'):
    idx=int(n[5:7]);w=(idx+1)/10
    phase=t-.39-.50*w;load=(sin(phase) if a=='beat' else .40*sin(phase))
    if '_tip' in n:angles=(d*(3+11*w)*sin(phase-.37)*(1 if a=='beat' else .34),d*sg*2.5*load,d*sg*3.5*w*load)
    else:angles=(d*(1+6*w)*load,d*sg*1.3*load,d*sg*(3+5*w)*load)
   elif n.startswith('alula'):angles=(d*(4+5*sin(t-1.0) if a=='beat' else 2+4*sin(t-.7) if a=='bank' else 1+sin(t)),0,d*sg*sin(t-.5))
   elif n.startswith('thigh'):angles=(d*(2+1.2*sin(t-.4)),d*sg*.6*sin(t),0)
   elif n.startswith('tarsus'):angles=(d*(-3+2.7*sin(t-.72)),0,0)
   elif n.startswith('ankle'):angles=(d*(2.5+3.5*sin(t-.91)),0,d*sg*sin(t))
   elif n.startswith('digits'):angles=(d*(4+5*sin(t-1.14) if a=='beat' else 2+4*sin(t-1.14)),0,0)
   elif n=='head':angles=(d*(1.2*sin(t-.4)),0,d*(3.0*sin(t) if a=='bank' else .6*sin(t)))
   elif n=='tail':angles=(d*(2*sin(t+.9)),0,d*sin(t))
   b.rotation_mode='XYZ';b.rotation_euler=angles;b.keyframe_insert(data_path='rotation_euler',frame=frame,group=n)
   if n=='root':b.location=loc;b.keyframe_insert(data_path='location',frame=frame,group=n)
 return act
actions=[animate('NightFlight_Wingbeat',16,'beat'),animate('FormationCompanion_Bank',72,'bank'),animate('FormationCompanion_Glide',96,'glide')]
for act in actions:
 track=rig.animation_data.nla_tracks.new();track.name=act.name;strip=track.strips.new(act.name,1,act);track.mute=True
rig.animation_data.action=actions[2];sc.frame_set(1);sc.frame_end=97
rig['science']='Species reconstruction. Feather patterns, posture and companions illustrative; no observed pose for individual 3104.'
def exp(name,obs,anim):
 bpy.ops.object.select_all(action='DESELECT')
 for ob in obs:ob.select_set(True)
 bpy.context.view_layer.objects.active=obs[0]
 bpy.ops.export_scene.gltf(filepath=str(OUT/name),export_format='GLB',use_selection=True,export_animations=anim,export_animation_mode='ACTIONS',export_anim_slide_to_zero=True,export_extras=True,export_cameras=False,export_lights=False,export_image_format='JPEG',export_jpeg_quality=86,export_force_sampling=True)
exp('Anser_albifrons_Cinematic.glb',[rig,bird0],True)
# V5 distribution builds only this model; no 3104 research data nor map edits.
rig.show_in_front=True;A.display_type='STICK'
sets={label:A.collections.new(label) for label in ('Body and feet','Wing structure','Primary quills + tips')}
for bone in A.bones:
 name=bone.name.lower()
 key='Primary quills + tips' if name.startswith('remex') else 'Wing structure' if any(x in name for x in ('wing','hand','alula')) else 'Body and feet'
 sets[key].assign(bone)
 bone.color.palette={'Body and feet':'THEME04','Wing structure':'THEME03','Primary quills + tips':'THEME02'}[key]
sets['Primary quills + tips'].is_visible=False
rig.asset_mark()
rig.asset_data.description='V7 study: orbital structure, bill and retained flight rig. Conforming coverts, independent primary shaft and tip actions. 3104 pose is illustrative.'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(P/'Anser-Cinematic.blend'),compress=True)

