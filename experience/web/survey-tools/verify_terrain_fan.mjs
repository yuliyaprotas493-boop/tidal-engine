// node experience/web/survey-tools/verify_terrain_fan.mjs
// Compare the actual player triangle indices with the bilinear EH2000 DTM.
// Run offline; skips the blending perimeter, never reads recorded bird locations.
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {PlaneGeometry} from '../../flight-studio/lib/three.core.min.js'
import {sheets,decodeRows,localHeight,remeshSurveyFan} from '../survey-ground.mjs'
const W=96,H=132,ranges=[[.5,25],[25,100],[100,400],[400,1000],[1000,2000]],
      f=Math.tan(.33)*16/9
const samples=ranges.map(()=>[[],[]])
let rng=68195
function random(){rng=(Math.imul(1664525,rng)+1013904223)>>>0;return rng/4294967296}
function grid(refined,near){
 const g=new PlaneGeometry(1,1,W,H)
 if(refined)remeshSurveyFan(g,true)
 const uv=g.attributes.uv,p=g.attributes.position,raw=g.index.array,
       count=Math.min(raw.length,g.drawRange.count),rows=new Map(),bands=[],points=[]
 const margin=950-910*near
 for(let i=0;i<p.count;i++){
  const r=(20-19.65*near)+53000*uv.getY(i)**2
  points[i]=[(uv.getX(i)-.5)*Math.max(2.34*f*r+margin,.45*r)+p.getZ(i)*margin,r]
 }
 for(let k=0;k<count;k+=3){
  const ids=Array.from(raw.subarray(k,k+3)),a=Math.min(...ids.map(i=>points[i][1]))
  if(!rows.has(a))rows.set(a,[])
  rows.get(a).push(ids)
 }
 for(const [lo,faces] of Array.from(rows).sort((a,b)=>a[0]-b[0]))bands.push({lo,faces})
 g.dispose();return {points,bands}
}
function readHeight(mesh,vertexHeight,x,z){
 const {points,bands}=mesh
 let lo=0,hi=bands.length
 while(lo+1<hi){const m=(hi+lo)>>1;if(bands[m].lo<=z)lo=m;else hi=m}
 for(const [i,j,k] of bands[lo].faces){
  const [ax,az]=points[i],[bx,bz]=points[j],[cx,cz]=points[k]
  if(x<Math.min(ax,bx,cx)||x>Math.max(ax,bx,cx))continue
  const dx=x-ax,dz=z-az,px=bx-ax,pz=bz-az,qx=cx-ax,qz=cz-az,den=px*qz-pz*qx,
        b=(dx*qz-dz*qx)/den,c=(px*dz-pz*dx)/den,a=1-b-c
  if(a>=-1e-8&&b>=-1e-8&&c>=-1e-8)return a*vertexHeight[i]+b*vertexHeight[j]+c*vertexHeight[k]
 }
 return NaN
}
for(const near of [1,.96]){
 const meshes=[grid(false,near),grid(true,near)]
 for(const s of sheets){
  const bytes=gunzipSync(fs.readFileSync(new URL('../'+s.key+'-ground.bin.gz',import.meta.url)))
  const dtm=decodeRows(bytes.subarray(0,2*s.W*s.H),s)
  const origins=[[.21,.22],[.39,.81],[.50,.53],[.69,.68],[.78,.31]]
  if(s.key==='riisa')origins.push([(24.9718-s.w)/(s.e-s.w),(58.49247-s.s)/(s.n-s.s)])
  else for(const [lon,lat] of [[26.030216975,58.967408535],[26,59]])origins.push([(lon-s.w)/(s.e-s.w),(lat-s.s)/(s.n-s.s)])
  for(const [u,v] of origins)for(let bearing=0;bearing<12;bearing++){
   const θ=bearing*Math.PI/6,sn=Math.sin(θ),cs=Math.cos(θ),lat=s.s+v*(s.n-s.s),
         ew=111195*Math.cos(lat*Math.PI/180)*(s.e-s.w),ns=111195*(s.n-s.s)
   function floor(x,z){
    const a=u+(x*cs+z*sn)/ew,b=v+(z*cs-x*sn)/ns
    return Math.min(a,b,1-a,1-b)>.025?localHeight(dtm,s,a,b,0,1):NaN
   }
   const hv=meshes.map(m=>Float64Array.from(m.points,([x,z])=>floor(x,z)))
   ranges.forEach(([a,b],bin)=>{
    for(let i=0;i<192;i++){
     const z=Math.max(a,20-19.65*near)+(b-Math.max(a,20-19.65*near))*random(),
           x=(random()-.5)*.99*(2.34*f*z+950-910*near),truth=floor(x,z)
     if(!Number.isFinite(truth))continue
     const out=meshes.map((m,j)=>Math.abs(truth-readHeight(m,hv[j],x,z)))
     if(out.every(Number.isFinite))out.forEach((e,j)=>samples[bin][j].push(e))
    }
   })
  }
 }
}
function p95(a){a.sort((x,y)=>x-y);return Number(a[Math.floor(.95*a.length)].toFixed(4))}
const report=samples.map(([a,b],i)=>({metresAhead:ranges[i],positions:a.length,regionalFanP95m:p95(a),surveyFanP95m:p95(b)}))
console.log(JSON.stringify(report,null,2))
if(report.some(r=>r.positions<1000||r.surveyFanP95m>=r.regionalFanP95m))process.exitCode=1
