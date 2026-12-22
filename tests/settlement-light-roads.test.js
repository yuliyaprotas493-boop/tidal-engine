const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),zlib=require('node:zlib')
const root=__dirname+'/../experience/web/'
test('公开教学米制中心线复用实测宽度和显式缺失，未夹带标签',async()=>{
 global.Path2D=class{moveTo(){}lineTo(){}}
 const {decodeStreets}=await import('../experience/web/passage-streets.js')
 const file=fs.readFileSync(root+'koeru-streets.bin.gz');assert.ok(file.length<101000)
 const blob=zlib.gunzipSync(file), ab=blob.buffer.slice(blob.byteOffset,blob.byteOffset+blob.byteLength)
 const {data,bins}=decodeStreets(ab);assert.equal(data.length,2944);assert.ok(bins.size>70)
 let at=4,gap=0,points=0;while(at<blob.length){const num=blob.readUInt16LE(at+2);gap+=blob[at]===0?1:0;points+=num;at+=4+4*num}
 assert.equal(at,blob.length);assert.equal(gap,254);assert.equal(points,25626);assert.throws(()=>decodeStreets(ab.slice(0,ab.byteLength-1)))
})
test('私有飞行无公开道路请求、缓存或光影重建',async()=>{
 const {roadDetail}=await import('../experience/web/passage-streets.js');let calls=0
 const uniforms={siteRoad:{value:'dummy'},roadRect:{value:{z:0}}},canvas={dataset:{}}
 const line=roadDetail({},uniforms,canvas,false);const original=global.fetch
 global.fetch=()=>{calls++;throw Error('private network')}
 try{for(let i=0;i<3;i++)line.update({lat:58.966,lon:26.03});line.dispose()}finally{global.fetch=original}
 assert.equal(calls,0);assert.equal(uniforms.siteRoad.value,'dummy')
})
test('道路窗口与正太阳阴影按世界位置缓存：原地转身不重新生成',()=>{
 const roads=fs.readFileSync(root+'passage-streets.js','utf8'),sun=fs.readFileSync(root+'passage-settlement.js','utf8')
 assert.match(roads,/if\(marked===key\)return/);assert.match(sun,/Math\.round\(elev\*140\)/)
 assert.match(sun,/castDir\.value\.set\(-Math\.sin\(az\)\*shadowLen,-Math\.cos\(az\)\*shadowLen\)/)
 assert.ok(!sun.slice(sun.indexOf('function solarFootprint'),sun.indexOf('function publicSun')).includes('yaw'))
})

test('路面在附近相机跨网格边界时的毫米相位保持，与远景和私密数据无关',()=>{
 const shader=fs.readFileSync(root+'passage-world.js','utf8'),tile=512
 // Compare two camera-relative decompositions of an identical physical point
 // separated by a wrap, including reverse flight; use actual GLES f32 precision.
 const wrap=(p,t)=>((p%t)+t)%t,at=(c,p,hz)=>wrap(Math.fround(Math.fround(c%2048)+Math.fround(p-c))*hz,tile)
 for (const x of [2048,131072,1001472])for(const d of [-.3,-.02,.02,.3]){
  for(const hz of [.25,2,32]){const a=at(x-.025,x+d,hz),b=at(x+.025,x+d,hz),e=Math.abs(a-b)
   assert.ok(Math.min(e,tile-e)<.005,'visual phase must not jump across a recenter')}
 }
 assert.match(shader,/\.\s*roadPhase\.value\.set\(\(un\.origin\.value\.x\*1032114\.182\)%2048/)
 assert.match(shader,/smoothstep\(19\.,42\.,eyeAGL\)/)
 for(const hz of ['.25','2.','32.'])assert.ok(shader.includes('textureLod(grainMap,(m*'+hz+'+.5)/512.'))
 assert.ok(!shader.includes('fwidth(sampleRoad.r)'))
})

test('贴地绕拍始终使用真实移动后的镜头纹理原点',()=>{
 const b=fs.readFileSync(root+'passage-world.js','utf8')
 assert.ok(b.indexOf('if(un.roadRect.value.z>0.)un.roadPhase')>b.indexOf('un.origin.value.set(birdU+chase.eye.east'))
})
