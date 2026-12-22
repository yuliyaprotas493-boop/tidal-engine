// Browser acceptance driver only (does not ship in the game).
import * as T from 'three';
import {nearWingmates as reference} from '/experience/web/pose-test-reference.js';
import {nearWingmates as candidate} from '/experience/web/wingmates.js';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
export async function run(layer){
 const bytes=await(await fetch('/experience/web/wingmate.idx')).arrayBuffer(),dither='0.25';
 const r=layer.r,g=r.getContext(),size=g.drawingBufferWidth*g.drawingBufferHeight*4;
 const before=new Uint8Array(size),after=new Uint8Array(size),control=new Uint8Array(size);
 const a=reference(layer,bytes,dither),b=candidate(layer,bytes,dither);
 const spread=[-.55,.62,-1.10,1.35,-1.75,1.90,-2.30],draw=(o,count,t)=>{
  o.hide();
  for(let i=0;i<count;i++)o.draw({id:i,bank:.12*Math.sin(i+t)},new T.Vector3(spread[i],-.17,-3.5-i*.6),.19*(i-2),t,.25,225-i*7,true);
 };
 const skins=()=>{const result=[];layer.scene.traverse(z=>{if(z.isSkinnedMesh&&z.visible&&z.geometry.hasAttribute('featherPart')&&z.parent?.parent?.parent?.visible!==false)result.push(z.skeleton)});return result};
 function frame(buf){r.render(layer.scene,layer.camera);g.readPixels(0,0,g.drawingBufferWidth,g.drawingBufferHeight,g.RGBA,g.UNSIGNED_BYTE,buf)}
 const delta=(x,y)=>{let n=0,m=0;for(let i=0;i<size;i+=4){let v=0;for(let k=0;k<4;k++)v=Math.max(v,Math.abs(x[i+k]-y[i+k]));if(v)n++;m=Math.max(m,v)}return [n,m]};
 // Let actual visible frames trigger the idle accelerator, not a fixed sleep before any bird is drawn.
 for(let i=0;i<7;i++){draw(b,1,.23);frame(control);await wait(40)}
 await wait(450);
 const results=[];
 for(const count of [1,3,7])for(const phase of [.29,.79]){
  b.hide();draw(a,count,phase);frame(before);
  a.hide();draw(b,count,phase+.13);frame(control);
  draw(b,count,phase);frame(after);
  const using=skins().filter(s=>!s.bones[0].matrixAutoUpdate).length;
  results.push({count,phase,diff:delta(before,after),positive:delta(control,before),using,draws:r.info.render.calls,triangles:r.info.render.triangles,gl:g.getError()});
 }
 a.dispose();b.dispose();return results;
}
