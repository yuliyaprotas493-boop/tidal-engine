from pathlib import Path
from PIL import Image,ImageDraw
import json,math
left,south,right,north=25.84,58.92,26.075,59.05;n=1536;ss=3;scale=n*ss
mpp=(right-left)*111320*math.cos(math.radians((south+north)*.5))/scale
def coords(line):return [((x-left)/(right-left)*scale,(north-y)/(north-south)*scale) for x,y,*_ in line]
def feats(layer):return json.loads((Path('estonia-structure')/(layer+'.json')).read_text())['features']
def band(layer,k):
 im=Image.new('L',(scale,scale));d=ImageDraw.Draw(im)
 for f in feats(layer):
  g=f['geometry'];pr=f['properties'];rr=g['coordinates']
  if g['type']=='Polygon':
   mid=tuple(sum(a[i] for a in rr[0])/len(rr[0]) for i in range(2))
   val=235 if k=='forest' else 90+int((round(mid[0]*53764)*16807+round(mid[1]*73001)*74363)%997/997*159)
   d.polygon(coords(rr[0]),fill=val)
   for hole in rr[1:]:d.polygon(coords(hole),fill=0)
  elif g['type']=='LineString':
   t=pr.get('tyyp');w=pr.get('laius') or (3 if t in (60,70,80) else 5)
   if k=='road': col=220 if t in (20,30) else 163 if t in (40,50,60) else 118
   else: col=255;w=min(8,max(2,w))
   d.line(coords(rr),fill=col,width=max(1,round(max(1.4,min(14,w))/mpp)),joint='curve')
 return im.resize((n,n),Image.Resampling.BOX)
bands=[band(x,k) for x,k in [('e_305_puittaimestik_a','forest'),('e_303_haritav_maa_a','field'),('e_501_tee_j','road'),('e_203_vooluveekogu_j','water')]]
# None of the RGB channels are alpha=0/premultiplied away.
bands[-1]=bands[-1].point(lambda x:128+round(x*127/255))
Image.merge('RGBA',bands).save('estonia-structure.webp',lossless=True,method=6)
