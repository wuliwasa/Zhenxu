import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {sample} from './util'
import {Job,Jobs} from '../desktop/jobs'
import {Media} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {commitComposite} from '../desktop/compound'
import {active,mainTrack,mediaBy,lengthOf,uid} from '../core/model'
import {validate} from '../core/edit'
import {runAgent} from '../agent/director'
import {speedPresets} from '../core/retime'
import {parseGoal} from '../agent/intents'
async function main(){
 const assets=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'自动修片 '+uid(),w:640,h:360,fps:30})
 const p=()=>repo.require(),s=()=>active(p()),base=()=>mainTrack(s(),'video'),latest=()=>base().clips[0]
 const job=()=>new Job('agent','验收',()=>{})
 const {ids}=await repo.edit([{op:'import',media:assets},{op:'add',asset:assets[0].id,offset:.5,len:60},{op:'add',asset:assets[1].id,start:60,len:45},{op:'text',start:0,len:30,text:'一层字'}],'原时间线',p().revision)
 const compound=await commitComposite(repo,p(),{ids:[ids[2]],name:'标题',alpha:true},job())
 const original=structuredClone(s())
 const run=(prompt:string,allowed:string[]=[],output=false,j=job())=>runAgent(repo,media,{prompt,mode:'auto',ids:allowed,selected:[latest().id],useAI:false,export:output},{maxFrames:6,language:'auto'},j)
 const r=await run('选中视频倒放，原声不动，缓慢推进',[],true)
 console.log(r.message,r.notes)
 assert.equal(s().tracks.find(t=>t.name.startsWith('保留原声'))?.clips[0].asset,assets[0].id)
 assert.equal(lengthOf(s()),105)
 assert.equal(latest().muted,true)
 assert(latest().keys.length)
 const rev=mediaBy(p(),latest().asset)!
 assert(rev.warp?.reverse)
 assert.equal(p().sequences.length,3);assert.deepEqual(p().sequences.find(x=>x.id===original.id),original)
 assert(r.report.output)
 validate(p())
 await assert.rejects(()=>run('取消倒放',[rev.id]),/授权/)
 const result=await run('取消倒放，改成快慢快曲线变速',[rev.id,assets[0].id])
 console.log(result.notes)
 const c=latest(),a=mediaBy(p(),c.asset)
 assert.deepEqual(a?.warp?.curve,speedPresets['快慢快']);assert(!a?.warp?.reverse)
 assert(c.len!==60);assert.equal(base().clips[1].start,c.len)
 const cur=s().id
 await run('选中片段恢复原速')
 assert.equal(latest().asset,assets[0].id);assert.equal(latest().offset,.5);assert.equal(latest().len,60)
 await repo.restore('undo')
 assert.equal(s().id,cur);assert.equal(latest().asset,c.asset)
 const before=p().revision,folder=path.join(path.dirname(repo.file),'变速素材')
 const names=await f.readdir(folder)
 const cancelled=job()
 cancelled.update=(v)=>{if(v>.15)cancelled.cancel()}
 await assert.rejects(()=>run('子弹时间倒放',[],false,cancelled),/取消/)
 assert.equal(p().revision,before);assert.deepEqual(await f.readdir(folder),names)
 assert.equal(parseGoal({mode:'auto',prompt:'只倒放画面',ids:[]},s()).protect,true)
 const again=await run('审片，检查时间线')
 assert.equal(again.report.sequence,s().id)
 assert(!mediaBy(p(),compound.asset)?.compound?.dirty)
 await run('选中片段恢复原速')
 await run('选中片段慢放0.5倍')
 assert.equal(latest().speed,.5)
 const state=await run('选中片段开启快速光流补帧，不要变调')
 const patch=mediaBy(p(),latest().asset)!.warp
 assert(patch&&patch.method==='flowFast'&&patch.pitch)
 assert.equal(latest().len,120);assert.equal(latest().speed,1)
 assert.deepEqual(patch.curve,[[0,.5],[1,.5]])
 assert.equal(base().clips[1].start,120)
 await run('选中片段恢复原速')
 assert.equal(latest().asset,assets[0].id);assert.equal(latest().len,60)
 console.log('复合引用、原声保护、撤销、授权范围、取消清理全部通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
