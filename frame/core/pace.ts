import {assert,clamp,makeClip,type Asset} from './model'
import {scenePoints,defaultPolicy,type SceneIndex,type SceneFeature,type Policy} from './scenes'

/** A portable chart intentionally omits filenames, frames, fingerprints, text,
 * audio, directory names and project identifiers. Times use the chart clock. */
export const paceLimit=1200
export type PaceLook={
 points:number[];rgb:[number,number,number];contrast:number;movement:number
 dx:number;dy:number;zoom:number;stability:number
}
export type PaceRow=PaceLook&{at:number;join:'cut'|'mix'|'fade';width:number;confidence:number}
export type PaceSheet={kind:'zxpace';version:1;fps:number;length:number;w:number;h:number;rows:PaceRow[]}
export type PacePin={row:number;asset:string;offset?:number}
export type PaceSpec={
 source?:string;sheet?:PaceSheet;policy?:Policy;pins?:PacePin[]
 match?:'movement'|'tone'|'order';blend?:boolean;drive?:boolean;grade?:number
 shortage?:'hold'|'strict'|'reuse';silent?:boolean;marks?:boolean
}
export const newPacePolicy:Policy={...defaultPolicy,minimum:.2}
export const neutralLook=():PaceLook=>({points:[.08,.18,.34,.5,.66,.82,.92],rgb:[.5,.5,.5],contrast:.2,movement:0,dx:0,dy:0,zoom:0,stability:0})
export function movementName(x:PaceLook){
 if(x.stability>.34){
   const a=Math.abs(x.dx),b=Math.abs(x.dy)
   if(Math.abs(x.zoom)*.65>Math.max(.035,a,b))return x.zoom>0?'放大':'缩小'
   if(Math.max(a,b)>.034)return a>b?(x.dx<0?'左移':'右移'):(x.dy<0?'上移':'下移')
 }
 return x.movement>.48?'动感强':x.movement>.18?'有运动':x.movement>.05?'轻动':'平稳'
}
export function motionName(m:number){return m<.05?'平稳':m<.18?'轻动':m<.48?'中等':'强'}
const simple=(n:number)=>Math.round(n*1e5)/1e5
const middle=(a:number[],base=0)=>a.length?a.sort((a,b)=>a-b)[a.length>>1]:base
export function summarizePace(profile:SceneFeature[],lo:number,hi:number):PaceLook{
 let l=0,r=profile.length
 while(l<r){const i=(l+r)>>>1;if(profile[i][0]<lo-1e-5)l=i+1;else r=i}
 const rows:SceneFeature[]=[]
 for(let j=l;j<profile.length&&profile[j][0]<hi-1e-5;j++)if(!profile[j][4])rows.push(profile[j])
 if(!rows.length&&profile.length){
    const before=profile[l-1],after=profile[l]
    const mid=(lo+hi)*.5
    rows.push(before&&(!after||Math.abs(before[0]-mid)<Math.abs(after[0]-mid))?before:after)
 }
 if(!rows.length)return neutralLook()
 const safe=rows.length>4?rows.slice(1,-1):rows.length>1?rows.slice(1):rows
 const color=rows.map(x=>x[5]).filter((x):x is NonNullable<typeof x>=>!!x)
 const motion=safe.map(x=>x[5]).filter((x):x is NonNullable<typeof x>=>!!x&&x[7]>=.32)
 const lum=middle(rows.map(x=>x[2].split('').reduce((n,k)=>n+parseInt(k,16),0)/360),.5)
 const component=(i:number)=>middle(color.map(q=>q[i]),lum)
 const d=(i:number)=>middle(motion.map(v=>v[i]))
 const dx=d(4),dy=d(5),zoom=d(6)
 const stability=simple(d(7)*Math.min(1,motion.length/Math.max(1,safe.length*.5)))
 const speed=middle(safe.map(x=>x[3]))
 const movement=clamp(Math.max(speed*2,stability*Math.hypot(dx,dy,zoom*.6)*2.6),0,1)
 return {points:Array.from({length:7},(_,i)=>component(8+i)),rgb:[component(0),component(1),component(2)],contrast:middle(color.map(q=>q[3]),.2),movement:simple(movement),stability,dx,dy,zoom}
}
export function measurePace(a:Asset,index:SceneIndex,fps:number,policy:Policy=newPacePolicy):PaceSheet{
 const c=makeClip(a,0,fps)
 const events=scenePoints(index,c,fps,policy)
 assert(events.length<paceLimit,'切点超过 '+paceLimit+' 处。调低灵敏度或增加最短镜头长度。')
 const segments=[0,...events.map(x=>x.f)]
 const rows=segments.map((at,i):PaceRow=>{
    const point=events[i-1],stop=segments[i+1]??c.len
    const p=summarizePace(index.profile||[],at/fps,stop/fps)
    const join=point?.kind==='fade'||point?.kind==='mix'?point.kind:'cut'
    const width=join==='cut'?0:Math.max(1,Math.round((point.to-point.from)*fps))
    return {...p,at,join,width:Math.min(width,Math.round(fps*6)),confidence:point?.score??1}
 })
 return readPace({kind:'zxpace',version:1,fps,length:c.len,w:a.w,h:a.h,rows})
}
function field(n:number,lo:number,hi:number,whole=false){
 assert(Number.isFinite(n)&&n>=lo&&n<=hi&&(!whole||Number.isSafeInteger(n)),'节奏表包含无效的时长、位置或数值')
 return n
}
const unit=(x:number)=>field(x,0,1)
export function readPace(v:PaceSheet):PaceSheet{
 assert(v&&v.kind==='zxpace'&&v.version===1,'请选择帧序导出的节奏表')
 const fps=field(v.fps,1,120),length=field(v.length,1,Math.round(fps*86400),true)
 const w=field(v.w,1,65536,true),h=field(v.h,1,65536,true)
 assert(Array.isArray(v.rows)&&v.rows.length>0&&v.rows.length<=paceLimit&&v.rows[0]?.at===0,'节奏表需要从第 0 帧开始')
 let prior=-1
 const rows=v.rows.map((r,i):PaceRow=>{
   assert(r&&Array.isArray(r.rgb)&&r.rgb.length===3&&['cut','mix','fade'].includes(r.join),'节奏表缺少有效的镜头或转场')
   const at=field(r.at,prior+1,length-1,true)
   prior=at
   const join=i?r.join:'cut'
   const width=join==='cut'?0:field(r.width,1,Math.round(fps*6),true)
   assert(Array.isArray(r.points)&&r.points.length===7&&r.points.every((v,k)=>Number.isFinite(v)&&(!k||v>=r.points[k-1])),'节奏表亮度分布无效')
   return {at,join,width,points:r.points.map(unit),confidence:unit(r.confidence),rgb:[unit(r.rgb[0]),unit(r.rgb[1]),unit(r.rgb[2])],
     contrast:unit(r.contrast),movement:unit(r.movement),stability:unit(r.stability),dx:field(r.dx,-3,3),dy:field(r.dy,-3,3),zoom:field(r.zoom,-3,3)}
 })
 return {kind:'zxpace',version:1,w,h,fps,length,rows}
}
export type PaceSlot=PaceRow&{index:number;length:number}
export function paceSchedule(sheet:PaceSheet,fps:number,duration=0):PaceSlot[]{
 const size=Math.max(1,Math.round((duration||sheet.length/sheet.fps)*fps))
 assert(size>=sheet.rows.length,'这次目标时长短于镜头总数所需的最少帧数。请延长成片或合并切点。')
 const ratio=size/sheet.length
 let prev=0
 return sheet.rows.map((r,index)=>{
    const next=index+1===sheet.rows.length?size:clamp(Math.round(sheet.rows[index+1].at*ratio),prev+1,size-(sheet.rows.length-index-1))
    const entry={...r,index,at:prev,length:next-prev,width:r.width?clamp(Math.round(r.width*ratio),1,Math.round(fps*6)):0}
    prev=next
    return entry
 })
}
export function adjustPace(sheet:PaceSheet,at:number,command:'add'|'delete'|'move'|'join',index=0,change?:{join:PaceRow['join'];width:number}):PaceSheet{
 const rows=sheet.rows.slice()
 at=Math.round(at)
 if(command==='add'){
   assert(rows.length<paceLimit&&at>0&&at<sheet.length&&!rows.some(x=>x.at===at),'请在镜头内部插入切点')
   const k=rows.findLastIndex(x=>x.at<at)
   rows.splice(k+1,0,{...rows[k],at,join:'cut',width:0,confidence:1})
 }else{
   assert(index>0&&rows[index],'起点固定在第 0 帧')
   if(command==='delete')rows.splice(index,1)
   else if(command==='move')rows[index]={...rows[index],at:clamp(at,rows[index-1].at+1,(rows[index+1]?.at??sheet.length)-1),confidence:1}
   else if(change)rows[index]={...rows[index],...change,confidence:1}
 }
 return readPace({...sheet,rows})
}

/** Match imported copies using the editor's content sample, independently of path. */
export function excludeReferences(items:Asset[],id?:string){
 const guides=items.filter(a=>a.reference||a.id===id)
 const hashes=new Set(guides.map(a=>a.hash)),samples=new Set(guides.map(a=>a.sample).filter(Boolean))
 return new Set(items.filter(a=>hashes.has(a.hash)||a.sample&&samples.has(a.sample)).map(a=>a.id))
}

export type SelectionPreview=PacePin&{offset:number;length:number;hold:number;movement:string;reuse:boolean}
export function updatedChart(sheet:PaceSheet,data:SceneIndex){
 const rows=sheet.rows.map((r,i)=>({...r,...summarizePace(data.profile||[],r.at/sheet.fps,(sheet.rows[i+1]?.at??sheet.length)/sheet.fps)}))
 return readPace({...sheet,rows})
}
