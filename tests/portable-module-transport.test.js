const test=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),path=require('node:path')
test('portable HTML module transport is byte-preserving; raw script end tags are never injected',()=>{
 const run=spawnSync('python3',['-c',`import json
from base64 import b64encode,b64decode
from html.parser import HTMLParser
from offline_modules import portable_importmap
from urllib.parse import quote,unquote_to_bytes
class Parse(HTMLParser):
 def __init__(self):super().__init__();self.active=None;self.got={}
 def handle_starttag(self,t,a):
  a=dict(a);self.active=(a['data-m'],'data-uri' in a) if t=='script' and 'data-m' in a else None
 def handle_data(self,s):
  if self.active:k,encoded=self.active;self.got[k]=b64decode(s.split(',',1)[1]) if encoded else s.encode('utf-8')
 def handle_endtag(self,t):self.active=None
srcs=['export const 风="🌊 · lagoon &amp; # ? < >";\\n', 'export const x="</ScRiPt><script>bad()</script>"', '/* <!-- old formatter */', '/* internal CRLF */\\r\\n', 'export const t=String.raw\`%42\`;']
inputs={str(i):'data:text/javascript;base64,'+b64encode(s.encode()).decode() for i,s in enumerate(srcs)}
h=portable_importmap(inputs); parser=Parse();parser.feed(h);assert len(parser.got)==len(inputs)
assert all(parser.got[str(i)]==s.encode() for i,s in enumerate(srcs))
assert h.count(' data-uri>')==3 and 'bad()</script>' not in h
print('ok')`],{cwd:path.join(__dirname,'../experience/web'),encoding:'utf8'})
 assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'ok')
})
