import {fieldDistanceIndices} from './field-distance-indices.mjs'
import {fitUpperCoverts} from './upper-coverts.mjs'
import {createHash} from 'node:crypto'
import {tuckInFlight} from './tuck-in-flight.mjs'
import {roundSecondaryVanes} from './round-secondary-vanes.mjs'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,weld,simplify,prune,resample,quantize} from '@gltf-transform/functions'
import {MeshoptSimplifier} from 'meshoptimizer'
import {resolve} from 'node:path'
import fs from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
const [src,out]=process.argv.slice(2)
await MeshoptSimplifier.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
for(const name of ['barnacle-goose']){
 const d=await io.read(resolve(src,name+'.glb')),r=d.getRoot();d.setLogger(new Logger(Logger.Verbosity.WARN))
 for(const a of r.listAnimations())if(!['FlightGlide','FlightBeat'].includes(a.getName()))a.dispose()
 const hash=createHash('sha256').update(await fs.readFile(resolve(src,name+'.glb'))).digest('hex')
 tuckInFlight(d,hash);roundSecondaryVanes(r)
 const {q,restoreSleeve}=fitUpperCoverts(d),mes=r.listMeshes()[0]
 // Keep authored upper-tract geometry out of the global reduction applied to other parts.
 mes.removePrimitive(q)
 for(const ext of r.listExtensionsUsed())if(ext.extensionName==='KHR_materials_variants')ext.dispose()
 await d.transform(weld(),simplify({simplifier:MeshoptSimplifier,ratio:.06,error:.045}))
 restoreSleeve();mes.addPrimitive(q)
 await d.transform(resample(),dedup(),prune(),quantize({quantizePosition:14,quantizeNormal:10,quantizeTexcoord:12,quantizeWeight:10}))
 fieldDistanceIndices(d,MeshoptSimplifier)
 const glb=await io.writeBinary(d);await fs.writeFile(resolve(out,name+'.glb.gz'),gzipSync(glb,{level:9}));
 const bytes=glb.byteLength;console.log(name,bytes,'skin',r.listSkins().map(s=>s.listJoints().length),'actions',r.listAnimations().map(a=>a.getName()),'tris',[mes].flatMap(m=>m.listPrimitives()).reduce((a,p)=>a+p.getIndices().getCount()/3,0))
}
