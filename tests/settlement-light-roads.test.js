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
