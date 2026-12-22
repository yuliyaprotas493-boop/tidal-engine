// Only the public, self-contained HTML pack uses this. Online and private loads are unchanged.
export function packedBirdBytes(maps, byteLength, loadGunzip = () => import('tidal-fflate-gunzip')) {
 let pending;
 return () => pending ??= (async () => {
   // The packer owns this base64 field. Do not fetch a multi-MB data: URL merely to parse it again.
   const encoded=maps.packedBird.slice(maps.packedBird.indexOf(',')+1);
   let compressed;
   if (typeof Uint8Array.fromBase64==='function') compressed=Uint8Array.fromBase64(encoded);
   else {
     const binary=atob(encoded);compressed=new Uint8Array(binary.length);
     for(let i=0;i<binary.length;i++)compressed[i]=binary.charCodeAt(i);
   }
   let bytes;
   if (typeof DecompressionStream==='function' && typeof Blob.prototype.stream==='function') {
     bytes=new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
   } else {
     const {gunzipSync}=await loadGunzip();
     bytes=gunzipSync(compressed);
   }
   const dv = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   if (bytes.length!==byteLength || bytes.length<12 || dv.getUint32(0,true)!==0x46546c67 ||
       dv.getUint32(4,true)!==2 || dv.getUint32(8,true)!==bytes.length) throw Error('离线鸟模不完整');
   maps.bird=true; // The original offline flag also disables optional online accelerators.
   delete maps.packedBird;
   return bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer;
 })();
}
