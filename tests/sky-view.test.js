import test from 'node:test'
import assert from 'node:assert/strict'
import {skyView} from '../experience/web/passage-skylight.js'
const nx=48,ny=32
test('sun-relative twilight; stable camera changes do not rebuild the table',()=>{
 const t=new Uint8Array(nx*ny*4),update=skyView(t)
 assert.equal(update(.012,600),true)
 assert.ok(t[0]>t[4*(nx-1)],'low sun should brighten sunward air')
 assert.ok(t[0]>t[2],'the shallow sunward path is warmer than the zenith')
 assert.ok(t[4*nx*(ny-1)+2]>t[4*nx*(ny-1)],'day upper sky remains blue')
 assert.equal(update(.012,620),false)
 assert.equal(update(.012,700),true)
 const daytime=t[0]
 assert.equal(update(-.55,700),true)
 assert.ok(t[0]<daytime && t[2]>t[0],'night has no powered orange horizon')
 for(let i=3;i<t.length;i+=4)assert.equal(t[i],255)
 assert.equal(update(-.159,700),true)
 const twilight=t[0];update(-.55,700)
 assert.ok(twilight>t[0],'nautical twilight is not already midnight')
})

test('public light is derived from the same sky pixels; no table modification or night directional rim',()=>{
 const pix=new Uint8Array(nx*ny*4),plain=new Uint8Array(pix.length),probe={ready:false}
 const update=skyView(pix,probe),old=skyView(plain)
 const luminance=o=>.2126*o.r+.7152*o.g+.0722*o.b
 const actual=[]
 for(const sun of [.28,.022,-.099,-.54]){
  assert.equal(update(sun,200),true);old(sun,200);assert.deepEqual(pix,plain)
  assert.equal(probe.ready,true);actual.push(luminance(probe))
  assert.ok(probe.b>probe.r&&probe.r>=0)
  const previous={...probe};assert.equal(update(sun,201),false);assert.deepEqual(probe,previous)
 }
 assert.ok(actual.every((val,i)=>!i||val<actual[i-1]))
 assert.ok(Math.abs(probe.lean)<1e-12,'uniform night sky has no solar key direction')
 // Check 32 cheap quadrature samples against a separate, dense 48,000-sample
 // cosine-weighted integral of the actual quantised LUT.
 update(-.07,200)
 const sum=[0,0,0]
 for(let j=0;j<200;j++)for(let i=0;i<240;i++){
  const mu=(j+.5)/200,az=2*Math.PI*(i+.5)/240
  const u=Math.round(Math.sqrt((1-Math.cos(az))/2)*(nx-1)),v=Math.round(Math.sqrt(mu)*(ny-1))
  for(let c=0;c<3;c++)sum[c]+=2*mu/(200*240)*1.7*(pix[(v*nx+u)*4+c]/255)**2
 }
 for(const [i,k] of ['r','g','b'].entries())assert.ok(Math.abs(probe[k]-sum[i])/sum[i]<.065,'irradiance '+k)
})
