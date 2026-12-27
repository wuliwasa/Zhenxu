import {clamp,sliceEase,easing,type Ease} from './model'
export type Dial='db'|'pan'
export type Node={arc?:import('./curve-math').Arc;f:number;v:number;enter?:number;ease?:Ease;mode?:'linear'|'smooth'|'hold'}
/** Offsets on the absolute sequence clock. They stay in place when clips are moved. */
export type Curves={db?:Node[];pan?:Node[];off?:boolean}
export const dl:Record<Dial,[number,number]>={db:[-60,18],pan:[-1,1]}
export function validAutomation(data:Curves|undefined){
 if(data==null)return true
 if(!data||typeof data!=='object'||Array.isArray(data)||data.off!=null&&typeof data.off!=='boolean')return false
 return (['db','pan'] as Dial[]).every(key=>{
   const rows=data[key]
   if(!rows)return rows==null
   const [lo,hi]=dl[key]
   return Array.isArray(rows)&&rows.length<=2400&&rows.every((p,i)=>p&&p.arc==null&&Number.isInteger(p.f)&&p.f>=0&&p.f<=1e8&&(!i||p.f>rows[i-1].f)&&Number.isFinite(p.v)&&p.v>=lo&&p.v<=hi&&(p.enter==null||Number.isFinite(p.enter)&&p.enter>=lo&&p.enter<=hi)&&(p.ease==null||Array.isArray(p.ease)&&p.ease.length===2&&p.ease.every(x=>Number.isFinite(x)&&x>=0&&x<=1))&&(p.mode==null||['smooth','linear','hold'].includes(p.mode)))
 })
}
export function automate(nodes:Node[]|undefined,f:number){
 if(!nodes?.length)return 0
 if(f<=nodes[0].f)return nodes[0].v
 let lo=0,hi=nodes.length
 while(hi>lo){const m=(lo+hi)>>>1;if(nodes[m].f<=f)lo=m+1;else hi=m}
 const l=nodes[lo-1],r=nodes[lo]
 if(!r||l.mode==='hold')return l.v
 let t=(f-l.f)/(r.f-l.f)
 if(l.ease)t=easing(l.ease,t)
 else if(l.mode==='smooth')t=t*t*(3-2*t)
 return l.v+((r.enter??r.v)-l.v)*t
}
export const offsetAt=(curves:Curves|undefined,key:Dial,f:number)=>curves?.off?0:automate(curves?.[key],f)
export function setPoint(nodes:Node[],p:Node){
 return [...nodes.filter(k=>k.f!==p.f),p].sort((a,b)=>a.f-b.f)
}
export function simplify(nodes:Node[],tolerance:number){
 if(nodes.length<3)return nodes
 const keep=new Set([0,nodes.length-1]),todo=[[0,nodes.length-1]]
 while(todo.length){
   const [i,j]=todo.pop()!,l=nodes[i],r=nodes[j]
   let top=tolerance,at=-1
   for(let k=i+1;k<j;k++){
     const mid=nodes[k],err=Math.abs(mid.v-l.v-(r.v-l.v)*(mid.f-l.f)/(r.f-l.f))
     if(err>top){at=k;top=err}
   }
   if(at>i){keep.add(at);todo.push([i,at],[at,j])}
 }
 return nodes.filter((_,i)=>keep.has(i))
}
export function touchWrite(original:Node[],input:Node[],key:Dial,length:number){
 if(!input.length)return original
 const last=length-1
 const pts=[...new Map(input.map(x=>[x.f,x])).values()].filter(x=>x.f<=last&&x.f>=0).sort((a,b)=>a.f-b.f)
 if(!pts.length)return original
 const l=pts[0].f,r=pts.at(-1)!.f
 const result=original.filter(k=>k.f<l||k.f>r)
 const slope=key==='db'?.22:.009
 if(l>0&&!result.some(k=>k.f===l-1))result.push({f:l-1,v:automate(original,l-1)})
 if(r<last&&!result.some(k=>k.f===r+1))result.push({f:r+1,v:automate(original,r+1)})
 return result.concat(simplify(pts,slope)).sort((a,b)=>a.f-b.f)
}
/** When making a nested composition the channel uses local, not parent, time. */
export function rebaseAutomation(curves:Curves|undefined,lo:number,hi:number,ratio=1){
 if(!curves)return
 const scaled:Curves={off:curves.off}
 for(const k of ['db','pan'] as Dial[]){
   const list=curves[k]
   if(!list?.length)continue
   const samples=[lo,...list.map(k=>k.f).filter(x=>x>lo&&x<hi),hi].map((f,i,all)=>{
     const l=list.findLast(k=>k.f<=f),r=list.find(k=>k.f>f)
     let mode=l?.mode,curve:Ease|undefined
     if(l&&r&&(l.mode==='smooth'||l.ease)&&i+1<all.length){
       curve=sliceEase(l.ease||[0,1],(f-l.f)/(r.f-l.f),(all[i+1]-l.f)/(r.f-l.f))
       if(curve)mode='smooth'
     }
     return {f,v:automate(list,f),mode,ease:curve,...(i&&l?.f===f&&l.enter!=null?{enter:l.enter}:{})}
   })
   scaled[k]=Array.from(new Map(samples.map(p=>{const f=Math.round((p.f-lo)*ratio);return [f,{...p,f}]})).values())
 }
 return scaled
}
export function shiftAutomation(data:Curves,offset:number,ratio=1){
 const result:Curves={off:data.off}
 for(const k of ['db','pan'] as Dial[])if(data[k]?.length){
   result[k]=Array.from(new Map(data[k]!.map(p=>{const f=Math.max(0,Math.round(p.f*ratio)+offset);return [f,{...p,f}]})).values())
 }
 return result
}

