import assert from 'node:assert/strict'
import {type Asset,type Clip,type JobSpec,project,active,makeClip,track,end,seqClone,uid,newKey,audition} from '../core/model'
import {validate} from '../core/edit'
import {audit} from '../core/quality'
import {createCaptions} from '../desktop/speech'
import {Job} from '../desktop/jobs'
import {chosenCaptions} from '../agent/captions'
import {reviewRounds,reviewScope,transferScope} from '../agent/review-guard'
import {checkNew} from '../agent/director'
import {patchPicture} from '../agent/repair'
const job=new Job('agent','校核',()=>{})
const p=project('对白避让'),s=active(p)
const caps=s.tracks[0],titles=track('text','下三分之一')
s.tracks.unshift(titles)
const cap=(start:number,extra:Partial<Clip>={})=>makeClip(undefined,start,30,{len:60,text:'我看见了三只白鸽',caption:true,...extra})
const batch:JobSpec={mode:'repair',prompt:'修复字幕',ids:[]}
const first=cap(0,{cues:[{from:0,to:1,at:0,end:8},{from:1,to:8,at:9,end:59}]})
const second=cap(60),third=cap(120,{y:1.09})
caps.clips.push(first,second,third)
titles.clips.push(makeClip(undefined,0,30,{text:'第五节　重逢',len:120,y:.86}))
const x=audit(p,s)
assert.equal(x.issues.filter(q=>q.fix==='clearText').length,2)
assert.equal(x.issues.filter(q=>q.fix==='safe').length,1)
assert.equal(audit(p,s,60,120).issues.filter(q=>q.fix==='clearText').length,1)
const attempt=(spec:Partial<JobSpec>={},src=s)=>{
 const g={...batch,...spec},copy=seqClone(src,'复检'),notes:string[]=[]
 const before=structuredClone(copy)
 const ids=reviewScope(src,copy,g)
 const report=checkNew(p,copy,notes,job,g,ids)
 validate(audition(p,copy))
 return {before,report,notes,copy,lines:copy.tracks[1].clips,ids}
}
const all=attempt()
assert.equal(all.report.issues.filter(q=>q.fix).length,0)
assert(all.lines[0].y<.84&&all.lines[0].y===all.lines[1].y)
assert.equal(all.lines[0].len,60)
assert.deepEqual(all.lines[0].cues,first.cues)
assert.deepEqual(all.before.tracks[0],all.copy.tracks[0])
assert.equal(first.y,.87)
for(const opt of [{repairs:0},{prompt:'只检查，请不要修复'},{prompt:'仅标记'},{prompt:'别修字幕'},{prompt:'保持字幕位置'},{range:[181,211] as [number,number]},{selected:['不存在']}]){
 const r=attempt(opt);assert.deepEqual(r.before,r.copy)
}
assert.equal(reviewRounds({...batch,prompt:'修复「不要修」'}),2)
const r=attempt({selected:[second.id],range:[30,175]})
assert.deepEqual(r.lines[0],r.before.tracks[1].clips[0])
assert(r.lines[1].y!==second.y);assert.equal(r.lines[2].y,third.y)
const remapped=seqClone(r.copy,'另存')
assert.deepEqual([...transferScope(r.copy,remapped,r.ids)!],[remapped.tracks[1].clips[1].id])
assert.equal(chosenCaptions(s,remapped,{...batch,range:[59,120]}).length,1)
for(const option of ['lock','lane','group','key','mark','matte','hidden']){
 const src=structuredClone(s)
 const t=src.tracks[1],c=t.clips[0]
 if(option==='lock')c.locked=true
 if(option==='lane')t.locked=true
 if(option==='group')c.group=uid()
 if(option==='key')c.keys=[newKey(c,0)]
 if(option==='mark')src.marks=[{frame:40,id:uid(),text:'保留位置',kind:'note'}]
 if(option==='matte')src.tracks[2].matte={source:t.id,mode:'alpha'}
 if(option==='hidden')t.hidden=true
 const v=attempt({selected:[c.id]},src)
 assert.deepEqual(v.before,v.copy)
}
const quick=structuredClone(s)
quick.tracks[0].clips[0].y=.5
quick.tracks[1].clips=[cap(1,{len:7}),cap(45,{len:9}),cap(70,{len:5,cues:[{from:0,to:1,at:0,end:4}]})]
quick.marks.push({frame:55,id:uid(),text:'停',kind:'note'})
const q=attempt({},quick)
assert.equal(q.lines[0].len,20);assert.equal(q.lines[1].len,9);assert.equal(q.lines[2].len,5)
const file={id:uid(),name:'虚拟输入',kind:'video',duration:6,audio:true} as Asset
const src=project('只修一段'),cut=active(src)
src.media=[file]
const c1=makeClip(file,0,30,{len:60}),c2=makeClip(file,61,30,{len:60})
cut.tracks[2].clips=[c1,c2]
const patch=()=>patchPicture(src,cut,[{name:'画面空档',f:60,end:61,kind:'warn',detail:'一帧'}],[],new Set([c1.id]))
assert.equal(patch(),0)
const words=[{t:'一',s:.2,e:.5},{t:'二',s:1,e:1.36},{t:'三',s:1.4,e:1.9}]
const t=createCaptions(cut,new Map([[file.id,{language:'zh',words,lines:[]}]]),[c1.id],[28,42])
assert.equal(t.clips.length,1);assert.equal(t.clips[0].text,'二');assert(end(t.clips[0])<=42)
console.log('字幕复审通过，跨轨避让、受限返工、时码与逐词提示、原位保护、修订版 ID、选段、画面补丁和语音区间')
