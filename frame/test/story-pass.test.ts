import assert from 'node:assert/strict'
import {active,end,mainTrack,makeClip,project,uid,type Asset,type Word} from '../core/model'
import {apply} from '../core/edit'
import {mix0} from '../core/sound'
import {scorePlan} from '../core/scoring'
import {dialogueCaptions} from '../core/dialogue-captions'
import {storyRows,spokenCues,inspected,orderFlags,editorialFlags,mergeFlags,type Flag} from '../core/story-pass'
import {EditorialPass} from '../desktop/editorial-pass'

function scene(){
 const p=project('审片',640,360,30),s=active(p)
 function asset(name:string,kind:'audio'|'video'='video'):Asset{
   return {id:uid(),name,hash:uid(),path:'D:\\fixture\\'+name,kind,duration:75,size:1,stamp:1,
     w:s.w,h:s.h,fps:s.fps,audio:true,rate:48000,codec:'h264',acodec:'aac'}
 }
 const a=asset('现场.mp4'),b=asset('反应.mp4'),bg=asset('BGM 氛围.wav','audio')
 p.media.push(a,b,bg)
 const main=mainTrack(s,'video'),audio=mainTrack(s,'audio'),titles=mainTrack(s,'text'),bed=s.tracks.at(-1)!
 return {p,s,a,b,bg,main,audio,bed,titles}
}
const word=(s:number,e:number,t:string):Word=>({s,e,t,confidence:.95})
const preview={mimeType:'image/jpeg',data:'proof'}
const risk=(code:string,frame:number):Flag=>({code,frame,stop:frame+1,blocking:true,message:'核对画面'})

{
 const {p,s,a,b,main}=scene()
 p.brief='第一段。第二段。'
 // A five-second take needs two checks. Unsorted clips must not be rearranged by reading.
 main.clips=[makeClip(b,150,30,{len:90,offset:1}),makeClip(a,0,30,{len:150,offset:32})]
 const original=structuredClone(p)
 const pass=new EditorialPass('精剪',{frames:true,script:true}),report=()=>pass.report(p)
 assert(!pass.accessible(p,[a.id]))
 assert(pass.accessible(p,[a.id,b.id]))
 assert.deepEqual(report().next,{tool:'zx_script',args:{offset:0}})
 const script=(offset:number,to?:number)=>pass.remember(p,'script',{}, {offset,text:p.brief!.slice(offset,to)})
 script(4);script(0,2)
 assert.deepEqual(report().next,{tool:'zx_script',args:{offset:2}})
 script(2,4)
 assert.deepEqual(report().next,{tool:'zx_contact',args:{asset:a.id,offset:30}})
 pass.remember(p,'contact',{asset:a.id},{preview,from:0,to:30})
 pass.remember(p,'frame',{asset:a.id,seconds:37},preview) // exclusive source out point
 assert.equal(report().remainingSources,2)
 pass.remember(p,'contact',{asset:a.id},{preview,from:30,to:60})
 assert.deepEqual(report().sources,[{asset:b.id,offset:0}])
 pass.remember(p,'contact',{samples:[]},{preview,samples:[{asset:b.id,seconds:1}]})
 assert.equal(report().next?.tool,'zx_audit')
 assert.throws(()=>pass.check(p,undefined),/zx_audit/)
 pass.assess(p,new Map())
 const rows=pass.sheet(p)
 assert.deepEqual(rows.map(q=>[q.start,q.until,q.from,q.to]),[[0,75,32,34.5],[75,150,34.5,37],[150,240,1,4]])
 assert.deepEqual(inspected(rows,new Set([75,150,240])),{total:3,shown:2,first:0})
 assert.deepEqual(report().next,{tool:'zx_screen',args:{project:p.id,sequence:s.id,revision:p.revision,overview:true,offset:0}})
 const samples=rows.map(q=>q.sample)
 pass.remember(p,'screen',{}, {samples,revision:p.revision})
 pass.remember(p,'screen',{}, {samples,preview,revision:p.revision-1})
 assert.equal(report().shown,0,'只有本版真实返回的合成画面计入取样')
 pass.remember(p,'frame',{frame:0},preview)
 assert.deepEqual(report().next?.args,{project:p.id,sequence:s.id,revision:p.revision,overview:true,offset:1})
 pass.remember(p,'screen',{}, {samples:samples.slice(1),preview,revision:p.revision})
 assert(report().ready)
 assert(pass.check(p,undefined).some(n=>n.includes('3/3')))
 assert.deepEqual(p,original)
 p.revision++
 assert.equal(report().shown,0)
 assert.equal(report().remainingSources,0)
 assert.equal(report().next?.tool,'zx_audit')
 assert(!report().audited)
 p.brief='新剧本';p.revision++
 assert.deepEqual(report().next,{tool:'zx_script',args:{offset:0}})
}

