const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
test('the Actions web artifact includes the ordinary flight module graph',()=>{
 const root=path.resolve(__dirname,'..')
 const workflow=fs.readFileSync(path.join(root,'.github/workflows/build.yml'),'utf8')
 const upload=workflow.replace(/\r\n/g,'\n').split('uses: actions/upload-artifact@')[1]
 const rules=upload.match(/^\s*path: \|\n((?: +experience\/[^\n]+\n)+)/m)[1].trim().split(/\s+/)
 const present=f=>rules.some(g=>g.endsWith('/')?f.startsWith(g):path.matchesGlob(f,g))
 const seen=new Set(),queue=['experience/web/passage-ui.js','experience/web/passage-world.js']
 while(queue.length){
  const file=queue.pop();if(seen.has(file))continue
  seen.add(file);assert.ok(present(file),`Missing from uploaded player: ${file}`)
  // The vendored Three library is covered as a directory. Scope this check
  // to relative static imports, not optional authoring or runtime asset URLs.
  if(!file.startsWith('experience/web/'))continue
  const src=fs.readFileSync(path.join(root,file),'utf8')
  for(const m of src.matchAll(/^\s*(?:import|export)\s+(?:[^'";\n]*?\sfrom\s*)?['"](\.[^'"]+\.(?:mjs|js))['"]/gm))
   queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(file),m[1])))
 }
 assert.ok(seen.has('experience/web/passage-ravine.mjs'),'reach the valley shader through the real world entry')
})
