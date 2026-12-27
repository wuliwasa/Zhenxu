import {active,assert,clamp,end,lengthOf,mediaBy,type Asset,type Project,type Sequence} from '../core/model'
import {referenceSequence} from '../core/conform'
import {cameraCode,type Inspection,type Review,validReview} from '../core/review'
import {captureSignal,holdSignal,releaseSignal} from './signal'
import {readSignal,type RawSignal} from '../core/signal'
import {lens} from '../core/portrait'
import {type Projects,checkAssets} from './projects'
import {monitorURL} from './monitor-png'
import {address} from './time-index'
import {log,abortError} from './system'
import {extractJPEG} from './media'
import {frame} from './render'
type Request={at:number;short?:number;clip?:string;rev?:number;asset?:string;review?:Review;measure?:[number,number]}
function assets(doc:Project,seq:Sequence,n:number){
 const used=new Set(seq.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(k=>!k.hidden&&k.start<=n&&end(k)>n).map(k=>k.asset)))
 return doc.media.filter(k=>used.has(k.id))
}
async function ready(list:Asset[]){
 const items=list.map(a=>({...a}))
 await checkAssets(items)
 return items.every(a=>!a.offline&&!a.changed)
}
function allowed(a:Asset|undefined,t:number){return !!a&&(a.kind==='image'||a.kind==='video'&&t>=0&&t<a.duration)}
let fetching:AbortController|undefined
export async function inspect(projects:Projects,x:Request):Promise<Inspection>{
 const p=projects.require(),s=active(p),at=x.at,ref=x.review||{}
 assert(Number.isInteger(at)&&at>=0&&at<lengthOf(s),'选择有效的对比帧')
 assert(validReview(ref),'复核记录无效')
 fetching?.abort();if(!x.measure)releaseSignal()
 const owner=fetching=new AbortController(),signal=owner.signal
 function guard(){
  if(signal.aborted)throw abortError()
  assert(projects.p?.id===p.id&&projects.p.revision===p.revision,'工程已变更，请重新对比')
 }
 const short=clamp(Number(x.short)||540,80,2160)
 const size=(seq:Sequence)=>Math.max(1,Math.min(short,seq.w,seq.h,Math.floor(4096*Math.min(seq.w,seq.h)/Math.max(seq.w,seq.h))))
 const visible=s.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.slice().reverse().filter(c=>c.asset&&c.start<=at&&end(c)>at&&!c.hidden))
 const items=new Map(p.media.map(y=>[y.id,y])),root=(k:typeof visible[number])=>lens(items,mediaBy(p,k.asset))
 const c=visible.find(y=>y.id===x.clip)||visible.find(y=>x.asset&&(y.asset===x.asset||root(y).root?.id===x.asset))||visible[0]
 const chain=lens(items,c&&items.get(c.asset||'')),origin=chain.root
 const originalT=c?chain.toSource(c.offset+(c.freeze?0:(at-c.start)/s.fps*c.speed)):0
 const a=ref.original?items.get(ref.original):origin,b=ref.previous?items.get(ref.previous):undefined
 const sourceTime=a?.kind==='image'?0:ref.original?(at+(ref.shiftA||0))/s.fps:originalT
 const prevTime=b?.kind==='image'?0:(at+(ref.shiftB||0))/s.fps
 const before=!ref.previous&&x.rev&&x.rev!==p.revision?await projects.version(x.rev):undefined
 guard()
 const oldAssets=new Map(before?.media.map(y=>[y.id,y]))
 const oldAsset=(k:typeof c)=>oldAssets.get(k.asset||'')
 const oldTime=(k:typeof c)=>lens(oldAssets,oldAsset(k)).fromSource(originalT)
 const same=(k:typeof c)=>!!origin&&k.type==='video'&&lens(oldAssets,oldAsset(k)).root?.hash===origin.hash
 const previous=ref.program&&before?(before.sequences.find(t=>t.id===s.id)||active(before)):before?.sequences.find(t=>t.id===s.id)||before&&active(before).tracks.some(t=>t.clips.some(same))&&active(before)||
   before?.sequences.find(t=>t.tracks.some(k=>k.clips.some(same)))||before&&active(before)
 const candidates=previous?.tracks.filter(t=>!t.hidden&&t.type==='video').flatMap(t=>t.clips.filter(k=>!k.hidden&&same(k)&&
   (k.freeze?Math.abs(oldTime(k)-k.offset)<1e-5:oldTime(k)+.00001>=k.offset&&oldTime(k)<k.offset+k.len/previous.fps*k.speed)))||[]
 const hit=candidates.find(k=>k.id===c?.id)||candidates.sort((l,r)=>Math.abs(l.start-at)-Math.abs(r.start-at))[0]
 const oldAt=ref.program?at+(ref.shiftB||0):hit&&previous?clamp(hit.freeze?at:hit.start+Math.round((oldTime(hit)-hit.offset)*previous.fps/hit.speed),hit.start,end(hit)-1):previous?Math.round(at*previous.fps/s.fps):at
 const ok=before&&previous&&oldAt>=0&&lengthOf(previous)>oldAt
 const [currentOK,sourceOK,oldOK]=await Promise.all([ready(assets(p,s,at)),a&&ready([a]),b?ready([b]):ok&&ready(assets(before!,previous!,oldAt))])
 guard()
 const planes:(RawSignal|undefined)[]=[undefined,undefined,undefined]
 const deep=async(i:number,info:Parameters<typeof captureSignal>[0],q:number)=>{
   try{
     const taken=await captureSignal(info,q,signal)
     planes[i]=taken.raw
     return taken.url
   }catch(e){if(!signal.aborted)log('高位深取帧',e)}
 }
 const render=(i:number,p:Project,seq:Sequence,at:number)=>ref.meter?deep(i,{p,s:seq,at,noCaptions:ref.noCaptions},size(seq)):snap(()=>frame(p,at,size(seq),signal,seq,true,false,!ref.noCaptions))
 const snap=async(fn:()=>Promise<Buffer>)=>{try{return monitorURL(await fn())}catch(e){if(!signal.aborted)log('取帧',e)}}
 const capture=(i:number,a:Asset,t:number)=>{
  if(ref.meter)return deep(i,{a,time:t},short)
  const scale=Math.min(1,short/Math.min(a.w,a.h),4096/Math.max(a.w,a.h))
  return snap(()=>extractJPEG(a,t,Math.max(2,Math.round(a.w*scale)),Math.max(2,Math.round(a.h*scale)),signal,a.path,true))
 }
 const [index,indexB,source,old,current]=await Promise.all([
   sourceOK&&allowed(a,sourceTime)?address(a,sourceTime):{sourceFrame:0,pts:false},
   b&&oldOK&&allowed(b,prevTime)?address(b,prevTime):undefined,
   sourceOK&&allowed(a,sourceTime)?capture(0,a!,sourceTime):undefined,
   oldOK?(b?(allowed(b,prevTime)?ref.program&&b.kind==='video'?render(1,p,referenceSequence(s,b),at+(ref.shiftB||0)):capture(1,b,prevTime):undefined):render(1,before!,previous!,oldAt)):undefined,
   currentOK?render(2,p,s,at):undefined])
 guard()
 const difference=previous&&hit&&origin?.kind==='video'?Math.abs(lens(oldAssets,oldAsset(hit)).toSource(hit.offset+(hit.freeze?0:(oldAt-hit.start)*hit.speed/previous.fps))-originalT):0
 const missing=[ref.original&&!source?'原片'+(!a?'已移除':!sourceOK?'离线或已更改':!allowed(a,sourceTime)?'超出时长':'取帧失败'):'',
    ref.previous&&!old?'对照素材'+(!b?'已移除':!oldOK?'离线或已更改':!allowed(b,prevTime)?'超出时长':'取帧失败'):'',
    !current?'当前画面不可用':''].filter(Boolean).join(' · ')
 const readout=x.measure&&ref.meter&&planes[2]?readSignal({at:x.measure,diameter:ref.meter,token:''},planes,s.w):undefined
 const token=!x.measure&&ref.meter&&planes[2]?holdSignal(p,s.w,planes):undefined
 return {token,readout,source,old,current,oldFrame:indexB?.sourceFrame??oldAt,oldFps:b?b.fps||s.fps:previous?.fps,oldPts:indexB?.pts,
   sourceCode:source?cameraCode(a,index.sourceFrame):undefined,oldCode:indexB&&cameraCode(b,indexB.sourceFrame),referenceName:b?.name,
   at,matched:!ref.program&&!ref.original&&!!hit&&!!old,delta:difference,vfr:a?.vfr,asset:a?.id,sourceTime,...index,name:a?.name,rev:p.revision,clip:c?.id,
   offline:!currentOK||!!a&&!sourceOK||(!!b||!!ok)&&!oldOK,missing}
}
