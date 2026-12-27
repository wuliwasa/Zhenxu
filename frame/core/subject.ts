import {type Asset,type Clip,assert,clamp,tc} from './model'
import type {Portrait} from './portrait'
import {type Point,type Region,validRegion} from './review'
export type Spot=[number,number,0|1]
export type Brush={keep:boolean;radius:number;line:Point[]}
export type Seed={time:number;automatic?:boolean;activeRange?:[number,number];points:Spot[];strokes:Brush[];box?:Region;choice?:0|1|2;empty?:boolean}
export const relayModes={flow:'仅跟踪',adaptive:'自动校正',detail:'精细校正',frame:'逐帧识别'}
export type Relay=keyof typeof relayModes
export const treatmentNames={isolate:'抠出透明层',alpha:'黑白遮罩',blur:'柔焦虚化',mosaic:'马赛克',mute:'去色',shade:'压暗',color:'纯色覆盖',neon:'轮廓发光',repair:'移除与修补'}
export type Operation=keyof typeof treatmentNames
export type Treatment={op:Operation;power:number;color:string;span:number}
export const plainTreatment:Treatment={op:'isolate',power:60,color:'#44eed5',span:24}
export function validTreatment(t:Treatment){
 return !!t&&typeof t.op==='string'&&Object.hasOwn(treatmentNames,t.op)&&typeof t.color==='string'&&/^#[a-f0-9]{6}$/i.test(t.color)&&Number.isInteger(t.power)&&t.power>=1&&t.power<=100&&Number.isInteger(t.span)&&t.span>=1&&t.span<=90
}
export function treatmentTitle(o:{subject?:Subject;invert:boolean}){
 const t=o.subject?.treatment?.op
 if(!o.subject)return o.invert?'移除人像':'提取人像'
 if(!t||t==='isolate')return o.invert?'排除物体':'提取物体'
 return (o.invert?'背景':'物体')+' · '+treatmentNames[t]
}
export type Subject={mode:Relay;recover?:1|2;anchors:Seed[];treatment?:Treatment}
export type FrameSeed=Seed&{f:number}
export type WeakSpot={f:number;end:number;reason:'lost'|'cut'|'unstable'|'weak'|'fill'}
export const weakLabels={lost:'没有找到目标',cut:'画面可能切换',unstable:'遮挡或快速运动',weak:'轮廓把握偏低',fill:'缺少足够的背景参考'}
export type PickResult={url:string;result?:string;coverage:number;score?:number;chosen?:number;views?:string[];scores?:number[];edge?:boolean;source?:boolean}
export const blankSeed=(time:number):Seed=>({time,points:[],strokes:[]})
export const hasSeed=(s?:Seed)=>!!s&&(s.empty||!!s.box||s.points.some(v=>v[2]===1)||s.strokes.some(v=>v.keep))
const unit=(x:number)=>Number.isFinite(x)&&x>=0&&x<=1
const coord=(v:number[],len=2)=>Array.isArray(v)&&v.length===len&&unit(v[0])&&unit(v[1])
export function validSeed(k:Seed){
 return !!k&&Number.isFinite(k.time)&&k.time>=0&&k.time<=1e8&&
   (k.automatic==null||typeof k.automatic==='boolean')&&
   (k.activeRange==null||k.automatic&&Array.isArray(k.activeRange)&&k.activeRange.length===2&&k.activeRange.every(n=>Number.isFinite(n)&&n>=0&&n<=1e8)&&k.activeRange[0]<=k.time+1e-6&&k.activeRange[1]>k.time-1e-6)&&
   (k.choice==null||[0,1,2].includes(k.choice))&&
   (k.empty==null||typeof k.empty==='boolean')&&
   (k.box==null||validRegion(k.box)&&k.box[2]>=.001&&k.box[3]>=.001)&&
   Array.isArray(k.points)&&k.points.length<=80&&k.points.every(q=>coord(q,3)&&(q[2]===0||q[2]===1))&&
   Array.isArray(k.strokes)&&k.strokes.length<=150&&k.strokes.every(j=>!!j&&typeof j.keep==='boolean'&&unit(j.radius)&&j.radius>0&&j.radius<=.4&&Array.isArray(j.line)&&j.line.length>0&&j.line.length<=2048&&j.line.every(pt=>coord(pt)))
}
export function validSubject(v:Subject){
 if(!v||v.recover!=null&&(![1,2].includes(v.recover)||v.mode==='flow')||v.treatment!=null&&!validTreatment(v.treatment)||!Object.hasOwn(relayModes,v.mode)||!Array.isArray(v.anchors)||!v.anchors.length||v.anchors.length>240)return false
 let points=0
 for(let n=0;n<v.anchors.length;n++){
   const k=v.anchors[n]
   if(!validSeed(k)||!hasSeed(k)||n&&k.time<=v.anchors[n-1].time)return false
   for(const pen of k.strokes)points+=pen.line.length
   if(points>50000)return false
 }
 return v.anchors.some(k=>!k.empty)
}
/** Physical source seconds let a trimmed clip keep its original corrections. */
export function frameSeed(o:Portrait,second:number){
 return Math.round((second-o.first)*o.fps)
}
export function seedTime(o:Portrait,f:number){
 return o.first+clamp(Math.round(f),0,o.count-1)/o.fps
}
export function anchorFrame(o:Portrait,c:Clip,seqFps:number,offset:number){
 if(c.freeze||o.count<=1)return 0
 return clamp(Math.round(offset*c.speed/seqFps*o.fps),0,o.count-1)
}
export function clipPosition(o:Portrait,c:Clip,seqFps:number,f:number){
 return clamp(Math.round(f*seqFps/c.speed/o.fps),0,c.len-1)
}
export function seedFrames(v:Subject,o:Portrait):FrameSeed[]{
 const frames=new Map<number,FrameSeed>()
 for(const k of v.anchors){
   const f=frameSeed(o,k.time)
   if(f>=0&&f<o.count)frames.set(f,{...k,f})
 }
 return [...frames.values()].sort((a,b)=>a.f-b.f)
}
export function checkedFrames(o:Portrait){
 assert(o.subject&&validSubject(o.subject),'请在目标上点一下、画框或用保留笔涂抹。最多 240 个参考帧、5 万个画笔采样点。')
 const keys=seedFrames(o.subject,o)
 assert(keys.length===o.subject.anchors.length&&keys.some(k=>!k.empty),'参考帧已经超出该片段，请重新放置')
 return keys
}
export function subjectSize(a:Pick<Asset,'w'|'h'>,quality:number){
 const scale=Math.min(1,({256:640,384:1024,512:1536}[quality]||1024)/Math.max(a.w,a.h))
 const dim=(n:number)=>Math.min(1536,Math.max(16,Math.round(n*scale)))
 return {w:dim(a.w),h:dim(a.h)}
}
export function subjectScratch(o:Portrait,w:number,h:number){
 if(!o.subject)return 0
 const anchors=seedFrames(o.subject,o)
 let n=anchors[0]?.f||0
 for(let i=1;i<anchors.length;i++)n=Math.max(n,Math.ceil((anchors[i].f-anchors[i-1].f)/2)+3)
 return Math.min(n,o.count)*w*h*4+1024*1024*16
}
/** Reserve room for a bounded temporal window, never a whole uncompressed film. */
export function sourceAudioBytes(a:Pick<Asset,'audio'|'streams'>,o:Portrait){
 if(!a.audio)return 0
 const channels=a.streams?.reduce((total,s)=>total+s.channels,0)||2
 return Math.ceil(o.count/o.fps*48000*3.05*channels)
}
export function selectionBytes(a:Pick<Asset,'w'|'h'|'audio'|'streams'>,o:Portrait){
 const {w,h}=subjectSize(a,o.quality)
 const t=o.subject?.treatment
 const count=Math.min(o.count,2*(t?.span||0)+1)
 const buffer=a.w*a.h*4*count
 const reserve=t?.op==='repair'&&buffer>256*1024**2?buffer:0
 return Math.ceil(o.count*(a.w*a.h*1.8+w*h*(o.subject?.recover?1.08:.72))+sourceAudioBytes(a,o)+subjectScratch(o,w,h)+reserve)
}
export function changeSeed(keys:Seed[],o:Portrait,f:number,next?:Seed){
 const list=keys.filter(k=>frameSeed(o,k.time)!==f)
 if(next)list.push({...next,time:seedTime(o,f)})
 return list.sort((a,b)=>a.time-b.time)
}
export function captionWarnings(o:Portrait,marks:WeakSpot[]){
 if(!marks.length)return ''
 return '请复查 '+marks.length+' 处 · '+marks.slice(0,4).map(t=>tc(t.f,o.fps)+' '+weakLabels[t.reason]).join('、')
}
export function fineLine(prev:Point[],to:Point,size:number){
 if(prev.length>=2048)return prev
 const last=prev[prev.length-1]
 if(last&&Math.hypot(last[0]-to[0],last[1]-to[1])<Math.max(.0004,size*.13))return prev
 return [...prev,to]
}

export type TrialFrame={url:string;stored:string;effect?:string}
export type TrackingTrial={first:number;recovered?:number[];count:number;frames:TrialFrame[];weak:WeakSpot[];reference?:number}
export function trialSection(o:Portrait,focus:number){
 const anchors=checkedFrames(o)
 const count=Math.min(o.count,Math.max(12,Math.min(72,Math.round(o.fps*2))))
 const visible=anchors.filter(t=>!t.empty)
 const closest=visible.reduce((a,b)=>Math.abs(a.f-focus)<=Math.abs(b.f-focus)?a:b)
 const left=Math.max(0,closest.f-count+1)
 const right=Math.min(closest.f,o.count-count)
 const wanted=clamp(Math.round(focus-(count-1)/2),left,right)
 const first=seedTime(o,wanted)
 const keys=anchors.filter(t=>t.f>=wanted&&t.f<wanted+count).map(({f,...k})=>({...k,time:first+(f-wanted)/o.fps}))
 const plan:Portrait={...o,first,count,subject:{...o.subject!,anchors:keys}}
 return {offset:wanted,plan}
}
