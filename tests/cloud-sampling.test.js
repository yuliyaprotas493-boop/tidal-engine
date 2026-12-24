import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const root=new URL('../experience/web/passage-light.js',import.meta.url)
const three=new URL('../experience/flight-studio/lib/three.module.min.js',import.meta.url).href
const src=(await readFile(root,'utf8')).replace("from 'three'",'from '+JSON.stringify(three))
const {cloudSky}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x))
function smooth(a,b,x){const f=clamp((x-a)/(b-a),0,1);return f*f*(3-2*f)}
// Scalar counterpart of the cloudSky schedule. The shader-expression test
// below ties the constants/operations here to the actual GLSL, not to a
// separate configurable renderer or a second source of weather data.
function schedule(y0,bottom,thick,up,relief=false,valley=false){
 const first=Math.max(0,(bottom-y0)/Math.max(.001,up))
 const last=Math.min(30,(bottom+thick-y0)/Math.max(.001,up))
 if(last<=first||up<=.001)return null
 const start=Math.log(1+first*.5),end=Math.log(1+last*.5)
 const nearDeck=1-smooth(.10,.45,bottom-y0)
 const n=relief?5:valley?34:12+12*nearDeck,stride=(end-start)/n
 const rows=[]
 for(let j=0;j<34&&j<n;j++){
  const portion=Math.min(1,n-j),mid=start+(j+.5*portion)*stride
  const t=2*(Math.exp(mid)-1),step=(2+t)*stride*portion
  rows.push({portion,t,step})
 }
 return {first,last,start,end,n,stride,rows}
}

test('normal cloud sampling uses visible entry, no fixed screen jitter, and a continuous last shell',()=>{
 for(const expression of [
  /float first=max\(0\.,\(bottom-y0\)\/max\(\.001,d\.y\)\);/,
  /float last=min\(30\.,\(bottom\+thickness-y0\)\/max\(\.001,d\.y\)\);/,
  /float firstLog=log\(1\.\+first\*\.5\);/,
  /float nearDeck=1\.-smoothstep\(\.10,\.45,bottom-y0\);/,
  /float samples=lightRelief\?5\.:valleyOn>\.5\?34\.:12\.\+12\.\*nearDeck;/,
  /float stride=\(log\(1\.\+last\*\.5\)-firstLog\)\/samples;/,
  /float offset=\.5;/,
  /if\(float\(j\)>=samples\)break;/,
  /float portion=min\(1\.,samples-float\(j\)\);/,
  /float t=2\.\*\(exp\(firstLog\+\(float\(j\)\+offset\*portion\)\*stride\)-1\.\);/,
  /float stepKm=\(2\.\+t\)\*stride\*portion;/
 ])assert.match(cloudSky,expression)
 assert.doesNotMatch(cloudSky,/gl_FragCoord/)
})

test('realistic low, grazing, rainy and inside-deck rays span every log interval with bounded sample counts',()=>{
 // Kilometres: actual Riisa daytime/rain diagnostics and the high view
 // just below cloud base; include over-deck and below-horizon no-hit cases.
 for(const base of [.69,1.21,1.784,3.4])for(const eye of [.035,.056,.50,base-.451,base-.30,base-.101,base,base+.3,base+1.2])
 for(const up of [-.1,.0008,.035,.08,.12,.17,.28,.50,.80,1.0]){
  const r=schedule(eye,base,.86,up)
  if(!r)continue
  assert.ok(r.n>=12&&r.n<=24&&r.rows.length<=24)
  assert.ok(r.rows.every(o=>o.portion>0&&o.portion<=1&&o.t>=r.first-1e-10&&o.t<=r.last+1e-10&&o.step>0))
  for(let j=1;j<r.rows.length;j++)assert.ok(r.rows[j].t>r.rows[j-1].t)
  assert.ok(Math.abs(r.rows.reduce((a,o)=>a+o.portion,0)*r.stride-(r.end-r.start))<1e-10)
  const total=r.rows.reduce((a,o)=>a+o.step,0)
  assert.ok(Math.abs(total-(r.last-r.first))/Math.max(1e-6,r.last-r.first)<.004)
 }
 assert.equal(schedule(4.3,3.4,.86,.7),null)
 assert.equal(schedule(.035,1.784,.86,-.1),null)
})

test('near-deck budget and its final partial shell vary continuously across integer shell counts',()=>{
 const base=1.784,thick=.86,up=.22
 const lo=schedule(base-.450001,base,thick,up)
 const hi=schedule(base-.099999,base,thick,up)
 assert.equal(lo.n,12);assert.equal(hi.n,24)
 const integral=y=>{
  const r=schedule(y,base,thick,up)
  return r.rows.reduce((a,o)=>a+o.step*(.4+.2*Math.sin(2.3*o.t)),0)
 }
 // Bracket the 13..23 shell crossings. A fractional final shell must
 // enter with zero thickness rather than abruptly sampling a full slab.
 for(let n=13;n<24;n++){
  let a=base-.45,b=base-.10
  for(let i=0;i<55;i++){const m=(a+b)/2;if(schedule(m,base,thick,up).n<n)a=m;else b=m}
  const y=(a+b)/2,eps=1e-6
  assert.ok(Math.abs(integral(y+eps)-integral(y-eps))<.0001)
 }
})

test('existing five-sample pressure relief and 34-sample generated valley keep original midpoints and weights',()=>{
 for(const [n,relief,valley] of [[5,true,false],[5,true,true],[34,false,true]])for(const eye of [.03,.65,1.75,3.6])for(const up of [.12,.28,.50,.93]){
  const r=schedule(eye,1.8,.86,up,relief,valley);if(!r)continue
  const oldLog=Math.log(1+r.first*.5),stride=(Math.log(1+r.last*.5)-oldLog)/n
  assert.equal(r.rows.length,n)
  for(let j=0;j<n;j++){
   const t=2*(Math.exp(oldLog+(j+.5)*stride)-1)
   assert.equal(r.rows[j].portion,1)
   assert.equal(r.rows[j].t,t);assert.equal(r.rows[j].step,(2+t)*stride)
  }
 }
})
