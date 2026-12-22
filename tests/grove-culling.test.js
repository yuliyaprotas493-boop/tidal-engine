// A frustum side can run parallel to a tree-grid column. A sub-pixel turn
// across that heading must not erase the rows on one side of the horizon.
const {test}=require('node:test')
const assert=require('node:assert/strict')
test('tree slots stay ordered across parallel frustum sides',async()=>{
  const {visibleGroves,groveCapacity}=await import('../experience/web/passage.mjs')
  const cover=new Uint8Array(25*25).fill(10),out=new Float32Array(2*groveCapacity)
  for(const aspect of [.6,1.78])for(const roll of [-.06,.04]){
    const pitch=-.26,side=Math.cos(pitch)*Math.tan(.33)*aspect+Math.abs(Math.sin(roll)*Math.sin(pitch))
    for(const sign of [-1,1])for(const halfTurn of [0,Math.PI]){
      const yaw=Math.atan2(sign*side,Math.cos(roll))+halfTurn
      const slots=delta=>{
        const n=visibleGroves(out,cover,25,25,16500/31000,15130/28000,1/1120,1/1000,yaw+delta,pitch,roll,aspect,380,2.15)
        assert.ok(n>50)
        return out.slice(0,n*2)
      }
      assert.deepEqual(slots(-1e-11),slots(1e-11))
    }
  }
})
