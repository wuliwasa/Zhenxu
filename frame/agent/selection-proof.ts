import {type Asset} from '../core/model'
import {type Shot} from './analyze'
/** Preserve one representative sample per shot. With unused local capacity,
 * give risky moving shots chronological handles, without spending an extra
 * model request or disclosing any more media to a remote service. */
export function selectionProof(pool:Shot[],assets:Asset[],limit:number,remote:boolean){
 const table=new Map(assets.map(a=>[a.id,a]))
 const slots=new Map<Shot,number[]>()
 if(!Number.isFinite(limit))return slots
 const budget=Math.max(0,Math.floor(limit))
 const moving:{x:Shot;times:number[];risk:number}[]=[]
 for(const x of pool){
   if(slots.size>=budget)break
   const a=table.get(x.a)
   if(!a||a.kind==='audio'||!Number.isFinite(x.point))continue
   if(a.kind==='image'){slots.set(x,[0]);continue}
   const fps=a.fps>0?a.fps:30
   const start=Math.max(x.start,0),last=Math.min(x.end,a.duration)-1/fps
   if(!(last>=start))continue
   const middle=Math.max(start,Math.min(x.point,last))
   slots.set(x,[middle])
   if(remote||last-start<.75)continue
   const edge=Math.min(.13,(last-start)*.09)
   const left=start+edge,right=last-edge
   const center=middle-left>=.21&&right-middle>=.21?middle:(left+right)*.5
   const risk=Math.min(8,last-start)+Math.min(4,Math.max(0,x.motion)*4)+(x.line.trim()?2:0)
   moving.push({x,times:[left,center,right],risk})
 }
 let spare=budget-slots.size
 for(const {x,times} of moving.sort((a,b)=>b.risk-a.risk)){
   if(spare<2)break
   slots.set(x,times);spare-=2
 }
 return slots
}
