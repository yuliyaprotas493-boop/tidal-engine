"""Reproduce 165 frames of manual mountain flight against the original public DEM.
Usage: python experience/web/check_manual_clearance.py http://localhost:8000/experience/web/
Serve this exact checkout over HTTP. Requires Pillow and Playwright Chromium.
Only public teaching terrain is loaded; no 3104 telemetry or bird heights.
"""
import sys,shutil,os
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
if __name__=='__main__':
 image={}
 for al in [False,True]:
  d=Image.open(Path(__file__).resolve().parent/('tatra.png' if al else 'relief.png')).convert('L');image[al]=d
 def true(lat,lon,al):
  a=image[al];W,H=a.size
  x=((lon-18.8)/2.4 if al else (lon-15)/18)*W-.5
  y=((50.2-lat)/1.8 if al else (60-lat)/9)*H-.5
  i,j=int(x),int(y);fx,fy=x-i,y-j
  s=sum(a.getpixel((i+m,j+n))*(fx if m else 1-fx)*(fy if n else 1-fy) for m in (0,1) for n in (0,1))
  return s*(11 if al else 2)
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
  tab=b.new_page(viewport={'width':380,'height':240});tab.set_default_timeout(90000);errs=[]
  tab.on('pageerror',lambda e:errs.append(str(e)));tab.on('console',lambda e:errs.append(e.text[:400]) if e.type=='error' else None)
  tab.goto(sys.argv[1].rstrip('/')+'/');tab.wait_for_selector('#flockHud[data-offset]');tab.click('#flockPause')
  ans=tab.evaluate("""async()=>{
   const {makeWorld}=await import('./passage-world.js'),{solar}=await import('./passage.mjs'),c=document.createElement('canvas'),a=document.createElement('canvas'),[lo,hi]=await Promise.all([makeWorld(c,false),makeWorld(a,true)]);
   const ms=Date.UTC(2014,8,30,10),results=[];
   const take=(lat,lon,al,speed,yaw,raw,dt,scenario)=>{
     const w=al?hi:lo,can=al?a:c,info={ms,lat,lon,manual:true,altitude:raw,speed,cameraHeight:580,yaw,side:0,range:1,bank:0,escort:false,sun:solar(ms,lat,lon)};
     w.render(info,dt,0,-.17,1/60);
     results.push({lat,lon,al,speed,scenario,alt:info.altitude,clear:info.clearance,eye:Number(can.dataset.eye),eyeOffset:info.renderEye.eye.up,avoid:info.avoid,brake:info.terrainSpeed});

     return info;
   };
   take(56.3,19.3,false,0,0,0,0,'sea-static');take(59,26,false,0,1.12,0,0,'farm-static');
   take(49.197,20.07,true,0,0,0,0,'lake-static');take(49.207,20.039,true,0,0,0,0,'lake2-static');
   let h=1410,sp=45,la=49.196,ln=20.072;const yaw=1.25,dt=.2;
   for(let i=0;i<165;i++){
    if(i>126)sp=Math.min(45,sp+8*dt)
    const angle=i>126?yaw+Math.PI:yaw
    la+=Math.cos(angle)*sp*dt/111195;ln+=Math.sin(angle)*sp*dt/(111195*Math.cos(la*Math.PI/180));
    const q=take(la,ln,true,sp,angle,h-1.8,dt,i>126?'turn-away':'approach-uphill');
    h=q.altitude;sp=Math.min(sp,Number.isFinite(q.terrainSpeed)?q.terrainSpeed:sp);
   }
   lo.dispose();hi.dispose();return results
  }""")
  vals=[]
  for z in ans:
   ground=true(z['lat'],z['lon'],z['al']);err=z['alt']-z['clear']-ground
   assert abs(err)<.1,(z,round(ground,2),round(err,2))
   assert z['clear']>=5.999 and abs(z['eye']-z['alt']-z['eyeOffset'])<=.501,z
   vals.append(z['clear'])
  assert ans[0]['alt']<=8 and ans[0]['clear']<=8,ans[0]
  assert abs(ans[3]['alt']-1665)<22,ans[3]
  assert min(z['speed'] for z in ans[4:])<44 and ans[-1]['speed']>=44,('required brake / release',ans[-1]);assert min(z['clear'] for z in ans)>=5.999
  assert any(z['avoid'] for z in ans[4:]), 'no avoidance during deliberate descent'
  assert not errs,errs
  print('static',[(q['scenario'],round(q['alt'],1),round(q['clear'],1)) for q in ans[:4]],'n=',len(ans)-4,'speed range',round(min(z['speed'] for z in ans[4:]),1),round(ans[-1]['speed'],1),'ground',round(true(ans[4]['lat'],ans[4]['lon'],True)),round(true(ans[-1]['lat'],ans[-1]['lon'],True)),'min clearance',round(min(vals),2),'max step up',round(max(q['alt']-a['alt'] for a,q in zip(ans[4:],ans[5:])),1),'errors',errs,flush=True)
  b.close()
