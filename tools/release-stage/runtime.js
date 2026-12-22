// Executed synchronously from the release root before any application module.
(()=>{
  const config=__TIDAL_CONTEXT__;
  const root=new URL('.',document.currentScript.src);
  const host=new URL('../../',root);
  function resolve(value,base) {
    const u=new URL(value,base);
    if (u.origin!==root.origin || !u.pathname.startsWith(root.pathname)) return u;
    const target=config.assets[u.pathname.slice(root.pathname.length)];
    if(!target) return u;
    const pinned=new URL(target,host); pinned.search=u.search; pinned.hash=u.hash; return pinned;
  }
  // Native Request/POST and local File/Blob are passed unchanged.
  function pinnedFetch(input,options) {
    if((typeof input==='string'||input instanceof URL) && (!options?.method||options.method.toUpperCase()==='GET'))
      return fetch(resolve(input,document.baseURI),options);
    return fetch(input,options);
  }
  function fail() {
    if(document.getElementById('release-recovery'))return;
    const note=document.createElement('aside'); note.id='release-recovery';note.setAttribute('role','alert');
    note.style.cssText='position:fixed;bottom:1em;left:1em;padding:1em;z-index:2147483647;background:#182837;color:white';
    note.textContent='这个版本的文件未完整载入，未自动替换正在使用的版本。 ';
    const a=document.createElement('a');a.style.color='white';
    const url=config.previous?new URL('r/'+config.previous+'/experience/web/',host):new URL('experience/web/',host);
    url.search=location.search;url.hash=location.hash;a.href=url.href;
    a.textContent=config.previous?'打开上个可用版本':'重新进入公开入口';note.append(a);
    if(document.body)document.body.append(note);else addEventListener('DOMContentLoaded',()=>document.body.append(note),{once:true});
  }
  Object.defineProperty(globalThis,'__tidalPinned',{value:Object.freeze({
    URL:function(value,base){return resolve(value,base)}, media:value=>resolve(value,document.baseURI).href,
    fetch:pinnedFetch, id:config.id, previous:config.previous,fail
  })});
})();

