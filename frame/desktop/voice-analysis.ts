import {needPack,hasPack} from './model-packs'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {type Project,type Asset,type Sequence,type Track,assert,clamp,frameAt,end,mediaBy} from '../core/model'
import {type VoiceSheet,type VoiceSet,type Mic,stepVoice,stepMouth,voiceSettings,geometry,assigned,cameras,voiceSheetValid} from '../core/voice-cut'
import {type AngleSample,type voicePlan} from '../core/voice-plan'
import {reviewFeeds} from './angle-qc'
import {framePipe} from './frame-pipe'
import {cfg,shortHash,atomic,mediaDir,log} from './system'
import {processTask} from './tracking'
import {checkAssets} from './projects'
import {inputArgs,ingestColor} from './media'
import {soundSeek} from './audio-seek'
import type {Job} from './jobs'

type Progress=(v:number,d:string)=>void
function audioArgs(a:Asset,from:number,duration:number,m:Mic){
 const seek=Math.max(0,Math.floor(from)-1),p=soundSeek(a,seek,m.stream)
 const lo=Math.round(16000*(from-seek)),samples=Math.max(1,Math.round(duration*16000))
 const filters=[...p.initial,'aresample=16000:first_pts=0',...(m.channel>=0?['pan=mono|c0=c'+m.channel]:['aformat=channel_layouts=mono']),
  'atrim=start_sample='+lo+':end_sample='+(lo+samples),'asetpts=N/SR/TB','apad=whole_len='+samples,'atrim=end_sample='+samples,'highpass=f=74']
 return [...p.args,...(p.initial.length?[]:['-t',String(duration+3)]),...inputArgs(a.path),'-map','0:a:'+m.stream,'-vn','-sn','-dn','-af',filters.join(','),'-ac','1','-ar','16000','-c:a','pcm_s16le','-f','s16le','pipe:1']
}
/** Persistent cache contains just paired byte values (RMS + probability
 * or motion + reliability). No raw sound, face images or vectors. */
