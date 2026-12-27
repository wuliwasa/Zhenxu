import assert from 'node:assert/strict'
import {readLayouts,panels,geometry,dock,order,resizePanel,swapPane,bounds,type Rail} from '../core/panels'

const rails:Rail[]=['none','tools','inspector','both']
const screens=[[1080-12,654-50],[1280-12,720-50],[1440-12,900-50],[1920-12,1032-50],[2560,1440],[3840,2160],[640,470]]
let n=0
const orders=new Set<string>()
for(const flip of [true,false])for(const preview of [0,1,2] as const)for(const rail of rails)for(const top of [true,false])for(const hideLeft of [true,false])for(const hideRight of [true,false]){
 const p=panels({flip,preview,rail,top,hideLeft,hideRight})
 const grid=dock(p)
 orders.add(grid.list.join(''))
 assert.equal(grid.list.indexOf('V'),p.preview)
 assert.equal(grid.rows[top?0:2][preview*2],'cut')
 assert.equal(grid.rows[1][preview*2],'grip')
 for(const k of new Set(grid.rows.flat())){
   const cells=grid.rows.flatMap((r,y)=>r.map((v,x)=>({x,y,v}))).filter(c=>c.v===k)
   const X=new Set(cells.map(c=>c.x)),Y=new Set(cells.map(c=>c.y))
   assert.equal(cells.length,(Math.max(...X)-Math.min(...X)+1)*(Math.max(...Y)-Math.min(...Y)+1),k+' 不是矩形')
 }
 for(const a of grid.list)for(const b of grid.list)assert.deepEqual(order(swapPane(swapPane(p,a,b),a,b)),grid.list)
 for(const [w,h] of screens)for(const [L,R,T] of [[.4,.41,.72],[.23,.28,.42],[1,0,-1],[NaN,Infinity,NaN]]){
   const input=panels({...p,L,R,T}),dim=geometry(input,w,h),b=bounds(input,w,h)
   assert(dim.V>=Math.min(w*.39,375)-.01)
   assert.equal(dim.V+dim.L+dim.R+b.gaps,w)
   assert(dim.T>=b.minT&&dim.T<=b.maxT)
   assert.equal(dim.L===0,hideLeft);assert.equal(dim.R===0,hideRight)
   for(const side of ['L','R','T'] as const)for(const delta of [1,-1,1200,-1200]){
      const out=geometry(resizePanel(input,side,dim[side]+delta,w,h),w,h)
      for(const other of ['L','R','T'] as const)if(side!==other)assert.equal(dim[other],out[other],JSON.stringify({input,w,h,dim,out,side,delta}))
      assert((out[side]-dim[side])*delta>=0)
   }
   n++
 }
}
assert.equal(orders.size,6)
const old={flip:true,top:false,hideRight:true,R:.31,L:.18,T:.53}
const book=readLayouts(JSON.parse(JSON.stringify({current:{edit:old},saved:Array.from({length:36},(_,i)=>({name:'方案'+i,area:'fx',panels:old}))})))
assert.equal(book.current.edit.R,.31);assert.equal(book.current.edit.hideRight,true)
assert.deepEqual(order(book.current.edit),['R','V','L'])
assert.equal(book.saved.length,32)
assert.deepEqual(readLayouts(book),book)
console.log(n,'组布局、分隔条、窗口缩放、矩形停靠与旧布局迁移通过')
