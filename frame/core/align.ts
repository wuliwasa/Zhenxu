import {type Project,type Clip,type Asset,type Sequence,type Track,active,assert,sequence,track,mediaBy,makeClip,findClip,uid,end,clamp,frameAt} from './model'
import {type Alignment} from './correlation'
import {rescale,sliceClip} from './edit'
export type SourceSet={source:'clips'|'assets';ids:string[]}
export type AlignItem={id:string;a:Asset;c:Clip;duration:number}
export type SyncLine=Alignment&{id:string;name:string;duration:number;error?:string}
export type AlignResult={simultaneous?:boolean;input:SourceSet;reference:string;lines:SyncLine[];revision:number;project:string;sequence:string;message:string}
export type CombineOptions={common:boolean;drift:boolean;audio:string;order?:string[];cuts?:number[];manual?:Record<string,number>;every?:number}
export function alignItems(p:Project,input:SourceSet,zero=false):AlignItem[]{
 const s=active(p)
 assert(Array.isArray(input.ids)&&input.ids.length>=2&&input.ids.length<=12&&new Set(input.ids).size===input.ids.length,'请选择 2 到 12 个带同期声的片段')
 return input.ids.map(id=>{
   const hit=input.source==='clips'?findClip(s,id):undefined
   const a=mediaBy(p,input.source==='clips'?hit?.c.asset:id)
   if(!a||a.kind==='image'||!a.audio&&!zero||a.offline||a.changed)throw Error('同步需要每个片段都带有可用的原始录音')
   const c=hit?.c??makeClip(a,0,s.fps)
   assert(!c.freeze&&c.speed===1&&!a.warp,'请在定格、变速或倒放前同步')
   const duration=Math.min(a.duration-c.offset,c.len/s.fps)
   assert(duration>=1&&duration<=14400,'每个片段需要在 1 秒和 4 小时之间')
   return {id,a,c,duration}
 })
}
/** Explicit common start for pre-aligned recordings or silent camera feeds.
 * No waveform confidence is implied. A per-camera offset can still be set. */
