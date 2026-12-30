import {active,assert,atKey,clamp,end,frameAt,lengthOf,makeClip,mediaBy,seqClone,sorted,tc,track,uid,type Clip,type Project,type Track} from './model'
import {createAccent,usableForAccent} from './accent'
import {sliceClip,validate} from './edit'
import {unpack,pack,put,sample} from './spline'
import {type RecutRequest,canReplace,checkRequest,musicLane} from './recut-scope'

type Window={id:string;from:number;to:number}
export type Change=Window & (
 {kind:'detail'|'punch';x:number;y:number;strength:number}|
 {kind:'take';offset:number;asset?:string}|
 {kind:'roll';donor:string}|
 {kind:'duck'|'soften';amount:number}|
 {kind:'caption';before:string;after:string;readable?:boolean}|
 {kind:'readable'}
)
export type RecutPlan={request:RecutRequest;changes:Change[];summary:string;notes:string[];vision:boolean}

/** Insert exact curve boundaries, then touch only the interior of the selected
 * interval. A clip crossing either edge retains its original fades and offset. */
function easeDown(c:Clip,d:Window & {kind:'duck'|'soften';amount:number},fps:number){
 const key=d.kind==='duck'?'db':'opacity'
 const cap=key==='db'?24:1
 assert(Number.isFinite(d.amount)&&d.amount>0&&d.amount<=cap,'降低幅度无效。')
 const lanes=unpack(c),before=lanes[key]
 const l=d.from-c.start,r=d.to-c.start-1
 const pad=Math.min(Math.floor((r-l)/2),Math.max(1,Math.round(fps*(key==='db'?.14:.06))))
 const inAt=l===0?l:l+pad,outAt=r===c.len-1?r:r-pad
 let pts=before
 for(const f of new Set([l-1,inAt,outAt,r+1])){
   if(f>=0&&f<c.len)pts=put(pts,key,f,sample(before,key,f,c[key]))
 }
 let changed=false
 lanes[key]=pts.map(k=>{
   if(k.f<l||k.f>r)return k
   const w=Math.min(1,(k.f-l+1)/(inAt-l+1),(r-k.f+1)/(r-outAt+1))
   const v=key==='db'?Math.max(-60,k.v-d.amount*w):k.v*(1-d.amount*w)
   if(v!==k.v)changed=true
   return {...k,v,...(k.f<r?{arc:undefined}:{})}
 })
 // Guard against overshoot and hold points preventing the duck from starting.
 for(const k of lanes[key])if(k.f===l-1)delete k.arc
 assert(changed,'这一段已经静音或完全透明。')
 c.keys=pack(c,lanes)
}

/** An adjacent shot can extend into a selected neighbour using its media
 * handles. Sound remains on the original track (a split edit). */
export function handleAvailable(p:Project,left:Clip,right:Clip,extend:Clip,frames:number){
 const s=active(p),a=mediaBy(p,extend.asset)
 if(!a||a.kind!=='video'||left.asset===undefined||right.asset===undefined||end(left)!==right.start||
    left.fadeOut||right.fadeIn||left.joinTo||right.seam||extend.freeze||extend.steady||extend.effects?.length||extend.optics?.length||
    left.asset===right.asset&&Math.abs(frameAt(left,end(left),s.fps)-right.offset)<1/s.fps)return false
 if(extend===left)return frameAt(left,end(left)+frames,s.fps)<=a.duration+.000001
 return extend===right&&frameAt(right,right.start-frames,s.fps)>=0
}
function reframe(s:ReturnType<typeof active>,t:Track,c:Clip,d:Extract<Change,{kind:'detail'|'punch'}>){
 const v=createAccent(s,t,c,{op:'accent',kind:'push',id:c.id,start:d.from,len:d.to-d.from,x:d.x,y:d.y,strength:d.strength},sliceClip)
 if(d.kind==='punch'){
   // A straight cut into a tighter angle on the same performance. Keep the
   // original key timing and never move lips or sound relative to the source.
   const z=1.12+d.strength*.0025
   for(const k of v.keys){
     const original=atKey(c,v.start-c.start+k.f)
     k.x=clamp(.5+(original.x-.5)*z+(.5-d.x/100)*(z-1),-3,4)
     k.y=clamp(.5+(original.y-.5)*z+(.5-d.y/100)*(z-1),-3,4)
     k.scale=clamp(original.scale*z,.02,12)
     k.opacity=original.opacity
   }
   const first=v.keys[0]
   v.x=first.x;v.y=first.y;v.scale=first.scale;v.opacity=first.opacity
 }
 v.name=(d.kind==='punch'?'近景切入':'细节推近')+' · '+c.name.slice(0,96)
 v.note='局部重剪 · '+tc(d.from,s.fps)+' · 保留原声'
 return v
}
/** The planner never submits a project. This builder is the only way a draft is
 * materialized. Resolve ids against the captured revision, never current focus. */
