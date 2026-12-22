import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {sheets,decodeRows,localHeight,mappedWater,wetRootMask,combinedFootprints,surveyGround} from '../experience/web/survey-ground.mjs'
const dir=new URL('../experience/web/',import.meta.url)
const manifest=JSON.parse(readFileSync(new URL('survey-tools/ground-sources.json',dir)))
for(const s of sheets)test(s.key+': the published rasters, row order, bank and root exclusions agree',()=>{
 const bin=readFileSync(new URL(s.key+'-ground.bin.gz',dir)),expected=manifest.find(m=>m.key===s.key)
 assert.equal(createHash('sha256').update(bin).digest('hex'),expected.packedSHA256)
 const raw=gunzipSync(bin),N=s.W*s.H,a=decodeRows(Uint8Array.from(raw.subarray(0,2*N)),s)
 assert.throws(()=>decodeRows(raw.subarray(0,2*N-1),s))
 const full=(lat,lon)=>localHeight(a,s,(lon-s.w)/(s.e-s.w),(lat-s.s)/(s.n-s.s),202,1)
 if(s.key==='koeru')assert.ok(Math.abs(full(59,26)-96.551)<.001)
 else assert.ok(Math.abs(full(58.4914,24.9872)-25.91)<.1)
 assert.equal(localHeight(a,s,.5,.5,202,0),202);assert.equal(localHeight(a,s,.5,1,202,1),202)
 const tail=raw.subarray(2*N),meta=new Uint8Array(3328)
 for(let i=0;i<208;i++){meta[1664+8*i]=tail[40+2*i];meta[1665+8*i]=tail[41+2*i]}
 const query=wetRootMask(tail,s.key,meta);assert.equal(typeof query,'function')
 const v=new DataView(tail.buffer,tail.byteOffset,tail.byteLength),n=v.getUint32(472,true),w=v.getUint32(464,true),i0=v.getUint32(456,true),j0=v.getUint32(460,true)
 let cnt=0;for(let j=0;j<v.getUint32(468,true);j++)for(let i=0;i<w;i++)if(query(i0+i,j0+j))cnt++
 assert.equal(cnt,n);assert.equal(n,s.key==='koeru'?88:655);assert.equal(query(-1,-1),0)
 meta[1664]^=1;assert.equal(wetRootMask(tail,s.key,meta),null)
 const idx=a.findIndex((v,i)=>i%2&&v===255);assert.ok(idx>0)
 const p=idx>>>1,x=(p%s.W+.5)/s.W,y=(Math.floor(p/s.W)+.5)/s.H
 if(Math.min(x,y,1-x,1-y)>.02)assert.equal(mappedWater(a,s,s.x+x/s.ix,s.y+y/s.iy),true)
})
test('joining banks with roofs never drops a house or masks an overhanging crown',()=>{
 let roof=null,water=null;const combine=combinedFootprints(()=>roof,()=>water,(u,v)=>v>.5)
 assert.equal(combine(),null);water={mask:()=>2};assert.equal(combine(),water)
 roof={mask:()=>4};assert.equal(combine().mask(0,0),6);assert.equal(combine(),combine())
 roof={near:u=>u<.3,contains:u=>u<.2};assert.equal(combine().contains(.15,.2),true);assert.equal(combine().contains(.5,.2),false);assert.equal(combine().contains(.5,.9),true)
})
test('closed input modes cannot fetch, even for coordinates inside a published window',()=>{
 const T={DataTexture:class{dispose(){}},RedFormat:1,Vector3:class{},Vector4:class{}}
 const u={},canvas={dataset:{}},s=surveyGround(T,u,canvas,false);s.update(26,59)
 assert.equal(s.sample(.5,.5,8),8);assert.equal(s.water(.5,.5),false);assert.equal(s.roots(null),null);assert.equal(canvas.dataset.groundSurvey,undefined);s.dispose()
})
