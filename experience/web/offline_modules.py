"""Lossless, local-only ESM transport for the public teaching HTML."""
from base64 import b64decode, b64encode
from html import escape
from pathlib import Path
import gzip, re


def _classic_gunzip():
    # Before the first module executes (including on older import-map browsers), use
    # the same pinned MIT fflate code as the bird loader. Do not implement DEFLATE.
    text=(Path(__file__).parent/'vendor/fflate-gunzip-0.8.4.mjs').read_text()
    src,count=re.subn(r'export\{([a-zA-Z_$][\w$]*) as gunzipSync\};\s*$',r'return \1;',text)
    if count!=1:raise ValueError('recheck pinned fflate export for offline boot')
    return src


def portable_importmap(modules):
    blocks=[]
    for key,url in modules.items():
        raw=b64decode(url.split(',',1)[1],validate=True)
        code=raw.decode('utf-8')
        if key in ('three','tidal-three.core.min.js'):
            attr=' data-gzip="'+str(len(raw))+'"'
            payload=b64encode(gzip.compress(raw,compresslevel=9,mtime=0)).decode()
        elif re.search(r'</?script|<!--|[\r\x00]',code,re.I):
            attr=' data-uri'
            payload=url
        else:
            attr=''
            payload=code
        blocks.append('<script type="x/tidal" data-m="'+escape(key,quote=True)+'"'+attr+'>'+payload+'</script>')
    return ''.join(blocks)+'''<script>document.addEventListener("DOMContentLoaded",async()=>{
try{
 const imports=Object.create(null);
 let fallback;
 async function unpack(el){
  const s=el.textContent;
  const gz=typeof Uint8Array.fromBase64==="function"?Uint8Array.fromBase64(s):Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const bytes=typeof DecompressionStream==="function"?
    new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()):
    (fallback??=(()=>{'''+_classic_gunzip()+'''})())(gz);
  if(bytes.byteLength!==Number(el.dataset.gzip))throw Error("离线图形库不完整");
  return bytes;
 }
 await Promise.all(Array.from(document.querySelectorAll('script[type="x/tidal"]'),async el=>{
  const content=el.hasAttribute("data-gzip")?await unpack(el):el.textContent;
  imports[el.dataset.m]=el.hasAttribute("data-uri")?content:typeof URL.createObjectURL==="function"?
    URL.createObjectURL(new Blob([content],{type:"text/javascript"})):
    "data:text/javascript;charset=utf-8,"+encodeURIComponent(typeof content==="string"?content:new TextDecoder().decode(content));
  el.remove();
 }));
 const map=document.createElement("script");map.type="importmap";map.textContent=JSON.stringify({imports});document.head.append(map);
 const entry=document.querySelector('script[type="x/tidal-main"]'),run=document.createElement("script");
 run.type="module";run.textContent=entry.textContent;entry.replaceWith(run);
}catch(error){
 const status=document.createElement("p");status.setAttribute("role","alert");status.style.cssText="color:white;padding:1rem";document.body.prepend(status);
 status.textContent="离线包启动失败："+error.message;
}
},{once:true});</script>'''
