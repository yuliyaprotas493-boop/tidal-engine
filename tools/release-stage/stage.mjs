import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {rewrite,prependRuntime} from './rewrite.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)), opts=Object.fromEntries(process.argv.slice(2).map(v=>{const i=v.indexOf('=');return [v.slice(2,i),v.slice(i+1)]}));
if(!opts.out || !opts.old || !opts.new || !opts.repo)throw Error('Usage: node stage.mjs --repo=PUBLIC_CHECKOUT --old=COMMIT --new=COMMIT --out=NEW_LOCAL_DIRECTORY');
if(![opts.old,opts.new].every(s=>/^[0-9a-f]{40}$/.test(s))||opts.old===opts.new)throw Error('Use two distinct full commit SHAs');
const site=path.resolve(opts.out), prefix=opts.prefix||'/tidal-engine/';
if(!/^\/(?:[a-z0-9_-]+\/)*$/i.test(prefix))throw Error('Unsafe site prefix');
if(fs.existsSync(site))throw Error('Refusing to overwrite a staging directory, running site, or previous release');
fs.mkdirSync(site,{recursive:true});
const list=JSON.parse(fs.readFileSync(path.join(here,'public-paths.json'),'utf8'));
const allow=new Set(list), common=new Map(), reports={};
for(const p of list) if(!p.startsWith('experience/')||p!==path.posix.normalize(p)||p.includes('\\')||p.includes('..')||p.includes('\0'))throw Error('Invalid allowlisted path');
const hash=b=>createHash('sha256').update(b).digest('hex');
const put=(p,b)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b)};
const readGit=(...args)=>execFileSync('git',['-C',path.resolve(opts.repo),...args],{maxBuffer:32<<20});
const q=JSON.stringify;
const runtime=fs.readFileSync(path.join(here,'runtime.js'),'utf8');
function html(src,n,id,prev,assets){
 const dir=path.posix.dirname(n), script=path.posix.relative(dir,'release-runtime.js'), fallback=prefix+(prev?'r/'+prev+'/':'')+(n==='experience/web/index.html'?'experience/web/':n);
 // Static same-site HTML references are resolved relative to that HTML, not the script.
 src=src.replace(/(<(?:img|link|audio|source|video)\b[^>]*?\b(?:src|href|poster)\s*=\s*)(["'])([^"']+)\2/gi,(m,lead,quote,val)=>{
  if(/^(?:[a-z]+:|\/|#)/i.test(val))return m;const target=assets[path.posix.normalize(path.posix.join(dir,val))];return target?lead+quote+prefix+target+quote:m
 });
 src=src.replace(/(<script\b([^>]*)>)([\s\S]*?)(<\/script>)/gi,(m,start,attr,body,end)=>{
   if(/\bsrc\s*=/.test(attr)||/\btype\s*=\s*["'](?:importmap|application\/(?:json|ld\+json))["']/i.test(attr)||!body.trim())return m;
   return start+rewrite(body)+end;
 });
 // A readable rescue link survives a missing runtime itself; no implicit version change.
 const rescue='<section id="release-runtime-failure" hidden>当前版本的启动文件不可用。<a>打开可用入口</a></section>';
 const boot='<script src="'+script+'" onerror="window.__tidalEntryMissing=true"></script>';
 src=prependRuntime(src,boot);
 const check='<script>if(window.__tidalEntryMissing){const e=document.getElementById("release-runtime-failure");e.hidden=false;e.style="position:fixed;bottom:0;padding:1em;background:white;color:black;z-index:2147483647";e.querySelector("a").href='+q(fallback)+'+location.search+location.hash}</script>';
 const guard=n==='experience/web/index.html'?"<script type=\"module\">import('./passage-ui.js').catch(()=>globalThis.__tidalPinned?.fail());</script>":'';
 if(!/<\/body>/i.test(src))return src+rescue+check+guard;return src.replace(/<\/body>/i,rescue+check+guard+'</body>');
}
let previous=null;
for(const id of [opts.old,opts.new]){
 const root=path.join(site,'r',id), assets=Object.create(null), files=new Map();let added=0,code=0;
 const tree=readGit('ls-tree','-r','-z',id,'--','experience').toString().split('\0');
 for(const row of tree){if(!row)continue;const [entry,n]=row.split('\t');if(!allow.has(n)){
   const runtime=/\.(?:js|mjs|html|css|json|wasm|png|webp|jpg|svg|ogg|bin|gz|glb|idx|b64)$/i.test(n);
   if(n==='experience/web/cartography/build/land-response.json')continue; // authoring-only optical provenance; not runtime or public download
   if(runtime && n.startsWith('experience/web/') && !n.includes('/survey-tools/') && !n.includes('/author/'))throw Error('Unreviewed public runtime path: '+n+'; review public-paths.json before staging. No unlisted blob was read.');
   continue;
  }
  if(!entry.startsWith('100644 blob ')&&!entry.startsWith('100755 blob '))throw Error('Expected regular public file: '+n);const h=entry.split(' ')[2];files.set(n,h)}
 for(const req of ['experience/web/index.html','experience/web/passage-ui.js','experience/web/wingmate.idx','experience/flight-studio/lib/three.module.min.js','experience/web/geo-pilot-pkg/passage_geo_pilot_bg.wasm','experience/atlas/web/bgm-sunshine-loop.ogg'])if(!files.has(req))throw Error('Missing required runtime input '+req);
 for(const [n,h] of files){if(/\.(?:js|mjs|html)$/i.test(n))continue;
  // No request to an outside host; immutable plain data live once for all versions.
  const b=readGit('cat-file','blob',h), sha=hash(b), suffix=n.endsWith('.glb.gz')?'.glb.gz':n.endsWith('.bin.gz')?'.bin.gz':path.extname(n);
  const obj='objects/'+sha.slice(0,2)+'/'+sha+suffix;assets[n]=obj;
  if(!common.has(obj)){put(path.join(site,obj),b);common.set(obj,b.length);added+=b.length}
  if(/(?:license|notice)/i.test(n))put(path.join(root,n),b);
 }
 // Keep vendor-relative imports together. Applications import a one-line named-export
 // shim; the same verified vendor module graph is served once in all releases.
 const vendor=[...files].filter(([n])=>n.startsWith('experience/flight-studio/lib/')).sort(([a],[b])=>a.localeCompare(b));
 const vendorKey=hash(Buffer.from(q(vendor)));
 for(const [n,h] of vendor){
   const to='vendor/'+vendorKey+'/'+path.basename(n),b=readGit('cat-file','blob',h);
   if(!common.has(to)){put(path.join(site,to),b);common.set(to,b.length);added+=b.length}
   if(n.endsWith('.js')){const src=b.toString();if(/\bexport\s+default\b/.test(src))throw Error('Vendor default export requires an explicit forwarding shim');
    const proxy='export * from '+q(prefix+to)+';\n';put(path.join(root,n),proxy);code+=Buffer.byteLength(proxy)}
 }
 const config={id,previous,assets};
 const script=runtime.replace('__TIDAL_CONTEXT__',q(config));put(path.join(root,'release-runtime.js'),script);code+=Buffer.byteLength(script);
 for(const [n,h] of files){
  if(!/\.(?:js|mjs|html)$/i.test(n)||n.startsWith('experience/flight-studio/lib/'))continue;
  const src=readGit('cat-file','blob',h).toString();
  const out=n.endsWith('.html')?html(src,n,id,previous,assets):rewrite(src);
  put(path.join(root,n),out);code+=Buffer.byteLength(out)
 }
 const report={id,previous,inputs:files.size,storedCodeBytes:code,addedSharedBytes:added,assets:Object.keys(assets).length};
 put(path.join(root,'release.json'),q(report));reports[id]=report;previous=id
}
// Preserve bookmarked public HTML paths, not just the main landing page.
for(const n of [...allow].filter(p=>p.endsWith('.html'))){
 const rel=n==='experience/web/index.html'?'experience/web/':n;
 for(const [name,id] of [['active',opts.new],['rollback',opts.old]]) {
  if(!fs.existsSync(path.join(site,'r',id,n)))continue;
  const current='r/'+id+'/'+rel;
  const launch='<!doctype html><html lang="zh"><meta charset="utf-8"><title>潮汐重影</title><p>正在进入。<a href="'+prefix+current+'">打开页面</a></p><script>location.replace('+q(prefix+current)+'+location.search+location.hash)</script></html>';
  if(name==='active')put(path.join(site,n),launch);
  put(path.join(site,'switch',name,n),launch);
  // Keep the original main-entry rollback shortcut.
  if(n==='experience/web/index.html')put(path.join(site,'switch',name+'.html'),launch);
 }
}
// Keep obsolete version URLs diagnosable, without making failed JS/WASM a successful HTML response.
put(path.join(site,'404.html'),'<!doctype html><html lang="zh"><meta charset="utf-8"><title>版本文件不可用</title><p>这份公开版本已经不可用，没有在后台替换你的飞行。<a id="resume" href="'+prefix+'experience/web/">返回当前公开入口</a></p><script>document.getElementById("resume").href+=location.search+location.hash</script></html>');
put(path.join(site,'stage-report.json'),q({releases:reports,sharedObjects:common.size,sharedBytes:[...common.values()].reduce((a,b)=>a+b,0)}));
console.log(JSON.stringify(reports,null,2));
