import path from 'node:path'
import {promises as fs} from 'node:fs'
import {assert,sizeLabel,type Asset,type Project,type Track} from '../core/model'
import {type Signal,dbValue} from '../core/frequency'
import {type Span,type NoisePrint,type SoundEdit,soundSource,soundPlan,sampleRate as sr} from '../core/spectral'
import {checkAssets,fileKey,type Projects} from './projects'
import {type SoundStats} from './spectral-file'
import {inputArgs,probe} from './media'
import {progressArgs,ff,uniquePath,log,makeTemp,discardTemp,publish} from './system'
import {soundSeek} from './audio-seek'
import {processTask} from './tracking'
import type {Job} from './jobs'
type Work=Pick<Job,'signal'|'update'|'check'>
type RangeQuery={project:string;revision:number;id:string;span:Span;profile?:boolean}
export function rawArgs(asset:Asset,channels:number,range:Span){
 const {a,b}=range,count=b-a,seek=Math.max(0,Math.floor(a/sr)-1),cut=a-seek*sr
 const file=asset.path,position=soundSeek(asset,seek)
 const expr=[...position.initial,'aresample=48000:first_pts=0',channels===1?'pan=stereo|c0=c0|c1=c0':'aformat=channel_layouts=stereo','atrim=start_sample='+cut+':end_sample='+(cut+count),'asetpts=N/SR/TB','apad=whole_len='+count,'atrim=end_sample='+count]
 return [...position.args,...(position.initial.length?[]:['-t',String((b-seek*sr)/sr+1)]),...inputArgs(file),'-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-af',expr.join(','),'-ar',String(sr),'-ac','2','-c:a','pcm_f32le','-f','f32le']
}
async function current(a:Asset){
 const v={...a};await checkAssets([v])
 assert(!v.changed&&!v.offline,'原片已变化，请先重新连接')
}
export async function readSignal(a:Asset,channels:number,span:Span,signal?:AbortSignal):Promise<Signal>{
 const bytes=(span.b-span.a)*8
 assert(bytes>=8&&bytes<=32*sr*8,'试听区间需要在 32 秒内')
 const {stdout}=await ff([...rawArgs(a,channels,span),'pipe:1'],{signal,timeout:45000,max:bytes+32})
 assert(stdout.length===bytes,'试听音频采样数不足')
 const pcm=new Float32Array(bytes/4)
 new Uint8Array(pcm.buffer).set(stdout)
 return {a:span.a,b:span.b,pcm}
}
const previews=new Map<boolean,AbortController>()
export function stopSpectrum(){
 previews.forEach(c=>c.abort());previews.clear()
}
export async function previewAudio(p:Project,x:RangeQuery){
 assert(p.id===x.project&&p.revision===x.revision,'工程已改变，请重新打开修音')
 const profile=!!x.profile,{source,range,channels,prior}=soundSource(p,x.id)
 const {a,b}=x.span
 const inRange=a>=range.a&&b<=range.b
 const old=prior?.plan.print
 assert(Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&b>a&&(inRange||profile&&a===old?.a&&b===old.b)&&(b-a)<=(profile?12:32)*sr,'试听范围或噪声样本无效')
 previews.get(profile)?.abort()
 const ctl=new AbortController()
 previews.set(profile,ctl)
 try{
   await current(source)
   return await readSignal(source,channels,x.span,ctl.signal)
 }finally{if(previews.get(profile)===ctl)previews.delete(profile)}
}
function validPrint(input:NoisePrint|undefined,span:Span,old?:NoisePrint){
 return !input||input.a>=span.a&&input.b<=span.b||old?.a===input.a&&old.b===input.b
}
export async function renderSound(dir:string,p:Project,x:SoundEdit,work:Work,reuse?:Track,baseline=0){
 const {source,range,channels,plan,first,length,prior}=soundPlan(p,x,reuse)
 assert(validPrint(plan.print,range,prior?.plan.print),'底噪学习范围超出选段')
 work.check()
 await current(source)
 const mono=channels===1
 const needed=length*(mono?12:16)+32*1024**2
 const free=await fs.statfs(dir).catch(()=>null)
 if(free)assert(free.bavail*free.bsize>needed,'工程所在磁盘需要约 '+sizeLabel(needed)+' 的可用空间')
 const name=path.parse(source.name).name.slice(0,64)+' · 频谱修音'
 const dest=await uniquePath(dir,name,'.wav')
 const tmp=await makeTemp(dir),file=path.join(tmp,'source.f32le'),wav=path.join(tmp,'out.wav')
 const signal=work.signal
 try{
   work.update(.01,'按原片时间读取声音')
   const learn=plan.print&&plan.zones.some(z=>!z.off&&z.op==='clean')?await readSignal(source,channels,plan.print,signal):undefined
   await ff([...rawArgs(source,channels,range),'-progress','pipe:1',file],{nice:true,signal,line:progressArgs(t=>work.update(.03+.16*t,'解码第一音轨'),length/sr)})
   work.check()
   const result=await processTask<SoundStats>({mode:'spectral',input:{file,mono,range,plan,learn,baseline}},signal,t=>work.update(.2+.58*t,'应用频谱选区'))
   assert(result.samples===length,'修音后时长不一致')
   work.check()
   await ff(['-f','f32le','-ar',String(sr),'-ac','2','-i',file,...(mono?['-af','pan=mono|c0=c0']:[]),'-c:a','pcm_f32le','-rf64','auto','-progress','pipe:1',wav],{nice:true,signal,line:progressArgs(t=>work.update(.79+.18*t,'写入 32 位浮点 WAV'),length/sr)})
   const out=await probe(wav,signal)
   assert(out.kind==='audio'&&out.audio&&out.streams?.[0].channels===(mono?1:2)&&out.rate===sr&&out.acodec==='pcm_f32le'&&Math.abs(out.duration*sr-length)<1.5,'输出声道、采样格式或长度有误')
   out.name=name;out.path=dest
   if(source.stem&&mono)out.stem={...source.stem,first:source.stem.first+first/sr}
   out.restored={source:source.id,first,length,plan:structuredClone(plan),peak:result.peak,over:result.over}
   out.hash=fileKey(out)
   await current(source)
   work.check()
   await publish(wav,dest)
   const peak=dbValue(result.peak).toFixed(1)
   return {out,result,message:'已修音 · '+(mono?'单声道':'立体声')+' · 峰值 '+peak+' dBFS'+(result.over?' · 有超出 0 dBFS 的浮点采样，混音时请降低增益':'')}
 }finally{await discardTemp(tmp)}
}
export async function commitSound(repo:Projects,p:Project,x:SoundEdit,work:Job,restore=false){
 const epoch=repo.epoch
 const check=()=>{
   work.check()
   assert(repo.p?.id===p.id&&epoch===repo.epoch&&repo.p?.revision===p.revision,'工程已变化，本次未修改工程，请重新打开修音')
 }
 check()
 const base=soundSource(p,x.id)
 await current(base.source)
 const result=restore?undefined:await renderSound(path.dirname(repo.file),p,x,work)
 const label=restore?'恢复原声':'频谱修音'
 try{
    check()
    const saved=await repo.edit([{op:'spectral',request:x,media:result?.out}],label,p.revision,'本机',true,p.id,()=>!work.signal.aborted)
    return {ids:saved.ids,asset:result?.out.id,stats:result?.result,message:result?.message||'已恢复原声，保留声音轨上的剪辑和混音'}
 }catch(e){
    if(result)await fs.unlink(result.out.path).catch(log)
    throw e
 }
}
