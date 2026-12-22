import sys, shutil
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 t=b.new_page(viewport=dict(width=320,height=220))
 t.goto(sys.argv[1].rstrip('/')+'/flight-studio/')
 result=t.evaluate("""async()=>{
 const T=await import('three'),{stopover}=await import('./stopover.js'),{GLTFLoader}=await import('./lib/GLTFLoader.js')
 const asset=await new GLTFLoader().loadAsync('models/barnacle-goose.glb')
 const scene=new T.Scene(),r=stopover(scene,asset),birds=scene.children[0].children.filter(o=>o.isGroup)
 let hits=[],minY=10
 for(let k=0;k<1760;k++){
 r.update(.05)
 if(k%4)continue
 scene.updateMatrixWorld(true)
 const boxes=birds.map(p=>new T.Box3().setFromObject(p,true))
 for(let i=0;i<boxes.length;i++){
 minY=Math.min(minY,boxes[i].min.y)
 for(let j=0;j<i;j++)if(boxes[i].intersectsBox(boxes[j]))hits.push([k*.05,i,j])
 }
 }
 return [birds.length,minY,hits.length,hits.slice(0,4),hits.slice(-3)]
}""")
 print(result)
 assert result[0]==7 and 0<=result[1]<.012 and result[2]==0
