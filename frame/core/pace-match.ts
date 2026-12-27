import {assert,clamp} from './model'
import type {PaceLook,PaceSlot,PaceSpec,PacePin} from './pace'
export type MaterialSlice={
  asset:string;in:number;out:number;point:number;look:PaceLook;rating:number;sig:string;still:boolean
}
export type Pick={i:number;offset:number;len:number;hold:number;spareIn:number;spareOut:number;reused:boolean;pin:boolean}
type Segment={i:number;first:number;last:number}
export type Matching={picks:Pick[];prior:number;loss:number;swaps:number;passes:number}

const norm=(v:PaceLook)=>Math.hypot(v.dx,v.dy,v.zoom*.6)
const moving=(v:PaceLook)=>v.stability>.31&&norm(v)>.035
function direction(a:PaceLook,b:PaceLook){
 return (a.dx*b.dx+a.dy*b.dy+a.zoom*b.zoom*.36)/(norm(a)*norm(b))
}
export function paceDistance(a:PaceLook,b:PaceLook,mode:PaceSpec['match']){
 const tone=Math.hypot(a.rgb[0]-b.rgb[0],a.rgb[1]-b.rgb[1],a.rgb[2]-b.rgb[2])*.66+Math.abs(a.contrast-b.contrast)
 const head=moving(a)&&moving(b)?(1-clamp(direction(a,b),-1,1))*.56:moving(a)?.48:moving(b)?.21:0
 const motion=Math.abs(a.movement-b.movement)*1.24+head
 return mode==='tone'?tone*2.1+motion*.25:motion+tone*.26
}
function duplicate(a:MaterialSlice,b:MaterialSlice){
 if(a.sig&&a.sig===b.sig)return 1
 return a.asset===b.asset?0.6:0
}
const count=(v:MaterialSlice,fps:number)=>v.still?1e9:Math.floor((v.out-v.in)*fps+.00001)
/** Allocate disjoint source intervals. Explicit pins are reserved before long
 * shots. A swap can only reuse its own pair of intervals and unused handles. */
