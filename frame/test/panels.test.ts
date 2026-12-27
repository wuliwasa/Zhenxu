
import assert from 'node:assert/strict'
import {factory,readLayouts,panels,geometry} from '../core/panels'
assert.deepEqual(panels(),factory)
for(const [w,h] of [[1280,720],[1080,654],[800,600],[1920,1080],[3840,2160]]){
 for(const L of [.01,.14,.25,.4,4,NaN])for(const R of [.01,.2,.4,.8,Infinity])for(const hideRight of [true,false])for(const hideLeft of [true,false]){
  const p=panels({L,R,T:L,hideRight,hideLeft})
  const r=geometry(p,w,h)
  assert.equal(!r.L,hideLeft)
  assert.equal(!r.R,hideRight)
  assert(w-r.L-r.R-32>=Math.min(345,w*.35))
  assert(h-r.T>=270)
 }
}
const book=readLayouts({saved:[{name:'审片',area:'edit',panels:factory},{name:'审片 ',area:'mix',panels:factory},{name:'错误',area:'__proto__' as any,panels:factory}]})
assert.equal(book.saved.length,1)
book.current.mix.L=.3
assert.equal(book.current.edit.L,factory.L)
console.log('工作区 600 组尺寸、折叠、错误值、重名和隔离检查通过')
