import assert from 'node:assert/strict'
import {sample} from './util'
import {active,mainTrack,makeClip,project,lengthOf,uid,track} from '../core/model'
import {mixOf,mix0} from '../core/sound'
import {parseGoal,planEdit} from '../agent/cutter'
import {steps} from '../agent/scopes'
import {Projects} from '../desktop/projects'
import {Media} from '../desktop/media'
import {Jobs,Job} from '../desktop/jobs'
import {runAgent} from '../agent/director'
import {validate} from '../core/edit'

async function test(){
 const all=await sample(),p=project('多目标',640,360,30),s=active(p)
 const v=mainTrack(s,'video'),t=mainTrack(s,'text')
 for(let i=0;i<5;i++){
   v.clips.push(makeClip(all[0],i*60,30,{len:60,offset:i*2,name:'镜头'+(i+1)}))
   t.clips.push(makeClip(undefined,60*i,30,{len:50,caption:true,text:'字幕'+i}))
 }
 // The fixture contains pre-existing speech only, exercising mix roles without any music.
 const bed=s.tracks.find(t=>t.name==='配乐')!,voice=s.tracks.find(t=>t.type==='audio'&&t!==bed)!
 bed.clips.push(makeClip(all[3],0,30,{len:300}));bed.db=-5
 voice.clips.push(makeClip(all[3],0,30,{len:300}));voice.mix={...mix0,role:'voice'}
 p.media=all;validate(p)
 const make=async(prompt:string)=>{
   const specs=parseGoal({mode:'auto',prompt,ids:[],useAI:false},s)
   console.log(specs.mode,prompt,steps(prompt,s.fps).map(x=>[x.target.name,x.prompt]))
   assert.equal(specs.mode,'edit')
   const out=await planEdit(p,specs)
   validate({...p,sequences:[out.s],active:out.s.id})
   return {s:out.s,clips:mainTrack(out.s,'video').clips,notes:out.notes}
 }
 const one='第一镜淡入0.3秒，第三镜放大到125%，第二镜不要动，最后一个镜头淡出0.5秒，配乐压低6dB，人声轨提高2分贝，声像偏左25%。'
 const r=await make(one)
 console.log(r.notes)
 const clips=r.clips
 assert.deepEqual(clips.map(c=>[c.fadeIn,c.fadeOut,c.scale]),[[9,0,1],[0,0,1],[0,0,1.25],[0,0,1],[0,15,1]])
 assert.equal(r.s.tracks.find(t=>t.name===bed.name)?.db,-11)
 const mic=r.s.tracks.find(t=>t.name===voice.name)!
 assert.equal(mic.db,2);assert.equal(mic.mix?.pan,-.25)
 const simultaneous=await make('第二镜和第四镜黑白，第一镜加标题“第3镜，静音。不要动”，第三镜加轻微胶片颗粒，倒数第一镜旋转15度。')
 assert.deepEqual(simultaneous.clips.map(c=>c.saturation),[1,0,1,0,1])
 assert.equal(simultaneous.clips[2].effects?.[0].kind,'grain')
 assert.equal(simultaneous.clips[4].rotation,15)
 assert.equal(simultaneous.s.tracks[0].clips[0].text,'第3镜，静音。不要动')
 assert(simultaneous.clips.every(c=>!c.muted))
 const span=await make('第2至第4个镜头缩小20%，第1镜加黑白，第5镜提亮。')
 assert.deepEqual(span.clips.map(c=>c.scale),[1,.8,.8,.8,1])
 assert.equal(span.clips[4].brightness,1.16)
 const fade=await make('给第30帧至第75帧加黑白，给第3秒到第5秒的画面加暗角20%。')
 assert.equal(lengthOf(fade.s),300)
 assert.deepEqual(fade.clips.filter(c=>c.saturation===0).map(c=>[c.start,c.len]),[[30,30],[60,15]])
 assert.deepEqual(fade.clips.filter(c=>c.effects?.length).map(c=>[c.start,c.len]),[[90,30],[120,30]])
 for(const c of fade.clips)assert(Math.abs(c.start/30-c.offset)<1e-5)
 const cut=await make('剪掉第1秒到第2秒，剪掉第4秒到第5秒，最后一个镜头放大到130%。')
 assert.equal(lengthOf(cut.s),240)
 assert.deepEqual(cut.clips.map(c=>[c.start,c.len,c.offset]),[[0,30,0],[30,60,2],[90,30,5],[120,60,6],[180,60,8]])
 assert.equal(cut.clips.at(-1)?.scale,1.3)
 const ts=await make('在第3秒切一刀，在00:00:06:10加标题“入夜”，持续1秒。')
 assert.equal(ts.s.tracks[0].clips[0].start,190)
 assert.equal(ts.s.tracks[0].clips[0].len,30)
 assert.equal(ts.clips[2].start,90)
 const shift=await make('删掉第一个镜头，第二个镜头调亮，第三镜音量降低2dB。')
 assert.equal(shift.clips.length,4);assert.equal(shift.clips[0].brightness,1.16);assert.equal(shift.clips[1].db,-2)
 const mix=await make('给配乐轨设置人声避让12分贝，人声轨开启高通120Hz，低频降低3dB，高频提高2dB，压缩比4。')
 const settings=mixOf(mix.s.tracks.find(t=>t.name===voice.name)!)
 assert.equal(mixOf(mix.s.tracks.find(t=>t.name===bed.name)!).duck,12)
 assert.equal(settings.highpass,120);assert.equal(settings.lows,-3);assert.equal(settings.highs,2);assert.equal(settings.compression,4)
 const repo=new Projects(()=>{}),m=new Media(repo,new Jobs(()=>{}),()=>{})
 await repo.create({name:'测试多步 '+uid(),w:640,h:360,fps:30})
 await repo.edit([{op:'import',media:all},{op:'addSequences',sequences:[s],activate:true}],'准备',1)
 const run=(prompt:string)=>runAgent(repo,m,{mode:'auto',prompt,ids:[],useAI:false,export:false},{language:'auto',maxFrames:8},new Job('agent','测试',()=>{}))
 const before=structuredClone(repo.require())
 await assert.rejects(run('第一镜调亮，第三十镜调整音量降低3dB。'),/第 2 组/)
 assert.deepEqual(repo.require(),before)
 await repo.edit([{op:'lock',id:v.clips[1].id,value:true}],'锁定',repo.require().revision)
 const safe=structuredClone(repo.require())
 await assert.rejects(run('第一镜调亮，第二镜调整音量降低3dB。'),/锁定/)
 assert.deepEqual(repo.require(),safe)
 const result=await run(one)
 assert.equal(repo.require().revision,safe.revision+1)
 assert.equal(result.sequences.length,1)
 assert.deepEqual(mainTrack(active(repo.require()),'video').clips.map(c=>c.scale),[1,1,1.25,1,1])
 console.log('多目标组合、原时间码、混音、无效目标整组撤销与锁定验证通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
