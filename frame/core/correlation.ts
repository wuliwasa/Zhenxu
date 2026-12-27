import {clamp} from './model'
const rate=8000
export const searchHz=100
/** Streaming mono speech energy, high-frequency energy and changes in short-time energy. */
export class Envelope{
 private raw:number[]=[]
 private power=0
 private high=0
 private last=0
 private pos=0
 private rest=-1
 private push(value:number){
   const sample=value/32768
   this.power+=sample*sample
   this.high+=(sample-this.last)**2
   this.last=sample
   if(++this.pos===rate/searchHz){
    const x=Math.log(1e-7+this.power/this.pos)+.28*Math.log(1e-7+this.high/this.pos)
    this.raw.push(x);this.power=this.high=this.pos=0
   }
 }
 append(buf:Uint8Array){
   let i=0
   if(this.rest>=0&&buf.length){this.push(((this.rest|(buf[0]<<8))<<16)>>16);i=1;this.rest=-1}
   for(;i+1<buf.length;i+=2)this.push(((buf[i]|(buf[i+1]<<8))<<16)>>16)
   if(i<buf.length)this.rest=buf[i]
 }
 finish(){
   const n=this.raw.length,rows=new Float32Array(n),sum=new Float64Array(n+1)
   for(let i=0;i<n;i++)sum[i+1]=sum[i]+this.raw[i]
   for(let i=0;i<n;i++){
     const a=Math.max(0,i-38),b=Math.min(n,i+39)
     const residual=this.raw[i]-(sum[b]-sum[a])/(b-a)
     const jump=this.raw[i]-this.raw[Math.max(0,i-2)]
     rows[i]=clamp(residual,-4,4)+clamp(jump,-4,4)*.24
   }
   return rows
 }
}
export function fft(re:Float64Array,im:Float64Array,inv:boolean){
 const n=re.length
 for(let i=1,j=0;i<n;i++){
   let bit=n>>>1
   for(;j&bit;bit>>>=1)j^=bit
   j^=bit
   if(i<j){const r=re[i],v=im[i];re[i]=re[j];im[i]=im[j];re[j]=r;im[j]=v}
 }
 for(let width=2;width<=n;width*=2){
   const phase=(inv?2:-2)*Math.PI/width,wr=Math.cos(phase),wi=Math.sin(phase)
   const half=width>>>1
   for(let i=0;i<n;i+=width){
     let ar=1,ai=0
     for(let j=i;j<i+half;j++){
       const k=j+half,r=re[k]*ar-im[k]*ai,v=re[k]*ai+im[k]*ar
       re[k]=re[j]-r;im[k]=im[j]-v
       re[j]+=r;im[j]+=v
       const next=ar*wr-ai*wi;ai=ar*wi+ai*wr;ar=next
     }
   }
 }
}
type Samples=Float32Array|Int16Array|number[]
function moments(x:Samples){
 const n=x.length,first=new Float64Array(n+1),second=new Float64Array(n+1)
 for(let i=0;i<n;i++){first[i+1]=first[i]+x[i];second[i+1]=second[i]+x[i]*x[i]}
 return {first,second}
}
export type Correlation={lag:number;score:number;alternate:number;overlap:number;inverted:boolean;secondLag:number}
export function correlate(a:Samples,b:Samples,min:number,guard:number,maxLag?:number,invert=false):Correlation{
 const na=a.length,nb=b.length,size=2**Math.ceil(Math.log2(Math.max(2,na+nb)))
 if(size>4194304)throw Error('声音分析范围过长，请分段对齐')
 const re=new Float64Array(size),im=new Float64Array(size)
 re.set(a)
 for(let i=0;i<nb;i++)im[nb-1-i]=b[i]
 // The imaginary part of (a + i reverse(b)) convolved with itself gives twice the cross-correlation.
 fft(re,im,false)
 for(let i=0;i<size;i++){const x=re[i],y=im[i];re[i]=x*x-y*y;im[i]=2*x*y}
 fft(re,im,true)
 const A=moments(a),B=moments(b)
 const first=Math.max(min-nb,-(maxLag??nb)),last=Math.min(na-min,maxLag??na)
 const confidence=new Float32Array(Math.max(0,last-first+1))
 let top=0,lag=0,overlap=0,inverted=false
 for(let d=first;d<=last;d++){
   const i=Math.max(0,d),j=Math.max(0,-d),n=Math.min(na-i,nb-j)
   if(n<2)continue
   const x=A.first[i+n]-A.first[i],y=B.first[j+n]-B.first[j]
   const aa=A.second[i+n]-A.second[i]-x*x/n,bb=B.second[j+n]-B.second[j]-y*y/n
   if(aa<1e-5*n||bb<1e-5*n)continue
   const value=(im[d+nb-1]/(size*2)-x*y/n)/Math.sqrt(aa*bb)
   const score=clamp((invert?Math.abs(value):value)*(maxLag==null?.86+.14*Math.sqrt(n/Math.min(na,nb)):1),0,1)
   confidence[d-first]=score
   if(score>top){lag=d;top=score;overlap=n;inverted=value<0}
 }
 let alternate=0,secondLag=0
 for(let i=0;i<confidence.length;i++)if(Math.abs(i+first-lag)>guard&&confidence[i]>alternate){alternate=confidence[i];secondLag=i+first}
 return {score:top,lag,alternate,overlap,inverted,secondLag}
}
export function overview(a:Float32Array,b:Float32Array){
 const min=Math.min(a.length,b.length)
 if(min<85)throw Error('需要至少一秒可辨认的同期声')
 const result=correlate(a,b,Math.round(Math.min(min*.83,Math.max(120,Math.min(min*.15,2000)))),25)
 return {...result,delta:result.lag/searchHz,seconds:result.overlap/searchHz}
}
export function detail(a:Int16Array,b:Int16Array,max:number){
 const result=correlate(a,b,Math.round(Math.min(a.length,b.length)*.6),Math.round(rate*.04),Math.ceil(rate*max),true)
 return {...result,delta:result.lag/rate,seconds:result.overlap/rate}
}
export type Anchor={t:number;delta:number;score:number;alternate:number;inverted:boolean}
export function alignment(rough:ReturnType<typeof overview>,samples:Anchor[]){
 const valid=samples.filter(x=>x.score>.24&&x.score-x.alternate>.055).sort((a,b)=>a.t-b.t)
 const ref=valid[0],last=valid.at(-1)
 let delta=rough.delta,slope=0,mode='能量包络'
 if(ref){
   const best=[...valid].sort((a,b)=>b.score-a.score)[0]
   delta=best.delta;mode='波形精对齐'
   if(last&&valid.length>=3&&last.t-ref.t>30){
     const meanT=valid.reduce((n,x)=>n+x.t,0)/valid.length,meanY=valid.reduce((n,x)=>n+x.delta,0)/valid.length
     const k=valid.reduce((n,x)=>n+(x.t-meanT)*(x.delta-meanY),0)/valid.reduce((n,x)=>n+(x.t-meanT)**2,0)
     const base=meanY-k*meanT
     if(Math.abs(k)<.002&&Math.abs(k*(last.t-ref.t))>.004&&valid.every(x=>Math.abs(base+k*x.t-x.delta)<.008)){
       slope=k;delta=base;mode='波形与时钟偏差'
     }
   }
 }
 const score=Math.max(rough.score,...valid.map(x=>x.score))
 const difference=rough.score-rough.alternate
 const good=rough.score>.23&&difference>.04&&(!!ref||rough.score>.57&&difference>.18)
 return {mode,delta,score,distinct:difference,seconds:rough.seconds,good,slope,inverted:valid.filter(x=>x.inverted).length>valid.length/2,anchors:valid.length}
}
export type Alignment=ReturnType<typeof alignment>