export function startingTogether(p:Project,input:SourceSet,reference:string):AlignResult{
 const original=alignItems(p,input,true)
 assert(original.some(x=>x.id===reference),'参考片段不存在。')
 assert(original.some(x=>x.a.audio),'至少需要一条有声音的录音。')
 return {input,reference,project:p.id,revision:p.revision,sequence:p.active,simultaneous:true,message:'使用共同起点，请核对各路手动偏移。',
  lines:original.map(x=>({id:x.id,name:x.c.name,duration:x.duration,mode:'共同起点',delta:0,slope:0,score:0,good:false,anchors:0,inverted:false,seconds:0,distinct:0}))}
}
export function timing(lines:SyncLine[],reference:string,fps:number,opts:CombineOptions){
 const manual=opts.manual||{}
 const items=lines.map(r=>{
    const n=manual[r.id]??0
    assert(Number.isInteger(n)&&Math.abs(n)<=fps*300,'手动补偿请控制在五分钟内')
    const start=reference===r.id?0:r.delta+n/fps
    const factor=opts.drift?1+r.slope:1
    return {id:r.id,start,factor,stop:start+r.duration*factor}
 })
 const lo=opts.common?Math.max(...items.map(r=>r.start)):Math.min(...items.map(r=>r.start))
 const hi=opts.common?Math.min(...items.map(r=>r.stop)):Math.max(...items.map(r=>r.stop))
 return {items,lo,hi,len:Math.round((hi-lo)*fps)}
}
export function cameraAt(s:Sequence,f:number){
 const current=s.tracks.find(t=>t.cam===0)?.clips.find(c=>c.start<=f&&end(c)>f)
 if(!current)return
 return s.tracks.find(t=>t.cam&&t.clips.some(c=>c.start<=f&&end(c)>f&&c.asset===current.asset&&Math.abs(frameAt(c,f,s.fps)-frameAt(current,f,s.fps))<.5/s.fps))?.cam
}
export function buildAligned(p:Project,result:AlignResult,opts:CombineOptions){
 const parent=active(p),fps=parent.fps
 assert(result.project===p.id&&p.revision===result.revision&&parent.id===result.sequence,'工程已经修改，请重新分析声音')
 const originals=alignItems(p,result.input,!!result.simultaneous)
 assert(originals.some(x=>x.id===opts.audio&&x.a.audio),'需要指定一份主录音')
 const {items,lo,len}=timing(result.lines,result.reference,fps,opts)
 assert(len>=1,'没有共同录制的时间，请改为保留全长或调整补偿')
 const rows=opts.order?.length?opts.order.map(id=>originals.find(x=>x.id===id)!):originals
 assert(rows.length===originals.length&&rows.every(Boolean)&&new Set(rows).size===originals.length,'素材顺序不正确')
 const s=sequence('同步 · '+(p.revision+1),parent.w,parent.h,fps),angles:Track[]=[],sounds:Track[]=[]
 s.tracks=[track('text','字幕')]
 for(const {id,a,c} of rows){
   const span=items.find(r=>r.id===id)!
   const speed=1/span.factor
   const start=Math.max(0,Math.ceil((span.start-lo)*fps-1e-6))
   const offset=c.offset+Math.max(0,(start/fps+lo-span.start)*speed)
   const limit=Math.min(len,Math.round((span.stop-lo)*fps))
   assert(limit>start,'有一路没有可用片段，请调整同步范围。')
   const adjusted=structuredClone(c)
   if(speed!==1)rescale(adjusted,span.factor)
   const skip=Math.max(0,Math.round((offset-c.offset)*fps/speed))
   adjusted.start=0
   const source=sliceClip(adjusted,skip,skip+limit-start,fps,uid())
   source.offset=offset;source.speed=speed;source.start=start;source.locked=false;source.hidden=false
   delete source.group
   if(skip){source.fadeIn=0;source.audioIn=0}
   if(limit-start+skip<adjusted.len){source.fadeOut=0;source.audioOut=0}
   if(c.type==='video'&&a.kind==='video'){
     const angle=track('video','机位 '+(angles.length+1))
     angle.cam=angles.length+1;angle.hidden=true;angle.muted=true
     angle.clips.push({...source,muted:true});angles.push(angle)
   }
   if(!a.audio)continue
   const master=id===opts.audio
   const audio=track('audio',master?'主录音':'同期声 '+(sounds.length+1))
   audio.muted=!master
   const sound=makeClip(a,start,fps,{type:'audio',name:c.name,offset,speed,len:limit-start,db:c.db,muted:false,audioOnly:true,
     audioIn:source.audioIn??source.fadeIn,audioOut:source.audioOut??source.fadeOut,voice:c.voice,denoise:c.denoise,keys:structuredClone(source.keys)})
   audio.clips.push(sound)
   if(master)sounds.unshift(audio);else sounds.push(audio)
 }
 if(angles.length){
   const program=track('video','节目')
   program.cam=0
   let f=0,idx=0,j=0
   const cuts=Array.isArray(opts.cuts)&&angles.length>1?[...new Set(opts.cuts.filter(n=>Number.isInteger(n)&&n>0&&n<len))].sort((a,b)=>a-b):[]
   const every=opts.every&&angles.length>1?Math.max(Math.round(clamp(opts.every,.35,3600)*fps),1):0
   while(f<len){
     let take=-1
     for(let k=0;k<angles.length;k++){
       const i=(idx+k)%angles.length,c=angles[i].clips[0]
       if(c.start<=f&&end(c)>f){take=i;break}
     }
     if(take<0){
       const stop=Math.min(len,...angles.flatMap(t=>t.clips).filter(c=>c.start>f).map(c=>c.start))
       s.marks.push({id:uid(),frame:f,kind:'warn',text:'这段只有录音，暂无机位画面'})
       f=stop;continue
     }
     while(j<cuts.length&&cuts[j]<=f)j++
     const c=angles[take].clips[0],hi=Math.min(end(c),cuts[j]??(every?f+every:len))
     const piece=sliceClip(c,f,hi,fps,uid())
     if(f>c.start)piece.fadeIn=0
     if(hi<end(c))piece.fadeOut=0
     program.clips.push(piece)
     assert(program.clips.length<50000,'切换次数过多，请延长镜头时长。')
     f=hi;idx=every||cuts.length?(take+1)%angles.length:0
   }
   s.tracks.push(program,...angles)
 }else s.tracks.push(track('video','主画面'))
 s.tracks.push(...sounds,track('audio','配乐'))
 return s
}