export function buildRecut(p:Project,plan:RecutPlan,alternatives?:ReadonlySet<string>){
 const q=plan.request,source=active(p)
 const pool=new Map(checkRequest(p,q).map(b=>[b.clip.id,b]))
 assert(Array.isArray(plan.changes)&&plan.changes.length>0&&plan.changes.length<=512,'没有找到合适的剪点。请扩大选区或改一下要求。')
 const title=source.name.replace(/ · 重剪 \d+$/,'').slice(0,146)+' · 重剪 '
 let i=1
 while(p.sequences.some(s=>s.name===title+i))i++
 const seq=seqClone(source,title+i)
 const pairs=new Map<string,{dst:Track;c:Clip}>()
 source.tracks.forEach((t,j)=>t.clips.forEach((c,k)=>pairs.set(c.id,{dst:seq.tracks[j],c:seq.tracks[j].clips[k]})))
 const layers=new Map<Track,Track>(),edited=new Map<string,Window[]>()
 for(const d of plan.changes){
   const b=pool.get(d.id),out=pairs.get(d.id)
   assert(b&&out&&Number.isSafeInteger(d.from)&&Number.isSafeInteger(d.to)&&d.from<d.to&&d.from>=b.lo&&d.to<=b.hi,'建议超出选区或触及受保护的片段，已停止。')
   const {clip,track:t}=b,{dst,c}=out
   if(d.kind==='take'||d.kind==='roll'||d.kind==='detail'||d.kind==='punch'){
     assert(!q.source||d.kind==='take','用户已指定替换素材，请用 take 换入指定画面。')
     assert(usableForAccent(t,clip)&&d.from>=clip.start+clip.fadeIn&&d.to<=end(clip)-clip.fadeOut,'请避开转场或复杂的蒙版镜头。')
     const blocked=source.tracks.slice(0,source.tracks.indexOf(t)+1).some(v=>v.type==='video'&&!v.hidden&&v.clips.some(a=>a!==clip&&!a.hidden&&!a.adjustment&&end(a)>d.from&&a.start<d.to))
     assert(!blocked,'剪点与叠画或转场重合，请缩小范围。')
     let lane=layers.get(dst)
     if(!lane){
       lane=track('video','局部重剪')
       layers.set(dst,lane)
       seq.tracks.splice(seq.tracks.indexOf(dst),0,lane)
     }
     assert(!lane.clips.some(k=>k.start<d.to&&end(k)>d.from),'局部重剪的镜头重叠。')
     if(d.kind==='take'){
       // Only a server-side invitation can supply alternatives. A user-picked
       // source remains binding, including for invitations without image access.
       const id=q.source??d.asset
       assert(typeof id==='string'&&!!id&&(q.source?d.asset===undefined||d.asset===q.source:alternatives?.has(id)),
         q.source?'用户已指定替换素材，不能换用其它素材。':'请用本次邀请 alternatives 中的素材编号指定 take.asset。')
       const a=mediaBy(p,id)
       assert(a&&canReplace(a)&&(q.source||a.kind==='video'),'指定的替换素材不可用，请核对本次邀请。')
       assert(a.id!==clip.asset&&Number.isFinite(d.offset)&&d.offset>=0&&(a.kind==='image'?d.offset===0:d.offset+(d.to-d.from)/seq.fps<=a.duration+.00001),'指定的替换镜头长度不足或与原镜头相同。')
       lane.clips.push(makeClip(a,d.from,seq.fps,{len:d.to-d.from,offset:d.offset,muted:true,fit:'cover',name:'换镜头 · '+a.name.slice(0,96),color:'#247b87'}))
     }else if(d.kind==='roll'){
       const donor=pool.get(d.donor)
       assert(donor&&donor.track===t&&donor!==b&&usableForAccent(t,donor.clip),'调整切点需要同时选中相邻的两个镜头。')
       const a=donor.clip,len=d.to-d.from,extendLeft=end(a)===d.from&&d.from===clip.start
       const [left,right]=extendLeft?[a,clip]:[clip,a]
       assert((extendLeft||a.start===d.to&&end(clip)===d.to)&&len<=Math.round(seq.fps*.5)&&len<clip.len&&handleAvailable(p,left,right,a,len),'该切点没有足够的原片余量。')
       const part=sliceClip(a,d.from,d.to,seq.fps,uid())
       delete part.group;delete part.joinTo;delete part.seam;delete part.wipeIn;delete part.wipeOut
       Object.assign(part,{name:'调整切点 · '+a.name.slice(0,96),muted:true,fadeIn:0,fadeOut:0,inFx:'none',outFx:'none',color:'#247b87'})
       lane.clips.push(part)
     }else lane.clips.push(reframe(source,t,clip,d))
     continue
   }
   const prior=edited.get(c.id)??[]
   assert(!prior.length||q.comments&&['duck','soften'].includes(d.kind)&&prior.every(w=>w.to<=d.from||w.from>=d.to),'同一片段不能重复修改。')
   prior.push(d);edited.set(c.id,prior)
   if(d.kind==='duck'||d.kind==='soften'){
     assert(d.kind==='duck'?musicLane(t,c):c.adjustment&&!c.bindings?.length&&!c.rig,'只可压低配乐或减弱独立特效层。')
     easeDown(c,d,seq.fps)
   }else if(d.kind==='readable'||d.kind==='caption'){
     assert(c.type==='text'&&c.text?.trim()&&c.style&&d.from===c.start&&d.to===end(c),'请框住完整的字幕再修改。')
     if(d.kind==='caption'){
       assert(c.text===d.before&&typeof d.after==='string'&&d.after!==d.before&&d.after.trim()&&d.after.length<=6000&&!c.cues?.length,'字幕已改变或带逐字时间，请先在字幕面板检查。')
       c.text=d.after
     }
     if(d.kind==='readable'||d.readable===true){
       c.style={...c.style,fill:'#ffffff',outline:'#090b10',bold:true,stroke:Math.max(.062,c.style.stroke),box:Math.max(.36,c.style.box),bg:'#090b10'}
     }
   }else throw Error('当前重剪方式暂不支持这一要求。')
 }
 for(const lane of layers.values())sorted(lane.clips)
 assert(lengthOf(seq)===lengthOf(source),'重剪导致总时长变化，未采用。')
 validate({...p,active:seq.id,sequences:[seq]})
 return seq
}
