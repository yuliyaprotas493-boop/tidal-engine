// 只保留当前纹理槽号和一批待上传块，所有数据就绪后才切换原点。
function decodeB64(text) {
 const clean = text.replace(/\s/g, '');
 if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(clean);
 const raw = atob(clean);
 const bytes = new Uint8Array(raw.length);
 for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
 return bytes;
}

export class WindowGrid {
 constructor(atlas,meta) {
  this.atlas=atlas;
  this.meta=meta;
  this.step=160*meta.step_m;
  this.slots=new Map();
  this.land=new Map();
  this.center=null;
  this.pending=null;
  this.uploads=0;
  this.moves=0;
  this.peak=0;
 }
 async read(key,signal) {
  const sig=AbortSignal.any([signal,AbortSignal.timeout(15000)]);
  let stream;
  const b64Res=await fetch('tiles/'+key+'.gz.b64',{signal:sig});
  if(b64Res.ok){
   const bytes=decodeB64(await b64Res.text());
   // Response(bytes) copies the whole ArrayBuffer; this stream owns the only reference.
   stream=new ReadableStream({start(c){c.enqueue(bytes);c.close()}});
  }else{
   const gzRes=await fetch('tiles/'+key+'.gz',{signal:sig});
   if(!gzRes.ok)throw Error('读取失败 '+key);
   stream=gzRes.body;
  }
  const raw=await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if(raw.byteLength!==460800)throw Error('瓦片长度异常 '+key);
  const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',raw));
  const hex=Array.from(sum,b=>b.toString(16).padStart(2,'0')).join('');
  if(hex!==this.meta.tiles[key])throw Error('瓦片校验失败 '+key);
  return new Uint8Array(raw);
 }
 prepare(cx,cz) {
  const batch={cx,cz,done:false,tiles:[]};
  // 保留交集，旧区域的慢请求不能阻塞新机位。
  const old=new Map(this.pending?.tiles.map(t=>[t.key,t]));
  this.pending=batch;
  for(let z=cz+2;z<cz+6;z++)for(let x=cx+2;x<cx+6;x++){
   const key=x+'-'+z,slot=x%4+4*(z%4);
   if(this.slots.get(slot)===key)continue;
   const tile=old.get(key)??{key,slot,x,z,controller:new AbortController()};
   old.delete(key);
   batch.tiles.push(tile);
  }
  for(const tile of old.values())tile.controller.abort();
  this.peak=Math.max(this.peak,batch.tiles.length*460800);
  for(const t of batch.tiles){
   t.job??=this.read(t.key,t.controller.signal).then(bytes=>{t.bytes=bytes});
  }
  Promise.all(batch.tiles.map(t=>t.job)).then(()=>{batch.done=true},error=>{
   batch.error=error;batch.done=true;
   if(this.pending===batch)for(const t of batch.tiles)t.controller.abort();
  });
 }
 update(x,z) {
  const sx=x/this.step,sz=z/this.step;
  const pick=v=>Math.min(2,Math.max(-2,Math.round(v)));
  const cx=pick(sx),cz=pick(sz);
  const c=this.center;
  const need=!c||Math.max(Math.abs(sx-c.x),Math.abs(sz-c.z))>.52;
  const dx=need?cx:pick(sx+.13*Math.sign(sx-c.x));
  const dz=need?cz:pick(sz+.13*Math.sign(sz-c.z));
  if(!need&&dx===c.x&&dz===c.z)return true;
  let p=this.pending;

  if(!p||p.cx!==dx||p.cz!==dz){
   if(p?.error)this.pending=null;
   this.prepare(dx,dz);
   return !need;
  }
  if(!need||!p.done)return !need;
  if(p.error){this.pending=null;throw p.error}
  for(const tile of p.tiles){
   this.atlas.install(tile.x,tile.z,tile.bytes);
   this.land.delete(this.slots.get(tile.slot));
   if(this.sampleLand)this.land.set(tile.key,this.sampleLand(tile.bytes));
   this.slots.set(tile.slot,tile.key);
  }
  this.uploads+=p.tiles.length;
  if(c)this.moves++;
  this.center={x:dx,z:dz};
  this.pending=null;
  return true;
 }
}
