import type {Node,Curves} from '../core/automation'
import {poly} from '../core/curve-math'
import {automate} from '../core/automation'
const num=(x:number)=>String(Number(x.toFixed(9)))
/** Balanced conditions keep FFmpeg expression depth logarithmic even for a recorded fader ride. */
export function expression(points:Node[],fps:number,start:number,stop:number){
 const base=Math.round(start/fps*48000)
 const stamp=(k:Node)=>Math.round(k.f/fps*48000)-base
 const l=points.findIndex(k=>k.f>=start),r=points.findIndex(k=>k.f>=stop)
 const a=points.slice(l<0?-1:Math.max(0,l-1),r<0?undefined:r+1)
 if(a.length===1||a.every(x=>!x.arc&&x.v===a[0].v&&(x.enter==null||x.enter===a[0].v)))return num(a[0].v)
 const segment=(i:number)=>{
   const x=a[i],y=a[i+1]
   if(!y||x.arc==='hold'||!x.arc&&((y.enter??y.v)===x.v||x.mode==='hold'))return num(x.v)
   const t=`clip((n-(${stamp(x)}))/${stamp(y)-stamp(x)},0,1)`
   if(x.arc){
     const [a,b,c,d]=poly(x.v,y.v,x.arc).map(num)
     return `(${a}+${t}*(${b}+${t}*(${c}+${t}*${d})))`
   }
   const [u,v]=Array.isArray(x.ease)?x.ease:[0,1]
   const mix=x.ease?`(${t}*(${num(u*3)}+${t}*(${num(v*3-u*6)}+${t}*${num(1+u*3-v*3)})))`:x.mode==='smooth'?`(${t}*${t}*(3-2*${t}))`:t
   return `(${num(x.v)}+${num((y.enter??y.v)-x.v)}*${mix})`
 }
 const node=(i:number,j:number):string=>{
    if(j===i)return segment(i)
    const mid=(i+j+1)>>>1
    return `if(lt(n,${stamp(a[mid])}),${node(i,mid-1)},${node(mid,j)})`
 }
 return node(0,a.length-1)
}
export function automationFilter(curves:Curves|undefined,pan:number,fps:number,lo:number,hi:number){
 if(!curves||curves.off||!curves.pan?.length&&!curves.db?.length)return
 const vol=curves.db?.length?expression(curves.db,fps,lo,hi):''
 const way=curves.pan?.length?`clip(${num(pan)}+${expression(curves.pan,fps,lo,hi)},-1,1)`:num(pan)
 const db=vol?`*if(lte(st(0,${vol}),-60),0,pow(10,ld(0)/20))`:''
 const channel=(i:number)=>`val(${i})${db}*cos(${i?'min':'max'}(0,${way})*PI/2)`
 return `aeval=exprs='${channel(0)}|${channel(1)}':channel_layout=stereo`
}
