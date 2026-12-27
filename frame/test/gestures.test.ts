import assert from 'node:assert/strict'
import {project,active,seqClone,mainTrack,makeClip,track,type Task,uid} from '../core/model'
import {committedGestures,recordedGestures,taskStep,reading,editorAgent,trackRole} from '../core/gestures'
import type {EditFrame,ReviewStep} from '../core/journal'

const p=project('界面事件',1280,720,30)
const s=active(p),sub=mainTrack(s,'text'),video=mainTrack(s,'video')
const c=makeClip(undefined,0,30,{len:40,text:'第一句',caption:true})
sub.clips.push(c)
video.clips.push(makeClip(undefined,0,30,{type:'video',len:68,asset:'sample'}))
const after=(external=true)=>({...structuredClone(p),by:external?'外部 87af01':'剪辑助手',revision:p.revision+1})
assert(editorAgent('外部 87af01')&&!editorAgent('外部')&&!editorAgent('本机')&&!editorAgent('剪辑助手 预演'))
assert.deepEqual(committedGestures(p,p),[])
const copy=after()
const s2=seqClone(s,'分层版')
copy.sequences.push(s2);copy.active=s2.id
assert.deepEqual(committedGestures(p,copy).map(x=>x.title),['建立时间线'])
const v=track('video','局部特写'),a=track('audio','配乐')
v.clips.push({...video.clips[0],id:uid(),len:20,start:5,muted:true})
a.clips.push({...video.clips[0],id:uid(),type:'audio',len:12,start:26})
s2.tracks.splice(1,0,v);s2.tracks.push(a)
const ops=committedGestures(p,copy)
assert.deepEqual(ops.map(x=>x.role),['insert','music'])
assert(ops[0].clip===v.clips[0].id&&ops[0].source==='media'&&ops[1].source==='music')
assert.equal(trackRole(v,video.id,{...v.clips[0],adjustment:true}),'effects')
assert.deepEqual(committedGestures(p,{...copy,by:'本机'}),[])
assert.deepEqual(committedGestures(p,{...copy,id:uid()}),[])
assert.deepEqual(committedGestures(p,{...copy,revision:p.revision}),[])
const q=after(false),line=mainTrack(active(q),'text').clips[0],first=()=>committedGestures(p,q)[0]
line.start=6
assert.equal(first().title,'移动片段')
line.len-=6
assert.equal(first().edge,'left')
line.start=0
assert.equal(first().edge,'right')
line.len=40;line.text='第二句'
assert.equal(first().title,'改字')
mainTrack(active(q),'text').clips.length=0
assert.equal(first().title,'移除片段')
for(let i=0;i<1600;i++)mainTrack(active(q),'text').clips.push({...line,id:uid(),start:500+i*40})
assert(committedGestures(p,q).length<=72)
assert.equal(reading('frame','z')?.place,'media')
assert.equal(reading('frame')?.place,'preview')
assert.equal(reading('simulate')?.title,'仅预演')
for(const key of ['__proto__','constructor','edit','noise'])assert(!reading(key))
const job={kind:'agent',state:'running',detail:'拟音对齐画面落点'} as Task
assert.equal(taskStep(job)?.role,'audio')
for(const state of ['cancelled','error','paused','queued'] as const)assert(!taskStep({...job,state}))
assert(!taskStep({...job,kind:'export'}))
const item={kind:'draft',frame:12} as ReviewStep
const frame={tracks:[{type:'text',name:'字幕',clips:[{changed:true,start:2,id:'ty',len:18},{changed:false,start:20,id:'old',len:14}]}]} as EditFrame
assert.deepEqual(recordedGestures({...item,kind:'start'},frame),[])
assert.deepEqual(recordedGestures(item,frame).map(x=>[x.role,x.clip,x.title]),[['text','ty','预演']])
console.log('已验证事件来源、版本与工程隔离、复制、替换、移动与修剪、回看、任务中止、批量限流')
