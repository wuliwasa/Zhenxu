import assert from 'node:assert/strict'
import {project,active,uid,makeClip,end,mainTrack,lengthOf,track,type Sequence,type Clip,type JobSpec,type Asset} from '../core/model'
import {selectionProof} from '../agent/selection-proof'
import {parseGoal} from '../agent/intents'
import {layerOptions} from '../agent/layer-plan'
import {repairLimit} from '../agent/repair'
import {directorTask,readingTask} from '../core/editorial-guides'
import {checkNew} from '../agent/director'
import {audit} from '../core/quality'
import {capLines} from '../core/caption'
import {reviewShots,chooseShots} from '../core/shot-review'
import {boardPage} from '../desktop/screen'
import {unpackReview,compareAccepted,allowedSource} from '../agent/film-check'
import {tryRoll,trySingle,faceBreaks} from '../agent/roll-review'
import {newKey} from '../core/model'
import {Job} from '../desktop/jobs'
import {sendScope,covers} from '../desktop/trust'
import {validate} from '../core/edit'
const p=project('一段街头探访',1920,1080,24),s=active(p)
const c=(a:number,l:number,t:string,x=.5)=>makeClip(undefined,a,24,{text:t,len:l,caption:true,x})
const lines=[c(10,58,'旧书里的《西城小记》'),c(68,32,'怎么记？'),c(100,35,'七个字'),c(140,40,'咱们先看',.625),
 c(180,55,'旧城的水井',.633),c(235,54,'都在哪里？',.633),c(310,45,'五十年后',.644),c(355,47,'还能找到吗？',.644),
 c(430,56,'现在到了街口'),c(486,27,'桥呢？'),c(515,41,'再往前走'),c(560,31,'下次见！')]