{
 const {p,s,a,main}=scene()
 main.clips=[makeClip(a,0,30,{len:60}),makeClip(a,60,30,{offset:1,len:60,scale:1.3}),makeClip(a,120,30,{offset:1,len:60})]
 const pass=new EditorialPass('不要动作重播',{frames:true})
 pass.remember(p,'frame',{asset:a.id,seconds:1.25},preview)
 pass.assess(p,new Map())
 const screen=(samples:number[])=>pass.remember(p,'screen',{}, {preview,samples,revision:p.revision})
 const reason='F60 回看第一处落点，F120 对照第二处动作。'
 const report=()=>pass.report(p)
 assert.deepEqual(report().flags.filter(f=>f.blocking).map(f=>f.frame),[60,120])
 assert.deepEqual(report().next?.args,{project:p.id,sequence:s.id,revision:p.revision,center:60})
 screen([10,60,120])
 assert.equal(report().shown,3)
 assert.throws(()=>pass.check(p,reason),/zx_screen/,'概览不能替代疑点前后帧')
 screen([59,61,119,121])
 assert.equal(report().next,null)
 assert(!report().ready)
 assert.throws(()=>pass.check(p,undefined),/keepRisk/)
 assert.throws(()=>pass.check(p,reason.replace('F60','F600')),/keepRisk/)
 assert.throws(()=>pass.check(p,'F60 F120'),/keepRisk/)
 assert.throws(()=>pass.check(p,reason+'。'.repeat(1600)),/keepRisk/)
 assert(pass.check(p,reason).some(line=>line.includes(reason)))
 main.clips[1].offset=2;main.clips[2].offset=4;p.revision++
 assert.equal(report().flags.length,0)
 assert.equal(report().remainingSources,1,'换用原片上未经检查的区段应重新取样')
 assert.throws(()=>pass.check(p,reason),/zx_contact/)
 const quiet=new EditorialPass('保留原声',{frames:false})
 quiet.assess(p,new Map())
 assert(quiet.report(p).ready)
}

{
 const {p,a,main}=scene()
 main.clips=[makeClip(a,0,30,{len:120,offset:1})]
 const pass=new EditorialPass('精剪',{frames:true})
 pass.remember(p,'contact',{asset:a.id},{preview,from:0,to:30})
 pass.assess(p,new Map())
 assert(pass.report(p).audited)
 pass.retain(a.id,{from:0,hz:6,bars:[2],centers:[.5],tone:new Uint8Array(30),texture:new Int8Array(0)})
 assert(!pass.report(p).audited,'补看原片后须重新审核')
 pass.assess(p,new Map())
 assert(pass.report(p).flags.some(f=>f.code==='bar'&&f.frame===30&&!f.blocking))
 assert.equal(pass.sheet(p)[0].sample,30)
 pass.remember(p,'screen',{}, {preview,samples:[29,30,31],revision:p.revision})
 assert(pass.report(p).ready)
}

