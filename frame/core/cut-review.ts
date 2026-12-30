import {atKey,dimensions,end,fades,frameAt,sorted,type Asset,type Clip,type Project,type Sequence} from './model'
import {sidePanel} from './shot-review'
import {mixOf,speaking} from './sound'

type Flag={code:string;frame:number;stop:number;message:string;blocking:boolean}
const visible=(c:Clip)=>!c.hidden&&(c.keys.length?c.keys.some(k=>k.opacity>0):c.opacity>0)
const plain=(a:Asset)=>a.kind==='video'&&!a.compound&&!a.reference&&!a.changed&&!a.offline&&!a.warp&&!a.alpha
const transition=(c:Clip)=>!!(c.seam||c.joinTo||c.fadeIn||c.fadeOut||c.wipeIn||c.wipeOut)
function preceding(list:Clip[],frame:number){
 let lo=0,hi=list.length
 while(lo<hi){const mid=(lo+hi)>>>1;if(list[mid].start<=frame)lo=mid+1;else hi=mid}
 return list[lo-1]
}
// Only static opaque coverage suggests a problem. A subject's actual position
// and the purpose of a comparison must still be checked in the composite.
function central(c:Clip,a:Asset,s:Sequence,frame:number){
 if(c.mask.shape!=='none'||c.bindings?.length||c.keyer?.enabled||c.pins?.length||c.rig||c.roto?.length||
   c.blend&&c.blend!=='normal'||a.alpha||a.layer||a.art||a.world||a.portrait||a.compound||a.figure)return false
 const local=frame-c.start,k=atKey(c,local),v=fades(c,local)
 if(k.rotation||k.opacity*v.alpha<.85||v.wipe<1||v.open<1||v.circle<1||v.diagonal<1||v.slide)return false
 const d=dimensions(c,a,s.w,s.h),w=d.w*k.scale/s.w,h=d.h*k.scale/s.h
 const left=Math.max(0,k.x-w/2),right=Math.min(1,k.x+w/2),top=Math.max(0,k.y-h/2),bottom=Math.min(1,k.y+h/2)
 return left<=.42&&right>=.58&&top<=.34&&bottom>=.5&&(right-left)*(bottom-top)<.70
}

/** Findings from timeline timing and geometry. No file reads, inference
 * about what a person was saying, or automatic changes to the original. */
