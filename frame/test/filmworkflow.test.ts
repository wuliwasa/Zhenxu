/** Real decoded plates and composition, deterministic model replies. No network. */
import assert from 'node:assert/strict'
import {sample} from './util'
import {track} from '../core/model'
import {project,active,makeClip,mainTrack,lengthOf,type JobSpec,type Transcript} from '../core/model'
import {audit} from '../core/quality'
import {reviewShots} from '../core/shot-review'
import {validate} from '../core/edit'
import {assessFilm,sampleFrames} from '../agent/film-check'
import {tryRoll} from '../agent/roll-review'
import {type Client,type think} from '../agent/brain'
import {Job} from '../desktop/jobs'

async function run(){
 const [a,b]=await sample()
 const p=project('仅用于审片测试的工程',640,360,24),s=active(p)
 p.media=[a,b]
 p.brief='绝不出现在外部复审中的剧本'
 const video=mainTrack(s,'video')
 const ca=makeClip(a,0,24,{len:60,offset:.3,muted:true,name:'内部镜头名称'})
 const cb=makeClip(b,60,24,{len:60,offset:2,muted:true,fit:'contain'})
 video.clips=[ca,cb]
 const voice=mainTrack(s,'audio')
 voice.clips=[makeClip(a,0,24,{type:'audio',audioOnly:true,len:120,offset:.3})]
 s.tracks[0].clips=[makeClip(undefined,2,24,{len:40,text:'本地字幕仅可用于合成',caption:true})]
 const goal:JobSpec={mode:'repair',prompt:'精剪复审',ids:[a.id,b.id],repairs:2}
 assert.equal(tryRoll(p,s,goal,ca.id,59),undefined,'竖屏补画面不得露出原镜')
 cb.fit='cover'
 assert(tryRoll(p,s,goal,ca.id,59))
 const row=reviewShots(s)[0]
 assert.deepEqual(sampleFrames(row,[],false),[0,15,29,44,59])
 assert.deepEqual(sampleFrames(row,[{kind:'warn',clip:ca.id,f:55,name:'面部短时失去跟踪',detail:'复查'}],false),[0,52,55,58,59])
 const job=new Job('agent','复核测试',()=>{})
 const client=(remote=false):Client=>({calls:0,maxCalls:2,note:()=>{},signal:job.signal,...(remote?{remote:{url:'https://example.invalid',model:'not-a-service'}}:{})})
 const orig=structuredClone(s)
 for(const result of ['同意','不确定','越界','预算已满','无返工','异常回复']){
   const q=structuredClone(s),report=audit(p,q),c=client()
   report.notes=[]
   if(result==='预算已满')c.maxCalls=1
   const ask:typeof think=async (v,body,images=[])=>{
     v.calls++
     assert.equal(images.length,2)
     assert(images.every(item=>item.data.length>1200))
     if(v.calls===1){
       assert(body.includes('本地字幕仅可用于合成'))
       if(result==='异常回复')throw Error('模型忙')
       return {issues:[{shot:1,tile:result==='越界'?22:5,type:'遮挡',certain:true,evidence:'最后一格的主体被柱子挡住'}]}
     }
     assert(body.includes('候选剪法'))
     return {better:'甲',clear:true,continuous:result!=='不确定',evidence:'甲版末端的主体清楚，动作延续'}
   }
   await assessFilm(p,q,c,{...goal,repairs:result==='无返工'?0:2},job,report,new Map(),undefined,c.maxCalls,ask)
   assert.deepEqual(s,orig)
   assert.deepEqual(mainTrack(q,'audio'),voice)
   assert.equal(lengthOf(q),lengthOf(s))
   if(result==='同意'){
     const patch=q.tracks.find(t=>t.name==='剪点复修')
     assert(patch,JSON.stringify({issues:report.issues,notes:report.notes,calls:c.calls}))
     assert.equal(patch.clips.length,1)
     assert(patch.clips[0].muted)
     assert.equal(patch.clips[0].asset,b.id)
     assert.equal(patch.clips[0].start,57)
     assert.equal(patch.clips[0].offset,2-3/24)
     assert(report.notes.some(t=>t.includes('原声不动')))
     assert(!report.issues.some(x=>x.name==='视觉复审建议'))
     validate({...p,sequences:[q]})
   }else{
     assert.deepEqual(q,orig)
     if(result==='越界'||result==='异常回复')assert(report.issues.some(x=>x.name==='模型复审未完成'))
     else assert(report.issues.some(x=>x.name==='视觉复审建议'&&x.f===59))
   }
 }
 const tr=new Map<string,Transcript>([[a.id,{words:[{s:.1,e:.2,t:'选段之外'},{s:.5,e:1,t:'本次选中原话'}],lines:[],language:'zh'}],[b.id,{words:[{s:2.5,e:2.8,t:'未选中原片'}],lines:[],language:'zh'}]])
 for(const mode of ['未许可','无内容','原图','转写','全部','取样上限','无转写']){
   const c=client(true),report=audit(p,s)
   const sendVision=['原图','全部','未许可','取样上限'].includes(mode),sendText=['转写','全部','无转写'].includes(mode)
   if(mode==='取样上限')c.reviewUsed=11
   const ask:typeof think=async(v,prompt,images=[])=>{
     v.calls++
     assert(!prompt.includes(p.name)&&!prompt.includes(p.brief!)&&!prompt.includes(a.name)&&!prompt.includes(a.path))
     assert(!prompt.includes('本地字幕')&&!prompt.includes('内部镜头')&&!prompt.includes('未选中原片')&&!prompt.includes('选段之外'))
     assert.equal(prompt.includes('本次选中原话'),sendText)
     assert.equal(images.length,sendVision?1:0)
     return {issues:[]}
   }
   await assessFilm(p,s,c,{...goal,mode:'mix',useCloud:true,reviewSource:mode!=='未许可',ids:[a.id],sendText,sendVision},job,report,mode==='无转写'?new Map():tr,undefined,2,ask)
   const allowed=['原图','转写','全部'].includes(mode)
   assert.equal(c.calls,allowed?1:0)
   assert.equal(c.reviewUsed||0,mode==='取样上限'?11:sendVision&&allowed?3:0)
   assert.deepEqual(s,orig)
 }
 for(const approve of [false,true]){
   const q=structuredClone(s),layer=track('video','侧画面')
   layer.clips.push(makeClip(b,10,24,{len:32,muted:true,fit:'stretch',mask:{shape:'rect',x:.25,y:.5,w:.5,h:1,inverse:false}}))
   q.tracks.unshift(layer)
   const report=audit(p,q),c=client()
   assert(report.issues.some(x=>x.name==='并排画面待确认'))
   const ask:typeof think=async(v,text,images=[])=>{
     v.calls++
     if(v.calls===1)return {issues:[{shot:1,tile:3,type:'双主体',certain:true,evidence:'左侧图像挡住主要动作，无对照关系'}]}
     assert(text.includes('并排画面')&&images.length===2)
     assert.notDeepEqual(images[0].data,images[1].data)
     return {better:approve?'甲':'相当',clear:true,continuous:true,evidence:'甲保留了完整的动作'}
   }
   await assessFilm(p,q,c,goal,job,report,new Map(),undefined,c.maxCalls,ask)
   assert.equal(c.calls,2)
   assert.equal(!!q.tracks[0].clips[0].hidden,approve)
   assert.equal(report.issues.some(x=>x.name==='并排画面待确认'),!approve)
   assert.deepEqual(q.tracks.slice(1),s.tracks)
   assert(!layer.clips[0].hidden)
 }
 console.log('真实测试片抽帧与合成、模拟对比和拒修、分屏去留、原声保护及选段范围检查通过')
}
run().catch(e=>{console.error(e);process.exitCode=1})
