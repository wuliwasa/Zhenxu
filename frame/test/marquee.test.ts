import assert from 'node:assert/strict'
import {selectedClips} from '../core/timeline-index'
import {makeClip,track,type Track,sequence} from '../core/model'
import {marqueeQuery,marqueeRect,edgeSpeed,type MarqueeMode} from '../core/marquee'
const rect=(x:number,y:number,x2:number,y2:number)=>marqueeRect({x,y},{x:x2,y:y2})
const text=track('text','字幕'),movie=track('video','画面'),locked=track('audio','锁定'),audio=track('audio','原声')
const tracks=[text,movie,locked,audio],heights=[30,120,35,46],height=(t:Track)=>heights[tracks.indexOf(t)]
function clip(t:Track,id:string,start:number,len:number,group?:string,lock=false){
 t.clips.push(makeClip(undefined,start,30,{id,len,type:t.type,group,locked:lock}))
}
clip(text,'a',0,40);clip(text,'b',40,20,'pair');clip(text,'c',61,2,undefined,true)
clip(movie,'d',12,18);clip(movie,'e',14,11);clip(movie,'f',33,6,'pair')
locked.locked=true;clip(locked,'g',0,100,'pair')
clip(audio,'h',0,4,'pair',true);clip(audio,'i',44,12)
const select=(mode:MarqueeMode='replace',start:string[]=[],single=false)=>marqueeQuery(tracks,height,2,start,mode,single)
const all=select()
assert.deepEqual([...all(rect(-10,-5,260,251))].sort(),['a','b','d','e','f','i'])
assert.deepEqual([...all(rect(80,10,120,22))],['b','f'])
assert.deepEqual([...all(rect(120,22,80,10))],['b','f'])
assert.deepEqual([...all(rect(78,6,80,10))],['a'])
assert.equal(all(rect(78,1,80,3)).size,0)
assert.equal(all(rect(0,26,145,33)).size,0)
assert.equal(all(rect(121,10,200,10)).size,0)
assert.deepEqual([...all(rect(90,7,90,215))],['b','f','i'])
assert.deepEqual([...all(rect(30,135,30,35))],['d','e'])
assert.deepEqual([...select('replace',['a'],true)(rect(83,12,87,16))],['b'])
assert.deepEqual([...select('add',['f','i'])(rect(85,15,98,22))],['f','i','b'])
const before=['b','f','i']
const toggle=select('toggle',before)
assert.deepEqual([...toggle(rect(65,9,87,100))],['i','a'])
assert.deepEqual([...toggle(rect(65,9,87,100))],['i','a'])
assert.deepEqual([...toggle(rect(81,12,85,12))],['i'])
assert.deepEqual(before,['b','f','i'])
assert.equal(edgeSpeed(3,3,0,590),0)
assert.equal(edgeSpeed(18,0,0,590),0)
assert.equal(edgeSpeed(500,350,0,590),0)
assert(edgeSpeed(-12,100,0,590)<edgeSpeed(17,100,0,590))
assert(edgeSpeed(590,100,0,590)>edgeSpeed(574,100,0,590))
console.log('端点、横竖单线、反向、非等高轨道、交叠、锁定、跨轨组合、修饰键和边缘滚动通过')
const dense=track('text','长字幕')
for(let i=0;i<20000;i++)clip(dense,'x'+i,3*i,1+(i%7))
let seed=17917
const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
for(const scale of [.013,1,2.7182818,19.9]){
 const query=marqueeQuery([dense],()=>39,scale,[],'replace',false)
 for(let i=0;i<80;i++){
   const left=random()*60000*scale-12
   const q=rect(left,8,left+random()*110,11)
   const reference=dense.clips.filter(c=>c.start<q.right/scale&&(c.start+c.len)>q.left/scale).map(c=>c.id)
   assert.deepEqual([...query(q)],reference)
 }
}
const query=marqueeQuery([dense],()=>39,.012,[],'replace',false)
assert.equal(query(rect(-10,0,800,35)).size,20000)
const snapshot={...sequence(),tracks:[dense]},reverse=dense.clips.map(c=>c.id).reverse()
assert.deepEqual(selectedClips(snapshot,reverse).map(x=>x.c.id),reverse)
assert.deepEqual(selectedClips(snapshot,['missing',reverse[10]]).map(x=>x.c.id),[reverse[10]])
assert.equal(selectedClips({...snapshot,tracks:[]},reverse).length,0)
console.log('两万片段，320 组采样与全量命中对照一致。检查多选顺序与版本隔离通过')
