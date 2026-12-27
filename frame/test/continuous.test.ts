
import path from 'node:path'
import assert from 'node:assert/strict'
import {sample} from './util'
import {project,active,makeClip,newKey,uid,type OutputSettings} from '../core/model'
import {mix0} from '../core/sound'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {render} from '../desktop/render'
import {graph,type RenderPlan} from '../desktop/graph'
import {audioBuses,audioPass} from '../desktop/audio-pass'
import {Job} from '../desktop/jobs'
const job=()=>new Job('export','复核',()=>{})
async function raw(file:string){
 const {stdout}=await ff(['-i',file,'-map','0:a','-c:a','pcm_f32le','-f','f32le','pipe:1'])
 return new Float32Array(stdout.buffer,stdout.byteOffset,stdout.byteLength/4)
}
async function test(){
 const p=project('连续混音',320,180,29.97);p.media=await sample()
 const s=active(p),fps=s.fps,[,,v,a,b]=s.tracks
 const dur=239,start=11,stop=223
 const ref=(f:number)=>Math.round(f/fps*48000)
 const same=(name:string,l:Float32Array,r:Float32Array,max=.00001)=>{
   assert.equal(l.length,r.length)
   assert.equal(l.length,(ref(stop)-ref(start))*2)
   let error=0,where=0,peak=0
   for(let i=0;i<l.length;i++){
     const diff=Math.abs(l[i]-r[i])
     if(diff>error){error=diff;where=i}
     peak=Math.max(peak,Math.abs(l[i]))
   }
   console.log(name,l.length/2,'立体声采样 · 峰值',peak,'最大误差',error,'位置',where)
   assert(peak>.03&&error<=max)
 }
 const file=await makeTemp()
 try{
   const visual=makeClip(p.media[0],0,fps,{len:dur,voice:true,denoise:true,db:-4,speed:1.25,audioIn:22,audioOut:32})
   visual.keys=Array.from({length:120},(_,i)=>({...newKey(visual,i*2),x:.5+.08*Math.sin(i*.135),db:-8+5*Math.cos(.31*i),ease:i%3===0?'hold':[0,1]}))
   v.clips.push(visual)
   v.mix={...mix0,role:'voice',compression:3,mids:3,pan:-.37}
   a.clips.push(makeClip(p.media[3],13,fps,{len:198,offset:.128,db:-8,speed:1.12,denoise:true}))
   a.mix={...mix0,role:'music',duck:8,compression:1.8,highpass:140,lows:1.5}
   a.automation={db:[{f:0,v:-15},{f:50,v:5,mode:'smooth'},{f:180,v:-2}],pan:[{f:0,v:.8},{f:201,v:-.5}]}
   const exp=async(format:OutputSettings['format'])=>render(p,{codec:format==='mov'?'prores':'cpu',format,name:uid(),quality:'high',qc:true,subs:true,range:[start,stop]},file,job())
   const wav=await exp('wav'),movie=await exp('mov')
   assert.equal(movie.report.frames,stop-start)
   same('分段 ProRes 和独立 WAV',await raw(movie.file),await raw(wav.file),0)
   assert.ok(movie.report.checks.find(x=>x.includes('连续处理')))
   for(let i=0;i<32;i++)b.clips.push(makeClip(p.media[3],i*7,fps,{len:i===23?34:10,offset:(i%7)*.38,db:-14,audioIn:2,audioOut:2}))
   b.mix={...mix0,role:'foley',duck:4,compression:4,highpass:95,pan:.2}
   const plan:RenderPlan={p,seq:s,audio:true,video:false,w:s.w,h:s.h,subs:false}
   const config=audioBuses(plan,start,stop)
   assert(config.many)
   const args=await graph(plan,start,stop,file,'ref')
   await ff([...args,'-c:a','pcm_s24le','ref.wav'],{cwd:file})
   const out=await exp('wav'),actual=await raw(out.file)
   same('单一音频图与分批长工程',await raw(path.join(file,'ref.wav')),actual)
   const tiny=audioBuses(plan,start,stop,{count:4,chars:19000})
   const f=await audioPass(plan,tiny.buses,true,start,stop,file,job(),()=>{})
   same('4 路与 24 路混音 · 跨批重叠和避让',actual,await raw(path.join(file,f)))
   for(const t of [a,v,b]){
     const part={...plan,stemId:t.id}
     const dry=await graph(part,start,stop,file,'check')
     await ff([...dry,'-c:a','pcm_f32le','check.wav'],{cwd:file})
     const cm=await audioPass(part,audioBuses(part,start,stop).buses,true,start,stop,file,job(),()=>{})
     same(t.name,await raw(path.join(file,'check.wav')),await raw(path.join(file,cm)))
   }
   const j=job();j.cancel()
   await assert.rejects(audioPass(plan,tiny.buses,true,start,stop,file,j,()=>{}),/取消/)
 }finally{await discardTemp(file)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
