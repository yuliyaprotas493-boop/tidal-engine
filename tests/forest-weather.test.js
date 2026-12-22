const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(process.env.WOODLAND_UNDER_TEST||path.join(__dirname,'../experience/web/passage-woodland.js'),'utf8');
const load=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
class A{setUsage(){}};
class G{setAttribute(){}setIndex(){}};
const three={InstancedBufferAttribute:A,Float32BufferAttribute:A,InstancedBufferGeometry:G};
test('two canopy LODs inherit the same weather source; disabled shader remains cloud-free',async()=>{
 const {drawWoodland}=await load;
 for(const on of [false,true]){
  const shaders=[];drawWoodland(three,(g,vertex,fragment)=>shaders.push({vertex,fragment}),2000,false,on);
  assert.equal(shaders.length,2);
  for(const {vertex,fragment} of shaders){
   assert.equal(vertex.includes('return weatherAir.w*smoothstep(.37,.90,weatherAir.x)'),on);
   assert.equal(vertex.includes('if(closedSky>0.)'),on);
   if(on){assert.ok(vertex.includes('colourScale*=1.-.10*closedSky')); assert.ok(vertex.includes('lightXY*=1.-.88*closedSky'));}
   assert.ok(!fragment.includes('weatherAir'),'no per-pixel weather work');
  }
 }
});
