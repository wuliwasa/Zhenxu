import {sample,base} from './util'
import path from 'node:path'
import assert from 'node:assert/strict'
import {ff} from '../desktop/system'
import {probe} from '../desktop/media'
import {Job,Jobs} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {Media} from '../desktop/media'
import {runAgent} from '../agent/director'
import {measureAlignment} from '../desktop/align'
import {buildAligned,cameraAt,timing} from '../core/align'
import {overview,alignment,correlate} from '../core/correlation'
import {project,active,uid,frameAt,lengthOf,end,mainTrack,makeClip} from '../core/model'
import {apply,validate} from '../core/edit'
import {render} from '../desktop/render'
async function main(){
 const all=await sample()
 const sample2=path.join(base,'机位二.mkv')
 await ff(['-ss','0.72','-i',all[0].path,'-t','9.6','-af','highpass=f=110,volume=-0.25','-vf','hflip,scale=640:360','-c:v','libx264','-threads','2','-preset','veryfast','-c:a','flac',sample2])
 const a=all[0],b=await probe(sample2),record=all[3],p=project('同步',640,360,25)
 p.media=[a,b,record]
 const job=()=>new Job('test','对齐',()=>{})
 const input={source:'assets' as const,ids:[a.id,b.id,record.id]}
 console.time('同期声对齐')
 const r=await measureAlignment(p,input,record.id,job())
 console.timeEnd('同期声对齐')
 console.log(r.lines.map(x=>[x.delta,x.good,x.inverted,x.score,x.distinct,x.mode]))
 assert(r.lines.every(x=>x.good))
 assert(Math.abs(r.lines[0].delta-.4)<.008)
 assert(Math.abs(r.lines[1].delta-1.12)<.012)
 assert(r.lines[1].inverted)
 const opts={common:true,drift:true,audio:record.id}
 const s=buildAligned(p,r,opts)
 p.sequences.push(s);p.active=s.id
 validate(p)
 const program=s.tracks.find(t=>t.cam===0)!,audio=s.tracks.find(t=>t.type==='audio'&&!t.muted)!
 assert.equal(program.clips.length,1);assert.equal(audio.clips[0].asset,record.id)
 assert.equal(cameraAt(s,0),1)
 assert(Math.abs(audio.clips[0].offset-program.clips[0].offset-.4)<.008)
 const q=apply(p,[{op:'take',frame:32,camera:2},{op:'take',frame:124,camera:1}],'本机','导播',true)
 const out=active(q.p)
 assert.deepEqual([0,31,32,123,124].map(f=>cameraAt(out,f)),[1,1,2,2,1])
 assert.deepEqual(audio,out.tracks.find(t=>t.id===audio.id))
 const again=active(apply(q.p,[{op:'take',frame:60,camera:1,replace:true}],'本机','改切点',true).p)
 assert.equal(cameraAt(again,32),1)
 const coords=out.tracks.find(t=>t.cam===0)!.clips.map(c=>[c.start,c.offset])
 console.log('节目轨',coords)
 assert(Math.abs(coords[1][1]-32/25)<.01)
 const report=await render(q.p,{format:'mp4',quality:'review',codec:'cpu',subs:true,qc:true,name:'多机位 '+uid()},base,job())
 assert.equal(report.report.frames,lengthOf(out))
 const none=overview(new Float32Array(400),new Float32Array(366));assert(!alignment(none,[]).good)
 const slope=alignment({...none,score:.8,alternate:.11,delta:.4},[0,72,360].map(t=>({t,delta:.4+t*.0003,score:.8,alternate:.05,inverted:false})))
 assert(Math.abs(slope.slope-.0003)<.000001);assert(Math.abs(slope.delta-.4)<.000001)
 const lange=new Float32Array(360000)
 let state=107
 for(let i=0;i<lange.length;i++){state=(state*48271)%2147483647;lange[i]=state/2147483647-.5}
 console.time('60 分钟特征')
 assert.equal(overview(lange,lange.subarray(15421,305888)).lag,15421)
 console.timeEnd('60 分钟特征')
 const repo=new Projects(()=>{}),lib=new Media(repo,new Jobs(()=>{}),()=>{})
 await repo.create({name:'自动导播 '+uid(),w:640,h:360,fps:25})
 await repo.edit([{op:'import',media:p.media}],'导入',1)
 const go=(prompt:string)=>runAgent(repo,lib,{prompt,ids:input.ids,language:'en',useAI:false,mode:'auto',export:true},{language:'en',maxFrames:4},job())
 const clip=await go('按波形同步录音，双机位每两秒切换，第三路作为主录音，不要字幕')
 const fresh=()=>active(repo.require())
 assert.equal(fresh().tracks.find(t=>t.cam===0)!.clips.length,5)
 assert.equal(fresh().tracks.find(t=>t.type==='audio'&&!t.muted)!.clips[0].asset,record.id)
 assert(clip.files.length===1)
 const auto=await go('多机位自动导播，优先在停顿切换机位，加上字幕')
 assert(fresh().tracks.find(t=>t.cam===0)!.clips.length>=2)
 assert(fresh().tracks.some(t=>t.type==='text'&&t.clips.length>0))
 console.log(auto.notes)
 console.log('实际录音、增益/极性反向、三路同步、导播、连续主声道、长时特征通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
