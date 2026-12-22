import {pathToFileURL} from 'node:url';
import {dirname,resolve} from 'node:path';
import {fieldForm} from './field-form.mjs';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {NodeIO,Logger} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,weld,simplify,prune,resample,quantize} from '@gltf-transform/functions';
import {MeshoptSimplifier} from 'meshoptimizer';
const [src,dest,ratio='.18']=process.argv.slice(2);
const buf=await readFile(src),io=new NodeIO().registerExtensions(ALL_EXTENSIONS);await MeshoptSimplifier.ready;
const doc=await io.readBinary(buf),root=doc.getRoot();doc.setLogger(new Logger(Logger.Verbosity.WARN));
for(const a of root.listAnimations())if(!['FlightBeat','FlightGlide','Hover'].includes(a.getName()))a.dispose();
fieldForm(doc,createHash('sha256').update(buf).digest('hex'),await import(pathToFileURL(resolve(dirname(src),'../lib/three.core.min.js')).href));
await doc.transform(weld(),simplify({simplifier:MeshoptSimplifier,ratio:+ratio,error:.006}),resample(),dedup(),prune(),quantize({quantizePosition:14,quantizeNormal:10,quantizeTexcoord:12,quantizeWeight:10}));
const glb=await io.writeBinary(doc),gz=gzipSync(glb,{level:9});await writeFile(dest,gz);
console.log(JSON.stringify({sourceHash:createHash('sha256').update(buf).digest('hex'),glb:glb.length,gzip:gz.length,joints:root.listSkins().map(s=>s.listJoints().length),clips:root.listAnimations().map(a=>a.getName()),tris:root.listMeshes().flatMap(m=>m.listPrimitives()).reduce((n,p)=>n+p.getIndices().getCount()/3,0)}))
