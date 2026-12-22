// Only the public, self-contained HTML pack uses this. Online and private loads are unchanged.
export function packedBirdURL(maps, byteLength, loadGunzip = () => import('tidal-fflate-gunzip')) {
 let pending;
 return () => pending ??= (async () => {
   // This is a local data: URI serialized by our packer; never fetch user coordinates or a remote model.
   const src = await fetch(maps.packedBird);
   if (!src.ok) throw Error('离线鸟模读取失败');
   let bytes;
   if (typeof DecompressionStream === 'function' && src.body?.pipeThrough) {
     bytes = new Uint8Array(await new Response(src.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
   } else {
     const {gunzipSync} = await loadGunzip();
     bytes = gunzipSync(new Uint8Array(await src.arrayBuffer()));
   }
   const dv = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   if (bytes.length!==byteLength || bytes.length<12 || dv.getUint32(0,true)!==0x46546c67 ||
       dv.getUint32(4,true)!==2 || dv.getUint32(8,true)!==bytes.length) throw Error('离线鸟模不完整');
   maps.bird = URL.createObjectURL(new Blob([bytes], {type:'model/gltf-binary'}));
   delete maps.packedBird;
   return maps.bird; // One immutable GLB and URL for the life of this offline document, including BFCache.
 })();
}
