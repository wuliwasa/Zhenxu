import {assert,clamp} from './model'
import {type World,type Thing} from './world'
import {newThing,finish,pose3d} from './world-kit'
import {fieldStyle,isFormation,supportsSource} from './field3d'
export function feedStyle(d:World,q:Thing,index:number,want?:string){
 const pattern=fieldStyle(index)
 const f=pattern.field
 const node={...q,name:pattern.name,w:pattern.w,h:pattern.h,d:pattern.d,field:f}
 const surface=f.zone==='surface'
 if(surface){
   const candidates=d.nodes.filter(supportsSource)
   const target=candidates.find(a=>a.id===(want||q.field?.source))||candidates.find(a=>a.kind==='text')||candidates[0]
   assert(target,'先添加立体字或几何体，再做文字聚散。')
   f.source=target.id
   f.front=target.kind==='text'
   f.reveal=!target.locked&&!d.nodes.some(n=>n.id!==q.id&&n.field?.reveal&&n.field.source===target.id)
   f.life=clamp(Math.round((q.last-q.first)*.82/d.fps*100)/100,.05,120)
   node.parent=target.id
   node.keys=[pose3d(q.first)]
 }else{
   if(q.field?.source&&q.parent===q.field.source)delete node.parent
   const pose={x:pattern.x,y:pattern.y,z:pattern.z,rx:index===6?13:index===13?21:0,rz:index===6?-26:index===13?-26:0}
   node.keys=[pose3d(q.first,pose)]
   if(f.mode==='burst')f.life=clamp(Math.round((q.last-q.first)*1.13/d.fps*100)/100,.05,120)
 }
 node.cast=!['dust','glint','rain'].includes(f.shape)&&f.count<=2000
 node.receive=node.cast
 node.material=finish(index===6?4:index===12?6:index===2?0:7)
 return node
}
export function makeField(d:World,index:number,source?:string){
 const item=newThing('particles',d.frames,7)
 return feedStyle(d,item,index,source)
}
