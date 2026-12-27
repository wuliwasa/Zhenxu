import assert from 'node:assert/strict'
import {timeline} from './util'
import {active,makeClip,mainTrack,type Project,uid,lengthOf} from '../core/model'
import {Job} from '../desktop/jobs'
import {PlayCache} from '../desktop/play-cache'
import {workRange,partition,bestRanges} from '../core/workrange'
import {ff,cfg,makeTemp,discardTemp} from '../desktop/system'
import {promises as fs} from 'node:fs'
import {inputArgs} from '../desktop/media'
async function test(){
 const p=await timeline(),s=active(p),v=mainTrack(s,'video')
 const folder=await makeTemp()
 cfg.cache=folder
 try{
  const cache=new PlayCache()
  const j=()=>new Job('playcache','缓存测试',()=>{})
  v.clips.push(makeClip(p.media[0],160,s.fps,{len:196,offset:3.2}))
  const t=mainTrack(s,'text')
  t.clips.push(makeClip(undefined,205,s.fps,{len:70,text:'下一段',caption:true}))
  const span={lo:6,hi:347}
  const selected=workRange(s,[t.clips[0].id],121)
  assert.deepEqual(selected,{lo:18,hi:108})
  assert.deepEqual(partition(s,span),[{lo:6,hi:180},{lo:180,hi:347}])
  assert.equal(lengthOf(s),356)
  assert.deepEqual(await cache.available(p),[])
  const r=await cache.render(p,span,720,4,j())
  console.log(r)
  assert.equal(r.frames,341)
  assert.equal(r.built,2)
  const fresh=(await cache.available(p)).sort((a,b)=>a.lo-b.lo)
  assert.equal(fresh.length,2)
  for(const x of fresh){
   const file=await cache.file(x.key)
   const {stdout}=await ff([...inputArgs(file),'-vf','scale=32:18','-pix_fmt','gray','-f','rawvideo','pipe:1'])
   assert.equal(stdout.byteLength,(x.hi-x.lo)*32*18)
  }
  assert.equal(bestRanges(fresh,360).length,2)
  assert.equal(bestRanges([...fresh,{...fresh[0],height:720,lo:20,hi:21,key:'different'}],360).length,4)
  assert.equal(bestRanges(fresh,720).length,0)
  v.db=-13;v.muted=true;v.clips[0].muted=true;v.clips[1].db=3
  t.clips[0].locked=true
  s.marks.push({id:uid(),frame:10,text:'锁点',kind:'note'})
  assert.equal((await cache.available(p)).length,2)
  const ii=await cache.render(p,span,720,4,j())
  assert.equal(ii.reused,2)
  t.clips[1].text='修改后'
  const valid=await cache.available(p)
  assert.equal(valid.length,1)
  assert.equal(valid[0].key,fresh[0].key)
  assert(!await cache.file(fresh[1].key))
  assert.equal((await cache.render(p,span,720,4,j())).built,1)
  assert.equal((await cache.available(p)).length,2)
  t.clips[1].text='下一段'
  assert.equal((await cache.available(p)).length,2)
  const current=await cache.file(fresh[1].key)
  await fs.truncate(current,42)
  assert(!await cache.file(fresh[1].key))
  assert.equal((await cache.available(p)).length,1)
  v.clips[1].saturation=0
  assert.equal((await cache.available(p)).length,0)
  assert(await cache.trim()>0)
  console.log('工作区分段、复用、混音保留、改字幕、改画面、撤销、损坏、越权和清理通过')
 }finally{await discardTemp(folder)}
}
void test()