{
 const {p,s,a,b,bg,main,audio,bed,titles}=scene()
 // Voice is detached and retimed. Muted cutaways, score and trimmed words cannot generate dialogue.
 main.clips=[makeClip(b,0,30,{len:180,muted:true})]
 audio.clips=[makeClip(a,30,30,{type:'audio',offset:5,len:90,speed:2})]
 const doc=new Map([
   [a.id,[word(3,4,'已剪掉。'),word(6,6.6,'保护'),word(6.6,7,'原声。'),word(9,10,'新的回答。'),word(11,12,'已剪掉。')]],
   [b.id,[word(2,3,'补镜对白')]],
   [bg.id,[word(1,2,'配乐歌词')]]
 ])
 bed.clips=[makeClip(bg,0,30,{len:180})]
 const cues=spokenCues(s,doc)
 assert.deepEqual(cues.map(q=>[q.source,q.frame,q.stop,q.text]),[[a.id,45,60,'保护原声。'],[a.id,90,105,'新的回答。']])
 titles.clips=[makeClip(undefined,0,30,{text:'场景名',len:36}),makeClip(undefined,40,30,{text:'隐藏旧字幕',len:24,hidden:true,caption:true})]
 const origin=structuredClone(p)
 const d=dialogueCaptions(p,doc,{op:'dialogue'})
 assert.equal(d.summary.lines,2)
 assert.equal(d.summary.missingCount,0)
 assert.deepEqual(p,origin)
 const next=apply(p,d.ops,'原声字幕','测试').p
 const lane=active(next).tracks[0]
 assert.equal(lane.type,'text')
 assert.deepEqual(lane.clips.map(c=>[c.start,c.text,c.caption]),[[45,'保护原声。',true],[90,'新的回答。',true]])
 assert(lane.clips.every(c=>c.cues?.length&&c.cues.every(q=>q.at>=0&&q.end<=c.len)))
 assert(end(lane.clips[0])<=lane.clips[1].start)
 assert.throws(()=>dialogueCaptions(next,doc,{op:'dialogue'}),/已有对白字幕/)
 assert.throws(()=>dialogueCaptions(p,doc,{op:'dialogue',caption:true}),/额外参数/)
 assert.throws(()=>dialogueCaptions(p,new Map(),{op:'dialogue'}),/词时间/)
 const rows=storyRows(active(next),cues,[risk('sync',100)])
 assert.deepEqual(rows.map(r=>r.captions),[['保护原声。'],['新的回答。']])
 assert.deepEqual(rows.map(r=>r.speech.map(q=>q.text)),[['保护原声。'],['新的回答。']])
 assert.deepEqual(rows[1].risks,['sync'])
 assert.equal(rows[1].sample,100)
 bed.clips=[]
 assert.equal(scorePlan(p,bg,{op:'score'}).summary.ducked,0)
 const plan=scorePlan(p,bg,{op:'score',start:30,end:150},doc)
 assert.equal(plan.summary.ducked,2)
 const scored=active(apply(p,plan.ops,'配乐','测试').p)
 assert.deepEqual(scored.tracks.at(-1)!.clips[0].keys.filter(k=>k.db===-24).map(k=>k.f),[15,30,60,75])
 bed.mix={...mix0,role:'music',duck:10}
 assert.equal(scorePlan(p,bg,{op:'score'},doc).summary.ducked,2,'没有人声总线时仍按原声词时间避让')
 audio.mix={...mix0,role:'voice'}
 assert.equal(scorePlan(p,bg,{op:'score'},doc).summary.ducked,0,'人声总线已经避让，不再重复衰减')
 audio.muted=true
 assert.throws(()=>dialogueCaptions(p,doc,{op:'dialogue'}),/词时间/)
 assert.equal(spokenCues(s,doc).length,0)
 assert.equal(scorePlan(p,bg,{op:'score'},doc).summary.ducked,0)
}

{
 const {p,s,a,b,main}=scene()
 main.clips=[makeClip(a,0,30,{len:30}),makeClip(a,30,30,{offset:1,len:30}),makeClip(b,60,30,{len:60})]
 const doc=new Map([[a.id,[word(.5,.9,'同一'),word(1.1,1.5,'句话。')]]])
 const result=dialogueCaptions(p,doc,{op:'dialogue'})
 assert.deepEqual(result.summary.withoutWords,[b.id])
 assert.equal(result.summary.lines,1)
 assert.equal(result.ops.at(-1)!.text,'同一句话。')
 const part=makeClip(b,0,s.fps,{type:'audio',len:60})
 mainTrack(s,'audio').clips=[part]
 doc.set(b.id,[word(.5,1.5,'另一人同时说话。')])
 assert.throws(()=>dialogueCaptions(p,doc,{op:'dialogue'}),/同时说话|叠音/)
}