export function choosePace(rows:PaceSlot[],pool:MaterialSlice[],fps:number,opts:PaceSpec,rounds=2,progress?:(v:number)=>void):Matching{
 assert(pool.length>0,'没有可用于配画的画面。请加入参考片以外的视频或图片。')
 const pins=new Map((opts.pins||[]).map(p=>[p.row,p]))
 assert(pins.size===(opts.pins||[]).length,'同一镜头只能指定一次素材')
 for(const [i,p] of pins){
   assert(Number.isSafeInteger(i)&&i>=0&&i<rows.length&&typeof p.asset==='string'&&pool.some(c=>c.asset===p.asset),'指定镜头或素材不在当前范围内')
   if(p.offset!=null)assert(Number.isFinite(p.offset)&&p.offset>=0,'指定素材入点无效')
 }
 const source=pool.map((v,i):Segment=>({i,first:0,last:count(v,fps)})).filter(x=>x.last>0)
 assert(source.length,'所选素材不含完整画面。')
 const free=source.slice(),taken=new Map<string,number>()
 const picks:Pick[]=new Array(rows.length)
 const ordered=opts.match==='order'
 const priority=rows.map(r=>r.index)
 if(!ordered)priority.sort((a,b)=>Number(!!pins.get(b))-Number(!!pins.get(a))||Number(pins.get(b)?.offset!=null)-Number(pins.get(a)?.offset!=null)||rows[b].length-rows[a].length||a-b)
 else priority.sort((a,b)=>Number(!!pins.get(b))-Number(!!pins.get(a))||Number(pins.get(b)?.offset!=null)-Number(pins.get(a)?.offset!=null)||a-b)
 const price=(row:number,entry:MaterialSlice)=>paceDistance(rows[row],entry.look,opts.match)+.27*(1-entry.rating)
 const rangeOf=(t:Segment,lock:PacePin|undefined)=>{
   const src=pool[t.i]
   if(!lock)return t.first
   if(src.asset!==lock.asset)return -1
   if(lock.offset==null)return t.first
   if(src.still)return lock.offset===0?t.first:-1
   const f=Math.round((lock.offset-src.in)*fps)
   return f>=t.first&&f<t.last?f:-1
 }
 let next=0
 for(const [rank,index] of priority.entries()){
    if(rank%12===0)progress?.(.75*rank/priority.length)
    const row=rows[index],pin=pins.get(index)
    const placing=(group:Segment[])=>{
       let at=-1,best=Infinity
       for(let k=0;k<group.length;k++){
          const v=group[k],src=pool[v.i],f=rangeOf(v,pin)
          if(f<0)continue
          const missing=Math.max(0,row.length-(v.last-f))
          if(missing&&opts.shortage==='strict')continue
          let loss=missing?40+Math.min(1,missing/row.length)*9:0
          if(ordered){
             loss+=(v.i>=next?v.i-next:pool.length+v.i-next)/pool.length
          }else{
             if(missing&&loss>best)continue
             loss+=price(index,src)
             if(!pin)loss+=Math.min(1.6,(taken.get(src.asset)||0)*.32)
             if(picks[index-1])loss+=duplicate(src,pool[picks[index-1].i])*.67
             if(picks[index+1])loss+=duplicate(src,pool[picks[index+1].i])*.67
          }
          if(loss<best){best=loss;at=k}
       }
       return {best,at}
    }
    let active=free,winner=placing(active)
    if(opts.shortage==='reuse'&&(winner.at<0||winner.best>=40)){
       const other=placing(source)
       if(other.at!==-1&&other.best<winner.best){winner=other;active=source}
    }
    if(winner.at<0&&opts.shortage!=='strict'&&!pin&&opts.shortage!=='reuse'){
       const prior=picks[index-1]||picks.find(Boolean)
       if(prior){
         const src=pool[prior.i]
         picks[index]={i:prior.i,offset:src.still?0:prior.offset+Math.max(0,prior.len-1)/fps,len:0,hold:row.length,spareIn:0,spareOut:0,reused:false,pin:false}
         continue
       }
    }
    assert(winner.at>=0,'第 '+(index+1)+' 镜缺少可用的 '+row.length+' 帧。请核对指定入点、添加素材、缩短时长或放宽补足方式。')
    const v=active[winner.at],src=pool[v.i],first=rangeOf(v,pin),again=active===source
    const length=Math.min(row.length,v.last-first)
    const center=clamp(Math.round((src.point-src.in)*fps-length*.5),first,v.last-length)
    const surplus=v.last-first-length
    // Keep unused time contiguous if another shot could fit in the tail.
    const remainder=priority.length>source.length&&surplus>fps*.3
    const cut=src.still||pin?.offset!=null||ordered||remainder?first:center
    const tail=cut+length
    taken.set(src.asset,(taken.get(src.asset)||0)+1)
    const keepFirst=!src.still&&cut-v.first>=1
    const keepLast=!src.still&&v.last-tail>=1
    picks[index]={i:v.i,offset:src.still?0:src.in+cut/fps,len:length,hold:row.length-length,
       spareIn:src.still?1e7:cut-v.first,spareOut:src.still?1e7:v.last-tail,reused:again,pin:!!pin}
    if(!again){
       const parts:Segment[]=[]
       if(keepFirst)parts.push({...v,last:cut})
       if(keepLast)parts.push({...v,first:tail})
       free.splice(winner.at,1,...parts)
    }
    if(!pin&&ordered)next=(v.i+1)%pool.length
 }
 // Recompute handles against the final reservations. A transition must not
 // enter a neighboring take or cross an original shot boundary.
 function handles(){
   const used=new Map<number,Pick[]>()
   for(const p of picks){
      if(pool[p.i].still||!p.len)continue
      if(!used.has(p.i))used.set(p.i,[])
      used.get(p.i)!.push(p)
   }
   for(const [i,parts] of used){
     const src=pool[i]
     parts.sort((a,b)=>a.offset-b.offset)
     const frame=(p:Pick)=>Math.round((p.offset-src.in)*fps)
     for(const [k,p] of parts.entries()){
       const before=parts[k-1],after=parts[k+1]
       // The same gap cannot serve two transitions into this source.
       p.spareIn=before?Math.max(0,Math.floor((frame(p)-frame(before)-before.len)/2)):frame(p)
       p.spareOut=after?Math.max(0,Math.ceil((frame(after)-frame(p)-p.len)/2)):Math.max(0,count(src,fps)-frame(p)-p.len)
     }
   }
 }
 handles()
 const fit=(i:number)=>price(i,pool[picks[i].i])
 const edge=(i:number)=>i>0&&i<picks.length?duplicate(pool[picks[i-1].i],pool[picks[i].i])*.72:0
 const loss=()=>picks.reduce((n,p,i)=>n+fit(i)+edge(i),0)
 const prior=loss()
 let swaps=0,passes=0
 for(let turn=0;!ordered&&turn<Math.min(2,rounds);turn++){
    progress?.(.75+turn*.12)
    passes++
    let improved=false
    for(let i=0;i<rows.length;i++){
       const a=picks[i]
       if(a.pin||a.hold||a.reused)continue
       const spot=fit(i)
       let selected=-1,gain=.11
       const step=Math.max(1,Math.ceil((rows.length-i)/90))
       for(let j=i+1;j<rows.length;j+=step){
          const b=picks[j]
          if(b.pin||b.hold||b.reused||b.i===a.i)continue
          if(b.len>a.len+a.spareIn+a.spareOut||a.len>b.len+b.spareIn+b.spareOut)continue
          const edges=()=>edge(i)+edge(i+1)+(j>i+1?edge(j):0)+edge(j+1)
          const before=spot+fit(j)+edges()
          picks[i]=b;picks[j]=a
          const delta=before-fit(i)-fit(j)-edges()
          picks[i]=a;picks[j]=b
          if(delta>gain){gain=delta;selected=j}
       }
       if(selected<0)continue
       const b=picks[selected]
       const resized=(p:Pick,n:number)=>{
          const amount=n-p.len
          const left=clamp(Math.round(amount/2),amount-p.spareOut,p.spareIn)
          if(!pool[p.i].still)p.offset=Math.max(0,p.offset-left/fps)
          p.len=n
       }
       resized(b,rows[i].length);resized(a,rows[selected].length)
       picks[i]=b;picks[selected]=a
       handles()
       improved=true;swaps++
    }
    if(!improved)break
 }
 return {picks,prior,loss:loss(),swaps,passes}
}
