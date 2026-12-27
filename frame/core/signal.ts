
import {clamp,assert} from './model'
import {pixelAt,type Point} from './review'
export const aperture=[1,3,5,11,25]
export type RawSignal={w:number;h:number;planes:Uint16Array}
export type Spot={x:number;y:number;w:number;h:number;code:[number,number,number];min:number;max:number;deviation:number;mean:number;ire:number;n:number;line:number[]}
export type Readout={token:string;at:Point;radius:number;rows:(Spot|undefined)[];peakDiff?:number;meanDiff?:number}
export type MeterRequest={token:string;at:Point;diameter:number}
export function validPoint(at:Point){
 return Array.isArray(at)&&at.length===2&&at.every(x=>Number.isFinite(x)&&x>=0&&x<=1)
}
function measure({w,h,planes}:RawSignal,at:Point,radius:number,designWidth:number){
 const [x,y]=pixelAt(at,w,h)
 const k=y*w+x,step=w*h
 const code:[number,number,number]=[planes[k],planes[step+k],planes[2*step+k]]
 let min=1024,max=-1,sum=0,sum2=0,n=0
 for(let j=Math.max(0,y-radius);j<=Math.min(h-1,y+radius);j++)for(let i=Math.max(0,x-radius);i<=Math.min(w-1,x+radius);i++){
   const v=planes[j*w+i];min=Math.min(min,v);max=Math.max(max,v);sum+=v;sum2+=v*v;n++
 }
 const mean=sum/n,deviation=Math.sqrt(Math.max(0,sum2/n-mean*mean)),ire=(mean-64)/8.76
 const line=Array.from({length:129},(_,i)=>{
   const p=Math.floor(w*(at[0]+(i-64)/designWidth))
   return p>=0&&p<w?planes[w*y+p]:-1
 })
 return {x,y,w,h,code,min,max,mean,deviation,ire,n,line}
}
export function readSignal(req:MeterRequest,frames:(RawSignal|undefined)[],width:number):Readout{
 assert(validPoint(req.at)&&aperture.includes(req.diameter),'复核坐标或取样范围不正确')
 const radius=Math.floor(req.diameter/2),at=req.at
 const rows=frames.map(f=>f?measure(f,at,radius,width):undefined)
 const prev=rows[1],next=rows[2]
 const read:Readout={token:req.token,at,radius,rows}
 if(prev&&next){
    const diff=prev.line.map((v,i)=>v<0||next.line[i]<0?-1:Math.abs(next.line[i]-v)).filter(v=>v>=0)
    if(diff.length){
       read.peakDiff=Math.max(...diff)
       read.meanDiff=diff.reduce((a,b)=>a+b)/diff.length
    }
 }
 return read
}
export const signed=(v:number,d=1)=>((v>0?'+':'')+Number(v.toFixed(d)))
export const grayLabel=(q?:Spot)=>q?'Y′ '+q.code[0]+'　Cb '+q.code[1]+'　Cr '+q.code[2]:'—'
export function signalDelta(r?:Readout){
 const a=r?.rows[1],b=r?.rows[2]
 return a&&b?'ΔY′ '+signed(b.code[0]-a.code[0],0):''
}
