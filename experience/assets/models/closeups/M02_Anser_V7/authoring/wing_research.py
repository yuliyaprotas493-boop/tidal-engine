"""Tidal Ghosts: original anatomical wing loft and the V5 matte covert field."""
from math import sin,cos,pi
from mathutils import Vector
STATIONS=[
 (.052,.070,-.137,.087,.021),(.084,.081,-.146,.094,.030),(.119,.086,-.150,.099,.027),
 (.18,.085,-.157,.105,.019),(.23,.082,-.154,.107,.018),(.27,.086,-.147,.106,.017),
 (.35,.091,-.128,.099,.015),(.43,.090,-.108,.085,.011),(.49,.080,-.088,.074,.008),
 (.55,.051,-.072,.058,.006),(.60,.016,-.062,.047,.0036),(.649,-.033,-.057,.039,.0012),
]
def smooth(t):
 t=max(0,min(1,t));return t*t*(3-2*t)
def pspline(x):
 for i,(a,b) in enumerate(zip(STATIONS,STATIONS[1:])):
  if x<=b[0] or i==len(STATIONS)-2:
   c=STATIONS[max(0,i-1)];d=STATIONS[min(len(STATIONS)-1,i+2)];t=min(1,max(0,(x-a[0])/(b[0]-a[0])))
   L=b[0]-a[0]
   return tuple((2*t**3-3*t*t+1)*a[j]+(t**3-2*t*t+t)*L*(b[j]-c[j])/(b[0]-c[0])+(-2*t**3+3*t*t)*b[j]+(t**3-t*t)*L*(d[j]-a[j])/(d[0]-a[0]) for j in range(1,5))
def surface(k, x, chord, side):
 f,b,h,th=pspline(x);y=f+(b-f)*chord
 # Chest into root: a quiet thick anterior shoulder, rapidly tapering aft/outward.
 camber=sin(pi*chord)**.86 if 0<chord<1 else 0
 asym=(1-.31*chord)*(.80 if side<0 else 1.01)
 z=h-.017*chord-.005*chord*chord +side*th*camber*asym
 if side<0:
  # A broad connected relief across the whole supporting surface and the
  # conforming coverts. It fades out before both the wing root and edge.
  q=chord
  fade=smooth((q-.45)/.23)*(1-smooth((q-.874)/.126))*smooth((x-.10)/.14)*(1-smooth((x-.48)/.165))
  rhythm=.70*sin(2*pi*(x*26+1.5*q+.20*sin(x*33)))+.26*sin(2*pi*(x*14-q*.75))
  z-=.00134*fade*rhythm
 return Vector((x*k,y,z))
def normal(k,x,q,s):
 a=surface(k,max(.052,x-.0003),q,s);b=surface(k,min(.649,x+.0003),q,s)
 c=surface(k,x,max(0,q-.0008),s);d=surface(k,x,min(1,q+.0008),s)
 n=(b-a).cross(d-c).normalized()
 return n*(-k*s)
def uv_at(x,q,side,k,variant=0):
 # separate top/bottom in one painted field; reuse right wing with a shifted crop
 u=.02+.96*(x-.052)/(.649-.052)
 v=.018+.464*q +(.5 if side>0 else 0)
 return (u,v)
