import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {Job,Jobs} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {Media} from '../desktop/media'
import {room} from './switchroom'
import {type JobSpec,active,uid} from '../core/model'
import {cameraAt} from '../core/align'
import {validate} from '../core/edit'
import {cameras,recordings,program} from '../core/voice-cut'
import {orderPreview,runAgent} from '../agent/director'
import {parseGoal} from '../agent/intents'
import {direction,voiceRequest,modeFor,wideFor} from '../agent/voice-request'
const fresh='按共同起点建立多机位，做对话导播，按左右声道切机位，三号机位作全景，最短镜头 0.88 秒，切点提前 0 帧，保留主录音，不要字幕。'
async function test(){
 const {a,p,s,cuts,input}=await room()
 const spec=(prompt:string,extra:Partial<JobSpec>={}):JobSpec=>({prompt,export:false,language:'en',useAI:false,mode:'auto',ids:input.ids,faceCheck:false,...extra})
 assert(voiceRequest(fresh))
 assert(!voiceRequest('不要对话导播，不要按发言切机位'))
 assert(!voiceRequest('标题“对话导播”淡入'))
 assert(!voiceRequest('多机位自动导播，优先在停顿切换机位'))
 for(const v of ['谁说话就切谁','按口型切换机位','跟随发言人切镜头','谁开口就给谁','访谈导播','独立麦克风自动导播'])assert(voiceRequest(v),v)
 for(const v of ['三号机位作全景','3 号机位为全景','3号机位设为全景','全景用3号机位','全景机位 3','机位三作为全景','第三台相机当作全景','全景用机位三，开场全景 2 秒'])assert.equal(wideFor(v),3,v)
 assert.equal(wideFor('开场全景 2 秒'),0)
 assert.equal(modeFor('不要分析人脸，谁说话就切谁'),'mics')
 const shift=direction(p,s,parseGoal(spec('对话导播，按独立话筒判定，机位三作为全景，机位 1 用音轨 2 的左声道，机位二用 A3 补偿 -3 dB，开场全景 1.5 秒，停顿 3 秒回全景，切点延后 4 帧，电平差 6 dB'),s))
 assert.deepEqual(shift.mics.map(m=>[m.lane,m.trim,m.channel]).slice(0,2),[[1,0,0],[2,-3,-1]])
 assert.equal(shift.wide,3);assert.equal(shift.open,1.5);assert.equal(shift.pause,3);assert.equal(shift.gate,6);assert.equal(shift.lead,-4)
 const config=direction(p,s,parseGoal(spec(fresh),s))
 assert.equal(config.mode,'split');assert.equal(config.min,.88);assert.equal(config.lead,0)
 assert.equal(config.rescue,true)
 assert.throws(()=>orderPreview(p,spec(fresh,{useCloud:true})),/本机/)
 assert.throws(()=>orderPreview(p,spec('访谈导播，第六台机位作全景')),/全景机位/)
 assert.throws(()=>orderPreview(p,spec('对话导播',{selected:[recordings(s)[0].clips[0].id]})),/节目轨/)
 const repo=new Projects(()=>{}),lib=new Media(repo,new Jobs(()=>{}),()=>{})
 await repo.create({name:'访谈 '+uid(),w:640,h:360,fps:30})
 await repo.edit([{op:'import',media:a}],'导入',1)
 const get=()=>repo.require(),seq=()=>active(get())
 const run=(prompt:string,extra:Partial<JobSpec>={})=>runAgent(repo,lib,spec(prompt,extra),{language:'en',maxFrames:4},new Job('test','对话导播',()=>{}))
 const preview=orderPreview(get(),spec(fresh))
 assert.equal(preview.modeLabel,'对话导播');assert(preview.protect)
 assert(preview.summary.some(s=>s.includes('共同起点')))
 const job=await run(fresh,{export:true})
 console.log(job.notes)
 assert(job.notes.some(n=>n.includes('逐镜核对')))
 assert(job.files.length&&existsSync(job.files[0])&&job.snapshot&&existsSync(job.snapshot))
 const before=structuredClone(seq())
 const shots=program(before)!.clips
 assert.deepEqual(shots.map(c=>c.start),[0,79,156,234])
 assert.deepEqual(shots.map(c=>cameraAt(before,c.start)),[1,2,1,2])
 assert.equal(recordings(before)[0].clips[0].asset,a[3].id)
 validate(get())
 await run('对话导播，按左右声道切机位，左右对调，机位三作为全景，切点提前 0 帧，最短镜头 1 秒。',{selected:[shots[1].id],range:[88,153]})
 assert.deepEqual(get().sequences.find(v=>v.id===before.id),before)
 assert.equal(cameraAt(seq(),83),2)
 assert.equal(cameraAt(seq(),90),1)
 assert.equal(cameraAt(seq(),154),2)
 assert.equal(cameraAt(seq(),169),1)
 const rev=get().revision
 await assert.rejects(run('对话导播，3 号机位作为全景，机位 1 用主录音，机位 2 用主录音，按独立话筒切机位'),/独立发言证据/)
 assert.equal(get().revision,rev)
 validate(get())
 console.log('对话导播 Agent 同步、预读、录音映射、出入点、反向、导出、证据不足拦截通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
