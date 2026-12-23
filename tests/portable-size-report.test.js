const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{spawnSync}=require('node:child_process')
test('complete portable bytes include both original recordings and every packaged file; report large artifacts without rejecting them',()=>{
 const r=spawnSync('python3',['-c',`from pathlib import Path
from tempfile import TemporaryDirectory
from measure_portable_sizes import MUSIC,SITES,measure,report
with TemporaryDirectory() as d:
 p=Path(d); b=p/'pack'; a=p/'source'; a.mkdir(); (b/'tidal-music').mkdir(parents=True)
 for i,n in enumerate(MUSIC):
  data=bytes([i+1])*(i+1); (a/n).write_bytes(data); (b/'tidal-music'/n).write_bytes(data)
 (b/'demo.html').write_bytes(b'1234'); (b/'extra.bin').write_bytes(b'xx')
 sizes=measure(b,a); assert sum(sizes.values())==9
 msg=report('default',sizes); assert all(n in msg for n in MUSIC)
 assert SITES==('default','riisa','koeru','tatra')
 assert 'no #84 baseline' in report('tatra',sizes) and all(n in report('tatra',sizes) for n in MUSIC)
 assert '+1 bytes' in report('default',{'demo.html':20_000_001})
 (b/'tidal-music'/MUSIC[0]).write_bytes(b'')
 try: measure(b,a); raise AssertionError('changed recording accepted')
 except ValueError: pass
 (b/'tidal-music'/MUSIC[0]).unlink()
 try: measure(b,a); raise AssertionError('missing recording accepted')
 except ValueError: pass
`],{cwd:path.join(__dirname,'../experience/web'),encoding:'utf8'})
 assert.equal(r.status,0,r.stderr)
})