function segmentAt(data:Node[],f:number){
 let l=0,r=data.length
 while(l<r){const i=(l+r)>>>1;if(data[i].f<=f)l=i+1;else r=i}
 return l-1
}
function incomingAt(data:Node[],f:number){
 const i=segmentAt(data,f)
 if(i<=0||data[i].f!==f)return automate(data,f)
 const prev=data[i-1]
 return prev.mode==='hold'?prev.v:data[i].enter??data[i].v
}
/** Move the envelope with an actual ripple delete. The two values at a join are the end of the left ramp and the start of the right ramp. */
export function cutAutomation(curves:Curves,ranges:{start:number;end:number}[],map:{at:(f:number)=>number}):Curves{
 const next:Curves={off:curves.off}
 for(const dial of ['db','pan'] as Dial[]){
   const nodes=curves[dial]
   if(!nodes?.length)continue
   const first=nodes[0].f,last=nodes.at(-1)!.f
   const points=nodes.map(k=>k.f)
   for(const x of ranges){
     if(x.start>=last)break
     if(x.end<=first)continue
     points.push(x.start,x.end)
   }
   const pairs=new Map<number,{in:number;out:number}>()
   for(const f of points.sort((a,b)=>a-b)){
     const frame=map.at(f),existing=pairs.get(frame)
     if(existing)existing.out=f
     else pairs.set(frame,{in:f,out:f})
   }
   const rows=[...pairs]
   next[dial]=rows.map(([f,t],i)=>{
     const end=rows[i+1]?.[1].in,j=segmentAt(nodes,t.out)
     const l=nodes[j],r=nodes[j+1],enter=incomingAt(nodes,t.in),v=automate(nodes,t.out)
     const ramp:Node={f,v}
     if(i&&Math.abs(enter-v)>1e-9)ramp.enter=enter
     if(l&&r&&end!=null){
       if(l.mode)ramp.mode=l.mode
       if(l.ease||l.mode==='smooth')ramp.ease=sliceEase(l.ease||[0,1],(t.out-l.f)/(r.f-l.f),(end-l.f)/(r.f-l.f))
     }
     return ramp
   })
 }
 return next
}

/** Leave a flat span at an insertion point. The first value after it retains
 * the original incoming jump, outgoing tangent and mode. */
export function openAutomation(curves:Curves,at:number,len:number){
 const result:Curves={off:curves.off}
 for(const d of ['db','pan'] as Dial[]){
   const list=curves[d]
   if(!list?.length)continue
   const j=segmentAt(list,at),last=list[j],next=list[j+1]
   const left=list.filter(x=>x.f<at),right=list.filter(x=>x.f>=at).map(x=>({...x,f:x.f+len}))
   if(left.length&&right.length){
     const v=incomingAt(list,at)
     if(last.f!==at&&next){
       const node:Node={f:at+len,v,mode:last.mode}
       const tail={...last}
       if(last.mode==='smooth'||last.ease){
         const t=(at-last.f)/(next.f-last.f),ease=last.ease||[0,1]
         tail.ease=sliceEase(ease,0,t)
         node.ease=sliceEase(ease,t,1)
       }
       left[left.length-1]=tail;right.unshift(node)
     }
     left.push({f:at,v,mode:'hold'})
   }
   result[d]=left.concat(right)
 }
 return result
}
