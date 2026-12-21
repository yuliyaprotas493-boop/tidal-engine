// 用可控的慢请求模拟快速换区、斜向预取与坏块重试。
import assert from 'node:assert/strict';
import {WindowGrid} from '../web/stream.js';
const uploads=[],reads=[];
const grid=new WindowGrid({install(x,z,data){
 assert.equal(data,x+'-'+z);
 uploads.push(data);
}}, {step_m:1});
grid.read=(key,signal)=>new Promise((resolve,reject)=>{
 reads.push({key,signal,resolve,reject});
 signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
});
async function complete(){
 for(const r of reads)r.resolve(r.key);
 await new Promise(resolve=>setImmediate(resolve));
}
assert.equal(grid.update(0,0),false);
assert.equal(grid.update(320,320),false);
assert.equal(reads.length,28);
assert.equal(reads.filter(r=>r.signal.aborted).length,12);
await complete();
assert.equal(grid.update(320,320),true);
assert.equal(uploads.length,16);
assert.deepEqual(grid.center,{x:2,z:2});
console.log('快速换区通过，取消 12 块，复用 4 块');
assert.equal(grid.update(250,320),true);
assert.equal(grid.update(250,250),true);
assert.equal(reads.length,36);
assert.equal(uploads.length,16);
await complete();
assert.equal(grid.update(220,220),true);
assert.equal(uploads.length,23);
console.log('斜向预取通过，先请求 4 块，换向再请求 4 块，最终上传 7 块');
assert.equal(grid.update(0,0),false);
reads.at(-1).reject(Error('坏块'));
await complete();
assert.throws(()=>grid.update(0,0),/坏块/);
assert.equal(uploads.length,23);
assert.deepEqual(grid.center,{x:1,z:1});
assert.equal(grid.update(0,0),false);
await complete();
assert.equal(grid.update(0,0),true);
assert.equal(uploads.length,30);
console.log('坏块未提交，重试通过');