lines[0].cues=[{from:0,to:2,at:2,end:18}]
lines[1].cues=[{from:0,to:2,at:3,end:15}]
s.tracks[0].clips=lines
const j=new Job('agent','字幕复核',()=>{})
const goal:JobSpec={ids:[],mode:'repair',prompt:'精剪复审',repairs:2}
const refine=(base:Sequence,scope:Partial<JobSpec>={},ids?:Set<string>)=>{
 const seq=structuredClone(base),notes:string[]=[]
 const report=checkNew(p,seq,notes,j,{...goal,...scope},ids)
 return {seq,caps:seq.tracks[0].clips,notes,report}
}
const raw=audit(p),out=refine(s)
assert(raw.issues.some(x=>x.name==='半句单独出现'))
assert.equal(raw.issues.filter(x=>x.name==='连续字幕左右微移').length,1)
assert.equal(raw.issues.filter(x=>x.name==='字幕瞬间消失').length,1)
assert.equal(out.caps[0].text,'旧书里的《西城小记》怎么记？')
assert.equal(out.caps[0].len,90)
assert.equal(out.caps[0].cues?.[1].from,lines[0].text!.length)
assert.equal(out.caps[0].cues?.[1].at,61)
assert.equal(out.caps[1].text,'七个字')
assert.equal(out.caps.find(x=>x.text==='桥呢？')?.len,29)
assert.equal(out.caps.at(-2)?.len,41)
assert.equal(out.caps.map(c=>c.text).join(''),lines.map(c=>c.text).join(''))
assert(out.caps.filter(c=>c.start>=140&&c.start<400).every(c=>c.x===.644))
assert.equal(lengthOf(s),lengthOf(out.seq))
assert.equal(out.report.issues.filter(x=>x.fix).length,0)
assert.deepEqual(refine(out.seq).seq,out.seq)
for(const scope of [{repairs:0},{mode:'audit' as const},{mode:'edit' as const},{prompt:'只检查'},{prompt:'保持字幕不动'},{range:[180,240] as [number,number]}])assert.deepEqual(refine(s,scope).seq,s)
assert.deepEqual(refine(s,{},new Set([lines[1].id])).seq,s)
assert.deepEqual(refine(s,{prompt:'保留时码'}).caps.map(x=>x.len),lines.map(x=>x.len))
for(const kind of ['locked','group','title','matte','mark','key','speaker','stop','boundary']){
 const base=structuredClone(s),t=base.tracks[0]
 t.clips=t.clips.slice(0,2)
 if(kind==='locked')t.clips[1].locked=true
 if(kind==='group')t.clips[0].group=uid()
 if(kind==='title')t.clips[1].caption=false
 if(kind==='matte')base.tracks[1].matte={source:t.id,mode:'alpha'}
 if(kind==='mark')base.marks.push({frame:68,id:uid(),text:'不要动',kind:'note'})
 if(kind==='key')t.clips[1].typeTime={offset:0,duration:32}
 if(kind==='speaker')t.clips[1].text='乙：怎么记？'
 if(kind==='stop')t.clips[0].text='你也看了这本书？'
 if(kind==='boundary')base.tracks[2].clips=[makeClip(undefined,68,24,{type:'video',len:33})]
 assert.deepEqual(refine(base).seq,base,kind)
}
const words=['今天我们','沿着','这条街，','看到','三十','座','桥。','桥呢？'].map((t,i)=>({s:i*.38,e:i*.38+.34,t}))
const result=capLines(words,13,4.5,true)
assert.equal(result.map(x=>x.t).join(''),words.map(x=>x.t).join(''))
assert.equal(result[0].t,'今天我们沿着这条街，')
assert.equal(result.at(-1)?.t,'桥呢？')
assert.deepEqual(result.flatMap(x=>x.parts),words)
const box:[number,number,number,number,number]=[.44,.24,.13,.18,.94]
const face=(missing:number[])=>Array.from({length:9},(_,i)=>({f:i*4,boxes:missing.includes(i)?[]:[box]}))
assert.equal(faceBreaks(lines[0],24,face([4]))[0].f,26)
assert.equal(faceBreaks(lines[0],24,face([0,1])).length,0)
assert.equal(faceBreaks(lines[0],24,face([])).length,0)
const a={id:uid(),name:'A',kind:'video',path:'X:/a',hash:'a'.repeat(64),duration:48,w:1920,h:1080,fps:24,audio:true,acodec:'aac',codec:'h264',rate:48000,size:3400,stamp:1} as Asset
const b={...a,id:uid(),name:'B',path:'X:/b',hash:'b'.repeat(64)}
p.media=[a,b]
const video=mainTrack(s,'video'),voice=mainTrack(s,'audio')
const orig=makeClip(a,0,24,{len:130,speed:41/130,muted:true})
video.clips.push(orig,makeClip(b,130,24,{len:160,offset:2,muted:true}))
voice.clips.push(makeClip(a,0,24,{len:130,type:'audio',audioOnly:true}))
const timing=audit(p).issues
assert(timing.some(i=>i.name==='同源声画变速不同'))
assert(timing.some(i=>i.name==='大幅慢放待看'))
const shots=reviewShots(s,timing)
assert.equal(shots.length,2)
assert(shots[0].lines.some(q=>q.text==='怎么记？'))
assert.equal(chooseShots(shots,1)[0].id,orig.id)
assert.equal(boardPage(s,shots,{limit:1}).next,1)
assert.deepEqual(boardPage(s,shots,{center:130}).samples,[126,127,128,129,130,131,132,133,134])
assert.throws(()=>boardPage(s,shots,{center:-1}))
assert.throws(()=>boardPage(s,shots,{limit:50}))
assert.equal(boardPage(s,shots,{pictures:false}).samples.length,0)
orig.speed=1
const before=structuredClone(s),trial=tryRoll(p,s,goal,orig.id,127)!
assert(trial);assert.equal(trial.start,126);assert.equal(trial.until,130)
assert.equal(trial.overlay.asset,b.id);assert(trial.overlay.muted);assert.deepEqual(before,s)
assert.deepEqual(trial.trial.tracks.find(t=>t.id===voice.id),voice)
assert.equal(lengthOf(trial.trial),lengthOf(s))
for(const opt of [{mode:'audit' as const},{repairs:0},{readingOnly:true},{prompt:'只修字幕'},{range:[0,130] as [number,number]}])assert.equal(tryRoll(p,s,{...goal,...opt},orig.id,127),undefined)
assert(!tryRoll(p,s,goal,orig.id,42))
assert(!tryRoll(p,s,goal,orig.id,127,new Set([orig.id])))
assert(!tryRoll(p,s,goal,orig.id,127,new Set([video.clips[1].id])))
video.locked=true;assert(!tryRoll(p,s,goal,orig.id,127));video.locked=false
const cases=[{row:shots[0],sample:[1,65,127],text:'样例'}]
const issue={shot:1,tile:3,type:'遮挡',certain:true,evidence:'右侧头部被柱子遮挡'}
const parsed=unpackReview(cases,{issues:[issue]},'合成')
assert.equal(parsed[0].q.f,127);assert(parsed[0].predict)
assert.equal(unpackReview(cases,{issues:[issue]},'转写').length,0)
assert.throws(()=>unpackReview(cases,{issues:[{...issue,tile:4}]},'合成'))
assert.throws(()=>unpackReview(cases,{issues:[{...issue,shot:0}]},'合成'))
const verdict={better:'乙',evidence:'无遮挡且桥柱保持连续',clear:true,continuous:true}
assert(compareAccepted(verdict,'乙'))
for(const patch of [{clear:false},{continuous:false},{better:'甲'},{evidence:''},{better:'相当'}])assert(!compareAccepted({...verdict,...patch},'乙'))
const spec={...goal,mode:'mix' as const,useCloud:true,ids:[a.id],sendVision:true,reviewSource:true}
assert.equal(allowedSource(orig,p,spec),a)
assert(!allowedSource(video.clips[1],p,spec))
assert(!allowedSource(orig,p,{...spec,reviewSource:false}))
const remote={model:'user-model',url:'https://example.invalid'}
const check=(x:boolean)=>sendScope(p,1,remote,{...spec,reviewSource:x},10)
assert(!covers(check(false),check(true)))
assert(covers(check(true),check(false)))
const clipsForRank=[a,b].map((m,i)=>({a:m.id,start:1,end:i===0?6:3,point:2,motion:.5,sig:'',score:1,line:''}))
const localProof=selectionProof(clipsForRank,[a,b],4,false)
assert.deepEqual([...localProof.values()].map(xs=>xs.length),[3,1])
assert(localProof.get(clipsForRank[0])!.every((t,i,xs)=>t>1&&t<6&&(!i||xs[i-1]<t)))
assert.equal([...selectionProof(clipsForRank,[a,b],1,false).values()].flat().length,1)
assert.deepEqual([...selectionProof(clipsForRank,[a,b],12,true).values()],[[2],[2]])
assert.equal(parseGoal({...goal,mode:'auto',prompt:directorTask},s).mode,'repair')
const only=parseGoal({...goal,mode:'auto',prompt:readingTask},s)
assert.equal(only.mode,'repair');assert.equal(only.readingOnly,true)
assert.equal(repairLimit(only,true),0)
assert(!layerOptions('分层精剪，动作漫剧，突出转折').panel)
assert(layerOptions('动作漫剧，斜切分屏').panel)
assert(!layerOptions('不要分屏，特写').panel)
const paired=structuredClone(s),both=track('video','对照')
const side=makeClip(b,8,24,{len:48,muted:true,mask:{shape:'rect',x:.27,y:.5,w:.54,h:1,inverse:false}})
both.clips.push(side);paired.tracks.unshift(both)
assert(audit(p,paired).issues.some(x=>x.name==='并排画面待确认'&&x.f===31))
assert(!audit(p,paired,60,121).issues.some(x=>x.name==='并排画面待确认'))
const singleGoal:JobSpec={...goal,mode:'repair',prompt:'精剪复审',repairs:2}
side.keys=[newKey(side,0),newKey(side,47)]
side.keys[1].x=.49
assert(audit(p,paired).issues.some(x=>x.name==='并排画面待确认'&&x.f===31))
const preview=trySingle(p,paired,singleGoal,orig.id,31)
assert(preview)
assert(!side.hidden&&preview.trial.tracks[0].clips[0].hidden)
assert.deepEqual(preview.trial.tracks.slice(1),paired.tracks.slice(1))
assert(!trySingle(p,paired,singleGoal,orig.id,31,new Set([orig.id])))
assert(!trySingle(p,paired,{...singleGoal,prompt:'精剪复审，保留分屏比较'},orig.id,31))
assert(!trySingle(p,paired,{...singleGoal,useCloud:true},orig.id,31))
side.locked=true;assert(!trySingle(p,paired,singleGoal,orig.id,31));side.locked=false
side.muted=false;assert(!trySingle(p,paired,singleGoal,orig.id,31));side.muted=true
side.keys[1].x=.98
assert(!audit(p,paired).issues.some(x=>x.name==='并排画面待确认'))
side.keys=[]
side.mask.shape='none'
assert(!audit(p,paired).issues.some(x=>x.name==='并排画面待确认'))
const turns=structuredClone(s),sound=mainTrack(turns,'audio')
sound.clips[0].len=68
assert.equal(refine(turns).caps[0].text,lines[0].text)
console.log('字幕高亮与语义、选区和锁定、慢放与遮挡、合成帧分页、剪口补画、审片证据与复审授权通过')
