import {sample} from './util'
import {peaks,beatPlan,beatOptions,selectBeats} from '../core/rhythm'
import {measureRhythm} from '../desktop/rhythm'
import {active,makeClip,mainTrack,project,uid,lengthOf,end,frameAt} from '../core/model'
import {apply} from '../core/edit'
import {Job,Jobs} from '../desktop/jobs'
import {Media} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {runAgent} from '../agent/director'
import assert from 'node:assert/strict'
async function main(){
 const values=new Float32Array(2000)
 for(let i=0;i<values.length;i++)values[i]=i%50===0?5:i%50===25?1:.05
 const measured=peaks(values);assert.equal(measured.bpm,120)
 assert.equal(peaks(new Float32Array(500)).hits.length,0)
 const list=await sample(),a=list[0],b=list[3],p=project('节奏',640,360,30)
 assert(b.audio);p.media=list
 const s=active(p),t=mainTrack(s,'video')
 const guide=makeClip(b,0,30,{len:Math.min(150,Math.floor(b.duration*30))})
 mainTrack(s,'audio').clips.push(guide)
 const r=await measureRhythm(b,guide,s.fps,new AbortController().signal,()=>{})
 console.log('从已有对白音频测得起音候选',r.hits.length,'静态数值阵列周期',measured.bpm)
 assert(r.hits.length>8);assert.equal(r.bpm,0)
 t.clips=[makeClip(a,0,30,{offset:.4,len:34}),makeClip(a,34,30,{offset:3,len:40}),makeClip(a,74,30,{offset:5,len:40})]
 const pulses=selectBeats(measured,guide,s.fps,{...beatOptions,gate:70})
 const plan=beatPlan(p,s,pulses,beatOptions,guide.id)
 console.log(plan)
 assert.equal(plan.changes.length,2)
 assert(beatPlan(p,s,pulses,beatOptions,guide.id,undefined,true).changes.length===0)
 const next=active(apply(p,plan.changes).p),out=mainTrack(next,'video')
 assert.equal(lengthOf(s),lengthOf(next))
 assert.equal(end(out.clips[0]),30);assert.equal(out.clips[1].start,30);assert.equal(end(out.clips[1]),75)
 for(let i=0;i<3;i++)assert(Math.abs(frameAt(t.clips[i],45,s.fps)-frameAt(out.clips[i],45,s.fps))<.0001)
 assert.deepEqual(mainTrack(next,'audio').clips[0],guide)
 t.clips[1].locked=true
 assert.equal(beatPlan(p,s,pulses,beatOptions,guide.id).matched,0)
 const repo=new Projects(()=>{}),media=new Media(repo,new Jobs(()=>{}),()=>{})
 await repo.create({name:'音频卡点 '+uid(),w:640,h:360,fps:30})
 const pr=()=>repo.require()
 await repo.edit([{op:'import',media:list}],'原素材',pr().revision)
 const job=new Job('agent','卡点',()=>{})
 const result=await runAgent(repo,media,{mode:'auto',prompt:'按声音卡点混剪成5秒，不要字幕',ids:[a.id,list[1].id,list[2].id,b.id],useAI:false},{maxFrames:8,language:'auto'},job)
 assert(active(pr()).marks.length>3)
 assert.equal(active(pr()).tracks.at(-1)?.clips[0].asset,b.id)
 assert.equal(lengthOf(active(pr())),150)
 console.log(result.notes)
}
main().catch(e=>{console.error(e);process.exitCode=1})
