import test from 'node:test'
import assert from 'node:assert/strict'
import {riverWaveState} from '../experience/web/passage-weather.mjs'
const axis=[.9238795325,.3826834324],cross=[-axis[1],axis[0]]
const out={set(...v){return v}}
const read=(dir,t)=>riverWaveState(dir[0],dir[1],t,out)
const slope=(s,p,k,i=0)=>Math.cos(k*p)*s[i]+Math.sin(k*p)*s[i+1]
const at=(d,along)=> d.map(v=>v*along)
test('a crest travels in world metres along or against each current wind axis',()=>{
 for(const [i,d,k] of [[0,axis,4.35],[2,cross,6.90]]) for(const sign of [-1,1]){
  const dt=.245,v=Math.sqrt(9.81/k),dir=at(d,7*sign),first=read(dir,5),next=read(dir,5+dt)
  assert.ok(Math.abs(slope(first,.21,k,i)-slope(next,.21+sign*v*dt,k,i))<1e-9)
  assert.ok(Math.abs(slope(first,.21,k,i)-slope(next,.21-sign*v*dt,k,i))>.001)
 }
})
test('wind lull and invalid inputs have no directional wave; frozen simulation gives same slopes',()=>{
 for(const [e,n,t] of [[0,0,15],[.01,0,1],[NaN,2,2],[1,1,NaN]])assert.deepEqual(read([e,n],t),[0,0,0,0])
 assert.deepEqual(read([3,-1],70.1),read([3,-1],70.1))
 const plus=read([.050001,.0],6),minus=read([-.050001,.0],6)
 assert.ok(plus.every(v=>Math.abs(v)<1e-12)&&minus.every(v=>Math.abs(v)<1e-12))
})
