import {type Project,type Track,type Sequence,type Clip,assert,mediaBy,seqClone,end,frameAt,uid,lengthOf} from './model'
import {streamInfo} from './channels'
import {sliceClip} from './edit'

export const stepVoice=.032
export const stepMouth=.16
export const cueMethods={auto:'自动判断',mics:'独立话筒',split:'左右声道',face:'口型辅助'}
export const cueReasons={mic:'话筒主导',mouth:'口型变化',both:'多人同时发言',rest:'长停顿',remain:'沿用节目',fixed:'锁定保护',rescue:'黑场补救',backup:'机位补位',override:'手动指定',opening:'开场全景'}
export type CueMethod=keyof typeof cueMethods
export type CueReason=keyof typeof cueReasons
export type Mic={angle:number;lane:number;stream:number;channel:number;trim:number}
export type VoiceSet={rescue?:boolean;mode:CueMethod;wide:number;min:number;lead:number;gate:number;pause:number;overlap:boolean;open:number;range?:[number,number];mics:Mic[]}
export type Shot={from:number;to:number;angle:number;reason:CueReason;score:number}
export type VoiceLane={angle:number;name:string;found:number;peak:number;trace:string;lips?:string}
export type VoiceSheet={settings:VoiceSet;project:string;revision:number;sequence:string;from:number;to:number;fps:number;cuts:Shot[];lanes:VoiceLane[];notes:string[];active:number;evidence:number;complete:boolean;repair:number;message:string}
export type VoiceSlot={angle:number;spans:[number,number][]}
export type VoiceGeometry={fps:number;from:number;to:number;slots:VoiceSlot[];previous:Shot[];blocked:[number,number][]}
export function cameras(s:Sequence){return s.tracks.filter(t=>t.type==='video'&&!!t.cam).sort((a,b)=>a.cam!-b.cam!)}
export function recordings(s:Sequence){return s.tracks.filter(t=>t.type==='audio'&&t.clips.some(c=>!!c.asset))}
export const program=(s:Sequence)=>s.tracks.find(t=>t.cam===0)
export const masterLane=(s:Sequence)=>Math.max(0,recordings(s).findIndex(t=>!t.muted&&t.clips.some(c=>!c.muted)))
export function readyForVoices(s:Sequence){return !!program(s)&&cameras(s).length>=2}
export function assigned(s:Sequence,m:Mic){return m.lane<0?cameras(s).find(t=>t.cam===m.angle):recordings(s)[m.lane]}
export function defaultsForCameras(p:Project,s:Sequence,mode:CueMethod='auto',wide=0):VoiceSet{
 const angles=cameras(s),lanes=recordings(s),master=masterLane(s)
 const other=lanes.map((t,i)=>({t,i})).filter(v=>v.t.clips.length&&v.t.clips.every(c=>mediaBy(p,c.asset)?.kind==='audio'))
 const solo=angles.filter(t=>t.cam!==wide)
 const mics=angles.map(t=>{
    const position=solo.indexOf(t),has=t.clips.some(c=>mediaBy(p,c.asset)?.audio)
    const lane=mode==='split'||mode==='face'?master:other.length===solo.length&&position>=0?other[position].i:has?-1:master
    return {angle:t.cam!,lane,stream:0,channel:mode==='split'&&position>=0?position:-1,trim:0}
 })
 return {rescue:true,mode,wide,min:1.25,lead:Math.round(.08*s.fps),gate:4.5,pause:1.65,overlap:true,open:0,mics}
}
export function voiceRange(s:Sequence,options:VoiceSet):[number,number]{
 const sources=cameras(s).flatMap(t=>t.clips).filter(c=>!c.hidden)
 const lo=sources.reduce((m,c)=>Math.min(m,c.start),Infinity),hi=sources.reduce((m,c)=>Math.max(m,end(c)),0)
 return options.range?[Math.max(lo,options.range[0]),Math.min(hi,options.range[1])]:[lo,hi]
}
export function within(x:Clip,from:number,to:number){return !x.hidden&&x.start<to&&end(x)>from}
export function voiceSettings(p:Project,s:Sequence,q:VoiceSet){
 const angles=cameras(s),pg=program(s)
 assert(pg&&angles.length>=2&&angles.length<=12&&new Set(angles.map(t=>t.cam)).size===angles.length,'请先建立至少两台相机的同步时间线。')
 assert(!pg.locked&&!pg.hidden,'节目轨道不可见或已锁定。请先检查节目轨道。')
 assert(q&&typeof q.mode==='string'&&Object.hasOwn(cueMethods,q.mode)&&Array.isArray(q.mics)&&q.mics.length===angles.length,'机位对照表不完整。')
 assert(q.wide===0||angles.some(t=>t.cam===q.wide),'全景机位不存在。')
 const any=(n:number,lo:number,hi:number)=>Number.isFinite(n)&&n>=lo&&n<=hi
 assert(any(q.min,.25,60)&&Number.isInteger(q.lead)&&Math.abs(q.lead)<=Math.ceil(s.fps)&&any(q.gate,1,24)&&any(q.pause,0,30)&&any(q.open,0,60)&&typeof q.overlap==='boolean'&&(q.rescue===undefined||typeof q.rescue==='boolean'),'检查镜头时长、全景时长、灵敏度与切换提前量。')
 assert(!q.open||q.wide,'请指定开场全景使用的机位。')
 assert(!q.range||Array.isArray(q.range)&&q.range.length===2&&q.range.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=lengthOf(s)),'请重新设置节目入出点。')
 const [lo,hi]=voiceRange(s,q)
 assert(hi>lo&&hi-lo<=s.fps*14401,'请在 4 小时以内的有效机位画面中导播。')
 const live=angles.filter(t=>t.cam!==q.wide)
 if(q.mode==='split')assert(live.length===2,'左右分录需要两台发言机位，第三台可指定为全景。')
 for(const [i,t] of angles.entries()){
   const mic=q.mics[i]
   assert(mic&&mic.angle===t.cam&&Number.isInteger(mic.lane)&&mic.lane>=-1&&Number.isInteger(mic.stream)&&mic.stream>=0&&Number.isInteger(mic.channel)&&mic.channel>=-1&&any(mic.trim,-30,30),'话筒映射或电平设置不正确。')
   const relevant=t.clips.filter(c=>within(c,lo,hi))
   for(const c of relevant){
      const a=mediaBy(p,c.asset)
      assert(a&&a.kind==='video'&&!a.offline&&!a.changed&&!c.adjustment&&!c.freeze,'请检查机位 '+t.cam+' 的原片或定格。')
   }
   if(t.cam===q.wide||!relevant.length)continue
   const lane=assigned(s,mic)
   assert(lane,'机位 '+t.cam+' 没有对应的音源。')
   const reads=lane.clips.filter(c=>c.start<hi&&end(c)>lo&&c.asset)
   assert(reads.length,'机位 '+t.cam+' 对应的音轨在分析范围内没有片段。')
   for(const c of reads){
      const a=mediaBy(p,c.asset)
      assert(a&&a.audio&&!a.offline&&!a.changed,'机位 '+t.cam+' 缺少有效原声，请改用独立录音或主录音。')
      const stream=streamInfo(a)[mic.stream]
      assert(stream&&mic.channel<stream.channels,'机位 '+t.cam+' 的录音没有指定的音流或声道，请重新分配。')
   }
 }
 if(q.mode==='split'){
    const pair=q.mics.filter(m=>m.angle!==q.wide)
    assert(pair[0].lane===pair[1].lane&&pair[0].lane>=0&&pair[0].stream===pair[1].stream&&pair[0].channel!==pair[1].channel&&pair.every(m=>m.channel===0||m.channel===1),'左右分录需要把同一音轨的左、右声道各指定给一台机位。')
 }
 return [lo,hi] as [number,number]
}
function cover(t:Track,a:number,b:number){return t.clips.find(c=>!c.hidden&&c.start<=a&&end(c)>=b)}
export function geometry(s:Sequence,q:VoiceSet):VoiceGeometry{
 const [from,to]=voiceRange(s,q),angles=cameras(s),pg=program(s)!
 const slots=angles.map(t=>({angle:t.cam!,spans:t.clips.filter(c=>within(c,from,to)).map(c=>[Math.max(c.start,from),Math.min(to,end(c))] as [number,number]).sort((a,b)=>a[0]-b[0])}))
 const previous:Shot[]=[],blocked:[number,number][]=[]
 const original=pg.clips.filter(c=>c.start<to&&end(c)>from).sort((a,b)=>a.start-b.start)
 for(const [i,c] of original.entries()){
    if(i&&end(original[i-1])>c.start)throw Error('节目上有重叠片段，请在没有叠化的节目区间重新导播。')
    const a=Math.max(c.start,from),b=Math.min(end(c),to)
    const angle=angles.find(t=>t.clips.some(q=>q.asset===c.asset&&q.start<=a&&end(q)>=b&&Math.abs(frameAt(q,a,s.fps)-frameAt(c,a,s.fps))<.5/s.fps))?.cam||0
    const fixed=!!(c.locked||c.group||c.joinTo||c.seam||c.hidden||!c.muted||!angle)
    previous.push({from:a,to:b,angle,reason:fixed?'fixed':'remain',score:0})
    if(fixed)blocked.push([a,b])
 }
 return {fps:s.fps,from,to,slots,previous,blocked}
}
export function clipBound(s:Sequence,k:Shot){
 const t=cameras(s).find(t=>t.cam===k.angle)
 return t&&cover(t,k.from,k.to)
}
export function pickCamera(s:Sequence,shot:Shot,angle:number){
 return shot.reason!=='fixed'&&!!clipBound(s,{...shot,angle})
}
export function voiceSheetValid(s:Sequence,q:VoiceSet,cuts:Shot[]){
 const {from,to,blocked}=geometry(s,q)
 assert(Array.isArray(cuts)&&cuts.length&&cuts.length<50000,'未找到可导播的镜头或镜头数量过多。')
 let last=from,guard=0
 const index=cameras(s)
 for(const shot of cuts){
   assert(shot&&Number.isSafeInteger(shot.from)&&Number.isSafeInteger(shot.to)&&shot.to>shot.from&&shot.from===last&&shot.to<=to&&Object.hasOwn(cueReasons,shot.reason),'节目镜头有空档、重叠或越界。')
   const keep=blocked[guard]
   if(shot.reason==='fixed'){
      assert(keep&&keep[0]===shot.from&&keep[1]===shot.to,'不能修改受保护的节目片段。')
      guard++
   }else{
      assert(!keep||shot.to<=keep[0],'新镜头会覆盖受保护的节目片段。')
      const t=index.find(t=>t.cam===shot.angle)
      assert(t&&cover(t,shot.from,shot.to),'机位 '+shot.angle+' 没有覆盖整个镜头。')
   }
   last=shot.to
 }
 assert(last===to&&guard===blocked.length,'节目未覆盖导播区间或遗漏受保护片段。')
}
/** Always make a new sequence. Leave the original camera tracks, timing,
 * clip locks, master recording, subtitles and gain automation alone. */