{
 const {p,s,a,main}=scene()
 p.brief='我们先走进市场。后来找到了答案。'
 main.clips=[makeClip(a,0,30,{len:90})]
 const words=new Map([[a.id,[word(0,1,'后来找到了答案。'),word(1,2,'我们先走进市场。')]]])
 const cues=spokenCues(s,words)
 assert.equal(orderFlags(p.brief,cues)[0].frame,30)
 assert.deepEqual(orderFlags(p.brief+p.brief,cues),[],'重复台词不能用作唯一顺序证据')
 for(const [prompt,script,expected] of [['按剧本剪',true,true],['不要看剧本',true,false],['精剪',false,false]] as const){
   const pass=new EditorialPass(prompt,{frames:false,script})
   if(expected)pass.remember(p,'script',{}, {offset:0,text:p.brief})
   pass.assess(p,words)
   assert.equal(pass.report(p).flags.some(f=>f.code==='storyOrder'),expected,prompt)
   assert(pass.report(p).ready)
 }
}

for(const [duration,offset] of [[30.001,30],[30.0005,30],[30,29.99]]){
 const {p,a,main}=scene()
 a.duration=duration
 main.clips=[makeClip(a,0,30,{len:1,offset})]
 const pass=new EditorialPass('复查尾帧',{frames:true})
 const page=pass.report(p).sources[0]
 assert(page&&page.offset>=0&&page.offset<duration)
 pass.remember(p,'contact',{asset:a.id},{preview,from:page.offset,to:Math.min(duration,page.offset+30)})
 assert.equal(pass.report(p).remainingSources,0,'尾帧应能通过建议的联系表页完成检查')
}

{
 const {s,a,b,main,audio}=scene()
 main.clips=Array.from({length:4},(_,i)=>makeClip(b,60*i,30,{len:60,muted:true}))
 audio.clips=[makeClip(a,0,30,{type:'audio',offset:2,speed:2,len:240})]
 const doc=new Map([[a.id,[
   word(2,5.6,'走出城门'),word(5.6,6.4,'再'),word(6.4,10,'看集市'),
   word(10,12,'New'),word(12,14,'York'),word(14,18,'到了。')
 ]]])
 const cues=spokenCues(s,doc)
 assert.equal(cues.length,1)
 const rows=storyRows(s,cues)
 assert.deepEqual(rows.map(r=>r.speech.map(q=>[q.frame,q.stop,q.text])),
  [[[0,54,'走出城门']],[[60,120,'再看集市']],[[120,180,'New York']],[[180,240,'到了。']]])
 assert.equal(cues[0].text,'走出城门再看集市New York到了。','剧本比对保留完整原话')
 assert(rows.every(r=>r.speech.every(q=>q.source===a.id&&!('parts' in q))))
 main.clips=[makeClip(b,0,30,{len:240,muted:true})]
 assert.deepEqual(storyRows(s,cues).map(r=>r.speech[0].text),['走出城门再看集市','New York到了。'])
 const single=spokenCues(s,new Map([[a.id,[word(2,4,'句子。')]]]))
 assert.deepEqual(storyRows(s,single)[0].speech,[{frame:0,stop:30,text:'句子。',source:a.id}])
}

{
 const flags=mergeFlags([risk('replay',4),risk('split',9)],[risk('replay',4)])
 assert.equal(flags.length,2)
 assert.deepEqual(editorialFlags(flags,'左右分屏对比，动作重播').map(f=>f.blocking),[false,false])
 assert.deepEqual(editorialFlags(flags,'不要分屏，禁止动作重播').map(f=>f.blocking),[true,true])
 for(const task of ['动作重播','最后加精彩慢动作回放','射门瞬间回放','进球重复播放两次','Add an instant replay']){
   assert.deepEqual(editorialFlags(flags,task).map(f=>f.blocking),[false,true],task)
 }
 for(const task of ['剪完回放检查','保留过程回放','删除重播','去掉精彩回放','不要再重复播放两次','检查动作重播','剪辑回放','review the instant replay','replay']){
   assert.deepEqual(editorialFlags(flags,task).map(f=>f.blocking),[true,true],task)
 }
 assert(flags.every(f=>f.blocking))
}
console.log('精剪闭环通过 · 原片范围、剧本权限与顺序、焦点复查、重复动作、保留说明、原声词时间字幕及配乐避让')