async function cues(a:Asset,at:number,duration:number,j:Job,mic:Mic|undefined,update:(v:number)=>void){
 const visual=!mic,step=visual?stepMouth:stepVoice
 needPack(visual?'faces':'speech')
 const expected=Math.max(1,Math.ceil(duration/step))
 const key=shortHash(JSON.stringify(['cues-v1',a.hash,at,duration,mic?.stream,mic?.channel]))
 const target=path.join(mediaDir(a.hash),'cues-'+key+'.bin')
 try{
    const sz=(await fs.stat(target)).size
    if(sz>0&&sz%2===0&&Math.abs(sz/2-expected)<4)return await fs.readFile(target)
 }catch{}
 const head=['-hide_banner','-nostdin','-v','error','-nostats','-filter_threads','2']
 const w=416,h=256
 const query=mic?audioArgs(a,at,duration,mic):[
    ...(at>0?['-ss',at.toFixed(7)]:[]),'-t',duration.toFixed(7),...inputArgs(a.path,a),'-map','0:V:0','-an','-sn','-dn',
    '-vf',['fps=25/4:start_time=0:round=up',...ingestColor(a),'scale='+w+':'+h+':force_original_aspect_ratio=decrease:flags=area','pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:black','setsar=1'].join(','),
    '-pix_fmt','bgr24','-c:v','rawvideo','-threads','1','-f','rawvideo','pipe:1']
 const chunks:Buffer[]=[]
 let size=0
 const analyze=['-I','-B','-X','utf8',path.join(cfg.speech,'angles.py'),...(visual?['visual',String(w),String(h)]:['voice'])]
 await framePipe<{n:number;data:string}>(cfg.speech,[{bin:cfg.ff,args:[...head,...query],name:visual?'读取相机帧':'解码话筒'},{bin:path.join(cfg.speech,'python.exe'),args:analyze,name:visual?'测量口型变化':'离线分析人声'}],1,j.signal,o=>{
    const values=Buffer.from(o.data,'base64')
    size+=values.length
    assert(size===o.n*2&&o.n<=expected+25,'机位信号采样长度异常，请检查时基。')
    chunks.push(values)
    update(clamp(o.n/expected,0,1))
 })
 j.check()
 const result=Buffer.concat(chunks)
 if(!result.length&&visual&&duration<step*2)return Buffer.alloc(2)
 assert(result.length>0,'声音或画面为空，无法判断机位。')
 await atomic(target,result).catch(log)
 return result
}
async function series(p:Project,s:Sequence,t:Track,lo:number,hi:number,j:Job,mic:Mic|undefined,on:(v:number)=>void){
 const step=mic?stepVoice:stepMouth
 const out=new Uint8Array(2*Math.ceil((hi-lo)/s.fps/step))
 const list=t.clips.filter(c=>c.asset&&c.start<hi&&end(c)>lo&&(mic||!c.hidden))
 for(const [k,c] of list.entries()){
   await j.checkpoint()
   const a=mediaBy(p,c.asset)!
   const first=Math.max(lo,c.start),last=Math.min(hi,end(c))
   const at=frameAt(c,first,s.fps)
   const duration=Math.min(a.duration-at,(last-first)*c.speed/s.fps)
   if(duration<=0)continue
   const data=await cues(a,at,duration,j,mic,v=>on((k+v)/list.length))
   const start=(first-lo)/s.fps/step
   const stop=Math.min(out.length/2,Math.ceil((last-lo)/s.fps/step))
   for(let i=Math.round(start);i<stop;i++){
      const idx=clamp(Math.floor((i+.5-start)*c.speed),0,data.length/2-1)*2
      if(data[idx]>=out[i*2]){out[i*2]=data[idx];out[i*2+1]=data[idx+1]}
   }
 }
 return out
}
export async function cameraFiles(p:Project,s:Sequence,q:VoiceSet){
 const [lo,hi]=voiceSettings(p,s,q)
 const tracks=new Set([...cameras(s),...q.mics.filter(m=>m.angle!==q.wide).map(m=>assigned(s,m)!)])
 const ids=new Set(Array.from(tracks).flatMap(t=>t.clips.filter(c=>c.start<hi&&end(c)>lo).map(c=>c.asset)))
 const sources=p.media.filter(a=>ids.has(a.id)).map(a=>({...a}))
 await checkAssets(sources)
 assert(sources.every(a=>!a.offline&&!a.changed),'机位或录音已变动，请重连并核对。')
 return [lo,hi] as const
}
export async function analyzeVoices(p:Project,s:Sequence,q:VoiceSet,j:Job,report:Progress=(v,d)=>j.update(v,d)):Promise<VoiceSheet>{
 const [from,to]=await cameraFiles(p,s,q)
 const geo=geometry(s,q),list:AngleSample[]=[]
 const angles=cameras(s)
 const candidates=angles.filter((t,i)=>t.cam!==q.wide&&geo.slots[i].spans.length)
 const sounds=new Map<string,Uint8Array>()
 for(const [i,t] of candidates.entries()){
    const m=q.mics.find(m=>m.angle===t.cam)!
    const lane=assigned(s,m)!,source=[lane.id,m.stream,m.channel].join('-')
    const step=(v:number)=>report(.02+.32*(i+v)/candidates.length,'人声活动 · 机位 '+t.cam+' · '+(i+1)+' / '+candidates.length)
    step(0)
    const sound=sounds.get(source)??await series(p,s,lane,from,to,j,m,step)
    sounds.set(source,sound)
    list.push({angle:t.cam!,trim:m.trim,sound})
 }
 let context:AngleSample[]|undefined
 const solve=()=>processTask<ReturnType<typeof voicePlan>>({mode:'voice-plan',input:{geo,cfg:q,list,context}},j.signal)
 let result=await solve()
 if(q.range&&result.duplicate&&result.active>.12&&q.mode!=='face'&&to-from<s.fps*60){
    // A short selection may contain a single speaker plus constant bleed.
    // Establish independence from adjacent audio in the same recordings,
    // then re-evaluate only the originally requested frames.
    const recordings=candidates.map(t=>{
       const mic=q.mics.find(m=>m.angle===t.cam)!
       const lane=assigned(s,mic)!
       const refs=lane.clips.filter(c=>c.asset&&c.start<to&&end(c)>from)
       return {mic,lane:{...lane,clips:refs}}
    })
    const lo=Math.max(0,from-Math.ceil(9*s.fps),...recordings.map(v=>Math.min(...v.lane.clips.map(c=>c.start))))
    const hi=Math.min(to+Math.ceil(9*s.fps),...recordings.map(v=>Math.max(...v.lane.clips.map(c=>end(c)))))
    if(lo<=from&&hi>=to&&hi-lo>to-from+.5*s.fps){
       context=[]
       for(const [i,x] of recordings.entries()){
         const sound=await series(p,s,x.lane,lo,hi,j,x.mic,()=>report(.35,'从邻近发言核对话筒分录'))
         context.push({...list[i],sound})
       }
       result=await solve()
    }
 }
 if(q.mode==='face'||q.mode==='auto'&&!result.audioReliable&&result.active>.12&&hasPack('faces')){
    for(const [i,t] of candidates.entries()){
       const next=(v:number)=>report(.35+.33*(i+v)/candidates.length,'口型辅助 · 机位 '+t.cam+' · '+(i+1)+' / '+candidates.length)
       next(0)
       list[i].lip=await series(p,s,t,from,to,j,undefined,next)
    }
    result=await solve()
 }
 await j.checkpoint()
 voiceSheetValid(s,q,result.cuts)
 if(result.complete){
   const qa=await reviewFeeds(p,s,q,from,to,result.cuts,j,q.rescue!==false,(v,d)=>report(.69+.29*v,d))
   result.cuts=qa.cuts;result.repair+=qa.fixes;result.notes.push(...qa.notes)
 }
 const lanes=result.lanes.map(x=>({...x,name:angles.find(t=>t.cam===x.angle)!.name,trace:Buffer.from(x.trace).toString('base64')}))
 report(.99,'复核机位覆盖、静音和锁定片段')
 return {...result,settings:q,lanes,project:p.id,revision:p.revision,sequence:s.id,from,to,fps:s.fps,
  message:'导播分析 · '+result.cuts.length+' 个镜头'+(result.complete?'':' · 请核对话筒与机位')}
}
