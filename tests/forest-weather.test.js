const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(process.env.WOODLAND_UNDER_TEST||path.join(__dirname,'../experience/web/passage-woodland.js'),'utf8');
const site='data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'../experience/web/tree-sites.mjs')).toString('base64');
const load=import('data:text/javascript;base64,'+Buffer.from(source.replace('./tree-sites.mjs',site)).toString('base64'));
class A{setUsage(){}};
class G{setAttribute(){}setIndex(){}};
const three={InstancedBufferAttribute:A,Float32BufferAttribute:A,Int8BufferAttribute:A,InstancedBufferGeometry:G};
test('all three canopy LODs inherit the same weather source; disabled shader remains cloud-free',async()=>{
 const {drawWoodland}=await load;
 for(const on of [false,true]){
  const shaders=[];drawWoodland(three,(g,vertex,fragment)=>shaders.push({vertex,fragment}),2000,false,{weather:on,grain:new Uint8Array(512*512),meta:new Uint8Array(416*2*4),floor:()=>0,eye:()=>0,cover:()=>0});
  assert.equal(shaders.length,3);
  for(const [i,{vertex,fragment}] of shaders.entries()){
   assert.equal(vertex.includes('return weatherAir.w*smoothstep(.37,.90,weatherAir.x)'),on);
   assert.equal(vertex.includes('if(closedSky>0.)'),on);
   if(on){assert.ok(vertex.includes('colourScale*=1.-.10*closedSky')); if(i<2)assert.ok(vertex.includes('lightXY*=1.-.88*closedSky'));}
   if(i<2)assert.ok(!fragment.includes('weatherAir'),'impostors need no per-pixel weather work');
   else assert.equal(fragment.includes('if(weatherAir.w>.5)direct=mix(direct,.64+.22*hemi,woodCover());'),on);
  }
 }
});
