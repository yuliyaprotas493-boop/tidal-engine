import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

test('the field goose fits the real loader limit with one retained skin, two flight clips and one upper-tract surface',()=>{
 const b=gunzipSync(readFileSync(new URL('../experience/web/wildlife/barnacle-goose.glb.gz',import.meta.url)));
 assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(8),b.length);assert.ok(b.length<=512*1024);
 const g=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString('utf8'));
 assert.equal(g.skins.length,1);assert.equal(g.skins[0].joints.length,22);
 assert.deepEqual(g.animations.map(a=>a.name).sort(),['FlightBeat','FlightGlide']);assert.equal(g.nodes.filter(n=>n.mesh!==undefined).length,1,'auxiliary indices must not add birds or draw calls');
 const prims=g.meshes[0].primitives,byMat=name=>prims.filter(p=>g.materials[p.material].name===name);
 assert.equal(prims.length,7,'do not add separate materials/draws for individual coverts');
 assert.equal(byMat('Plumage_original_atlas').length,1);assert.equal(byMat('Scapulars and coverts').length,1);
 for(const tier of ['far','mid']){
  const bank=g.meshes.find(m=>m.extras?.fieldRange===tier),parts=new Set();
  for(const alt of bank.primitives){const id=alt.extras.sourcePrimitive;parts.add(id);
   assert.deepEqual(alt.attributes,prims[id].attributes,'distance levels may change indices only');
   assert.equal(alt.material,prims[id].material);assert.ok(g.accessors[alt.indices].count<g.accessors[prims[id].indices].count);
  }
  assert.deepEqual([...parts].sort(),[0,6]);assert.ok(!g.nodes.some(n=>n.mesh===g.meshes.indexOf(bank)));
 }
 const [tract]=byMat('Scapulars and coverts'),a=tract.attributes,N=g.accessors[a.POSITION].count;
 for(const semantic of ['NORMAL','COLOR_0','JOINTS_0','WEIGHTS_0'])assert.equal(g.accessors[a[semantic]].count,N);
 assert.ok(N>=1200,'upper tract must retain modeled curvature, not a few flat panels');
 const tris=prims.reduce((n,p)=>n+g.accessors[p.indices].count/3,0);
 assert.ok(tris<5000,'keep the compact field derivative, not the full studio model');
});
