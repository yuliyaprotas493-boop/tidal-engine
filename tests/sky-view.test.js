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