export function cutReview(p:Project,s:Sequence):{flags:Flag[]}{
 const flags:Flag[]=[],media=new Map(p.media.map(a=>[a.id,a])),fps=s.fps
 const add=(code:string,frame:number,stop:number,message:string,blocking=false)=>{
   flags.push({code,frame,stop,message,blocking})
 }
 const mattes=new Set(s.tracks.map(t=>t.matte?.source).filter(Boolean))
 const shown=s.tracks.filter(t=>!t.hidden&&!mattes.has(t.id))
 const fixed=new Set<string>()
 for(const t of shown)for(const c of t.clips)if(t.locked||c.locked)fixed.add(c.id)
 const lanes=shown.filter(t=>t.type==='video').map(t=>({t,clips:sorted(t.clips.filter(c=>
   visible(c)&&!c.audioOnly&&!c.adjustment&&!!c.asset&&media.has(c.asset)))})).filter(l=>l.clips.length)
 const base=lanes.at(-1)
 if(!base)return {flags}
 const main=base.clips
 const overlays=sorted(lanes.slice(0,-1).flatMap(l=>l.clips))
 const upperEnd:number[]=[]
 for(const c of overlays)upperEnd.push(Math.max(upperEnd.at(-1)??0,end(c)))
 function layered(lo:number,hi:number){
   let l=0,r=overlays.length
   while(l<r){const mid=(l+r)>>>1;if(overlays[mid].start<hi)l=mid+1;else r=mid}
   return l>0&&upperEnd[l-1]>lo
 }
 // Include cutaways, held frames and full title cards. A dialogue subtitle
 // on its own is not enough to cover a missing frame of the picture.
 const titles=shown.filter(t=>t.type==='text').flatMap(t=>t.clips.filter(c=>visible(c)&&!c.caption&&c.text?.trim()))
 let prev:Clip|undefined
 for(const c of sorted([...main,...overlays,...titles])){
   if(!prev&&c.type==='video'&&c.start>0&&!fixed.has(c.id))
     add('gap',0,c.start,'片头有 '+c.start+' 帧没有画面。检查是否故意留黑，避免先听到半句才见到人物。')
   if(prev&&c.start>end(prev)&&prev.type==='video'&&c.type==='video'&&!(fixed.has(prev.id)&&fixed.has(c.id))){
     const n=c.start-end(prev),flash=n<=Math.ceil(fps*.1)
     add('gap',end(prev),c.start,'两镜之间有 '+n+' 帧没有画面。核对合成帧，意外空档优先延长相邻清晰镜头，别挪动原声。',
       flash&&!prev.fadeOut&&!c.fadeIn&&!fixed.has(prev.id)&&!fixed.has(c.id))
   }
   if(!prev||end(c)>end(prev))prev=c
 }
 if(prev&&!fixed.has(prev.id)&&prev.type==='video'){
   let tail=end(prev)
   for(const t of shown){
     if(t.type==='audio'&&!t.muted&&s.masterDb+t.db>-60)
       for(const c of t.clips)if(!c.hidden&&speaking(c)&&media.get(c.asset!)?.audio)tail=Math.max(tail,end(c))
     if(t.type==='text')for(const c of t.clips)if(c.caption&&visible(c)&&c.text?.trim())tail=Math.max(tail,end(c))
   }
   if(tail-end(prev)>=fps*.15)add('gap',end(prev),tail,'画面已结束，尾部仍有声音或字幕。核对最后一句，保留有意留黑，避免配乐单独拖尾。')
 }
 if(base.t.matte||base.t.cam!=null)return {flags}

 // Collapse straight-through splits before testing repetition. Crop/zoom
 // edits cannot turn a rewind into a new action. Only inspect near neighbours.
 const runs:Clip[]=[]
 for(const c of main){
   const last=runs.at(-1)
   if(last&&last.asset===c.asset&&end(last)===c.start&&last.speed===c.speed&&!last.freeze&&!c.freeze&&
     !last.repair&&!c.repair&&!transition(last)&&!transition(c)&&fixed.has(last.id)===fixed.has(c.id)&&
     Math.abs(frameAt(last,c.start,fps)-c.offset)*fps<.55*c.speed){
     runs[runs.length-1]={...last,len:last.len+c.len}
   }else runs.push(c)
 }
 for(let i=0;i<runs.length;i++){
   const c=runs[i],a=media.get(c.asset!)!,left=runs[i-1],right=runs[i+1]
   if(c.repair||fixed.has(c.id)||c.freeze)continue
   if(left&&right&&c.len<=Math.ceil(fps*.1)&&end(left)===c.start&&end(c)===right.start&&
     !transition(c)&&!layered(c.start,end(c))&&left.len>=fps*.4&&right.len>=fps*.4){
     add('flash',c.start,end(c),'两段较长镜头中夹着 '+c.len+' 帧闪切。逐帧看前后动作，清掉误留的碎片，保留有意的闪白或冲击。')
   }
   if(!plain(a))continue
   for(let j=i-1;j>=Math.max(0,i-2);j--){
     const b=runs[j],other=media.get(b.asset!)!
     if(c.start-end(b)>fps*1.6||b.freeze||b.repair||!plain(other))continue
     const same=a.id===other.id||!!a.hash&&a.hash===other.hash||!!a.packedSHA&&a.packedSHA===other.packedSHA
     if(!same&&(!a.sample||a.sample!==other.sample||a.size!==other.size))continue
     // A dissolve may show both handles at once. Ignore the shared time.
     const priorEnd=frameAt(b,Math.min(c.start,end(b)),fps)
     const from=Math.max(c.offset,b.offset),to=Math.min(frameAt(c,end(c),fps),priorEnd)
     if(to-from>=.30){
       // First included / excluded frame for fractional offsets and retimes.
       const at=c.start+Math.ceil((from-c.offset)*fps/c.speed-1e-6)
       const stop=Math.min(end(c),c.start+Math.ceil((to-c.offset)*fps/c.speed-1e-6))
       const before=b.start+Math.ceil((from-b.offset)*fps/b.speed-1e-6)
       if(stop-at<fps*.16)continue
       const block=same&&to-from>=.5&&(to-from)/Math.max(c.speed,b.speed)>=.32&&!fixed.has(b.id)&&
         !transition(b)&&!transition(c)&&!layered(before,Math.ceil(before+(to-from)*fps/b.speed))&&!layered(at,stop)
       add('replay',at,stop,(same?'重复使用':'相似素材疑似重复使用')+'了第 '+before+' 帧起的 '+(to-from).toFixed(2)+' 秒原片。对照两次动作，保留一次完整动作，换入反应或细节，别靠放大重播。',block)
       break
     }
     if(j===i-1&&same&&c.start===end(b)&&!transition(b)&&!transition(c)&&priorEnd-c.offset>=.45&&
       !layered(c.start,end(c))){
       add('jump-back',c.start,end(c),'相邻镜头回到原片更早的位置。核对动作先后，若非有意倒叙，请按动作接续。')
     }
   }
 }

 // Sample a sustained overlap, not a wipe entering or leaving the frame.
 for(const {t,clips} of lanes.slice(0,-1)){
   if(t.matte||t.cam!=null||t.locked)continue
   for(const c of clips){
     if(c.locked||c.repair||c.seam||c.joinTo)continue
     const mid=c.start+Math.floor((c.len-1)/2),under=preceding(main,mid)
     if(!under||end(under)<=mid||atKey(under,mid-under.start).opacity<.85)continue
     const a=media.get(c.asset!)!,d=Math.floor(c.len*.22),points=[mid-d,mid,mid+d]
     if(c.len<fps*.55){
       if(c.len<=Math.ceil(fps*.08)&&plain(a)&&!transition(c)&&!c.keys.length&&c.opacity>=.9&&
         !c.effects?.length&&!c.optics?.length&&!c.group&&c.mask.shape==='none'&&c.scale>=.8&&c.asset!==under.asset)
         add('flash',c.start,end(c),'叠画仅出现 '+c.len+' 帧。核对是否误留补镜，逐帧确认前后画面，避免无关画面一闪而过。')
       continue
     }
     if(c.keys.length){
       const k=atKey(c,mid-c.start)
       if(points.some(f=>{
         const v=atKey(c,f-c.start)
         return Math.hypot(v.x-k.x,v.y-k.y)>.12||Math.abs(v.scale-k.scale)>.15
       }))continue
     }
     if(points.every(f=>sidePanel(c,a,s,f)))
       add('split',mid,end(c),'画面长时间并排。没有明确比较对象时，保留原声并依次全屏展示，核对脸、手和题字是否被切掉。')
     else if(points.every(f=>central(c,a,s,f)))
       add('occlusion',mid,end(c),'不透明叠画覆盖主画面中心。核对是否挡脸或盖住动作，必要时改成全屏补镜或移到空处。')
   }
 }

 // Compare detached original audio at both ends. Constant offsets and
 // speed drift need different repairs. Voice-over and J/L cuts can be valid.
 const audio=new Map<string,Clip[]>()
 for(const t of shown){
   if(t.type!=='audio'||t.muted||t.db+s.masterDb<=-60||['music','foley'].includes(mixOf(t).role))continue
   for(const c of t.clips){
     if(!c.asset||c.hidden||!speaking(c))continue
     let list=audio.get(c.asset)
     if(!list)audio.set(c.asset,list=[])
     list.push(c)
   }
 }
 for(const list of audio.values())sorted(list)
 for(const c of main){
   const list=audio.get(c.asset!),source=media.get(c.asset!)!
   if(!list||!source.audio||!plain(source)||c.freeze||c.repair||!c.muted&&!base.t.muted)continue
   const a=preceding(list,c.start+Math.floor((c.len-1)/2))
   if(!a||fixed.has(c.id)&&fixed.has(a.id))continue
   const start=Math.max(c.start,a.start),stop=Math.min(end(c),end(a))
   if(stop-start<fps*.45)continue
   const diff=(f:number)=>frameAt(c,f,fps)-frameAt(a,f,fps)
   const first=diff(start),last=diff(stop-1),amount=Math.max(Math.abs(first),Math.abs(last))
   if(amount<.12||Math.min(Math.abs(first),Math.abs(last))>1.25&&!(a.start===c.start&&end(a)===end(c)))continue
   const points=[start,Math.floor((start+stop-1)/2),stop-1]
   if(Math.abs(first)+1e-6<Math.abs(last))points.reverse()
   const at=points.find(f=>!layered(f,f+1)&&Math.abs(diff(f))>=.12)
   if(at===undefined)continue
   add('sync',at,stop,'同源画面与分离原声相差约 '+Math.abs(diff(at)).toFixed(2)+' 秒。核对口型，'+
     (Math.abs(last-first)>.08?'先统一变速再对齐原声。':'校正入点。')+'若为有意旁白配画可保留。')
 }
 return {flags:flags.sort((a,b)=>a.frame-b.frame)}
}