export function programCut(s:Sequence,q:VoiceSet,cuts:Shot[],name:string){
 voiceSheetValid(s,q,cuts)
 const [from,to]=voiceRange(s,q),copy=seqClone(s,name),pg=program(copy)!
 const trackList=cameras(copy)
 const keep:Clip[]=[],locked=new Set(cuts.filter(r=>r.reason==='fixed').map(e=>e.from))
 const piece=(c:Clip,a:number,b:number)=>{
   const shot=sliceClip(c,a,b,s.fps,uid())
   if(a!==c.start){shot.fadeIn=0;delete shot.audioIn;delete shot.wipeIn}
   if(b!==end(c)){shot.fadeOut=0;delete shot.audioOut;delete shot.wipeOut}
   return shot
 }
 for(const c of pg.clips){
   if(c.start>=to||end(c)<=from||locked.has(Math.max(c.start,from))){keep.push(c);continue}
   if(c.start<from)keep.push(piece(c,c.start,from))
   if(end(c)>to)keep.push(piece(c,to,end(c)))
 }
 const ordered=pg.clips.slice().sort((a,b)=>a.start-b.start)
 let cursor=0
 for(const next of cuts){
    if(next.reason==='fixed')continue
    const lane=trackList.find(t=>t.cam===next.angle)!
    const cam=cover(lane,next.from,next.to)!
    while(cursor<ordered.length&&end(ordered[cursor])<=next.from)cursor++
    const old=ordered[cursor]
    // Retain existing corrections if this segment uses the same camera.
    const parent=old&&old.start<=next.from&&end(old)>=next.to&&old.asset===cam.asset&&Math.abs(frameAt(cam,next.from,s.fps)-frameAt(old,next.from,s.fps))<.5/s.fps&&Math.abs(old.speed-cam.speed)<1e-7?old:cam
    const layer=piece(parent,next.from,next.to)
    layer.hidden=false;layer.muted=true;layer.locked=false;delete layer.group;delete layer.joinTo;delete layer.seam
    keep.push(layer)
 }
 pg.clips=keep.sort((a,b)=>a.start-b.start)
 assert(lengthOf(copy)===lengthOf(s),'节目长度发生变化，已停止导播。')
 return copy
}
