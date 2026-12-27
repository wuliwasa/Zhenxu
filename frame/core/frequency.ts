/**
 * Windowed stereo analysis. Two real inputs share a complex transform. Every
 * operation scales components of the supplied audio, keeping their phases.
 * Editor and file renderer use the very same analysis grid and overlap rule.
 */
import {clamp} from './model'
import {type Channel,type FFTSize,type Zone,type Spectrum,type Span,sampleRate} from './spectral'
import {fft} from './correlation'

export type Signal=Span&{pcm:Float32Array}
export type NoiseModel={size:FFTSize;power:Float64Array;floor:number;windows:number}
const lim=(n:number)=>Math.max(0,Math.min(1,n))
const soften=(n:number)=>{const x=lim(n);return x*x*(3-2*x)}
export const dbValue=(v:number)=>20*Math.log10(Math.max(1e-8,Math.abs(v)))
export const dbPower=(p:number)=>10*Math.log10(Math.max(1e-16,p))
export const unit=(hz:number,log:boolean)=>log?Math.log1p(hz/60)/Math.log(401):hz/24000
export const hertz=(f:number,log:boolean)=>log?60*Math.expm1(f*Math.log(401)):24000*f

// A 2048-sample speech window would give 23.44 Hz per bin. A 50 Hz
// notch bank with that spacing also cuts much of the voice between harmonics.
// Use a finer grid only for hum and very narrow manual cuts.
export function windowSize(size:FFTSize,z:Zone):FFTSize|65536{
 const width=z.brush?2*z.brush.radius:z.hi-z.lo
 return z.op==='hum'||z.op==='gain'&&width<2*sampleRate/size?65536:size
}
export function editWindow(plan:Spectrum){
  let narrow:WindowFFT|undefined,base:WindowFFT|undefined
  return (z:Zone)=>windowSize(plan.size,z)===65536?(narrow??=new WindowFFT(65536)):(base??=new WindowFFT(plan.size))
}
export class WindowFFT{
 readonly left:Float64Array
 readonly right:Float64Array
 readonly weights:Float64Array
 readonly power:Float64Array
 readonly mono:Float64Array
 readonly hop:number
 readonly half:number
 readonly bins:number
 readonly scale:number
 readonly step:number
 constructor(readonly size:FFTSize|65536){
    this.hop=size>>2;this.half=size>>1;this.bins=this.half+1
    this.left=new Float64Array(size);this.right=new Float64Array(size)
    this.power=new Float64Array(this.bins);this.mono=new Float64Array(this.bins)
    this.scale=(4/size)**2;this.step=sampleRate/size
    this.weights=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(Math.PI*2*i/size))
 }
 read(input:Signal,center:number,side:Channel='both'){
   const {left:l,right:r,size:n,weights:w,half,scale,power}=this
   const a=center-half-input.a,src=input.pcm
   for(let i=0;i<n;i++){
     const o=(i+a)*2
     if(o<0||o+1>=src.length){l[i]=r[i]=0;continue}
     l[i]=src[o]*w[i];r[i]=src[o+1]*w[i]
   }
   fft(l,r,false)
   for(let k=0;k<=half;k++){
      const j=k===0?0:n-k,lr=(l[k]+l[j])*.5,li=(r[k]-r[j])*.5,rr=(r[k]+r[j])*.5,ri=(l[j]-l[k])*.5
      let p
      if(side==='both')p=.5*(lr*lr+li*li+rr*rr+ri*ri)
      else if(side==='left')p=lr*lr+li*li
      else if(side==='right')p=rr*rr+ri*ri
      else p=side==='center'?((lr+rr)**2+(li+ri)**2)*.25:((lr-rr)**2+(li-ri)**2)*.25
      power[k]=p*scale
   }
   return power
 }
 /** Inverse-transform only the change. Unselected samples never need to pass
  * through an FFT and remain bit-exact, including the opposite stereo side. */
 difference(mult:Float64Array,side:Channel){
    const {left:l,right:r,size:n,half}=this
    for(let k=0;k<=half;k++){
       const j=k===0?0:n-k,v=mult[k]-1
       if(side==='both'||!v){l[k]*=v;r[k]*=v;if(k!==j){l[j]*=v;r[j]*=v};continue}
       let lr=(l[k]+l[j])*.5,li=(r[k]-r[j])*.5,rr=(r[k]+r[j])*.5,ri=(l[j]-l[k])*.5
       if(side==='left'){rr=0;ri=0}
       else if(side==='right'){lr=0;li=0}
       else{
         const s=side==='center'?1:-1
         lr=(lr+rr*s)*.5;li=(li+ri*s)*.5;rr=lr*s;ri=li*s
       }
       l[k]=(lr-ri)*v;r[k]=(li+rr)*v
       if(j!==k){l[j]=(lr+ri)*v;r[j]=(rr-li)*v}
    }
    fft(l,r,true)
 }
}
const localMean=(p:Float64Array,i:number)=>.5*p[i]+.2*(p[Math.max(0,i-1)]+p[Math.min(p.length-1,i+1)])+.05*(p[Math.max(0,i-2)]+p[Math.min(p.length-1,i+2)])
export function noiseModel(input:Signal,size:FFTSize,auto:boolean):NoiseModel{
  const ctx=new WindowFFT(size),total=input.b-input.a
  if(total<Math.min(size,2400))throw Error('采样太短，请至少选择 0.05 秒的背景声')
  const frames=Math.min(192,Math.max(1,Math.ceil((total-size)/ctx.hop)+1))
  const start=input.a+Math.floor(Math.min(size,total)*.5)
  const matrix=Array.from({length:ctx.bins},()=>new Float64Array(frames))
  for(let i=0;i<frames;i++){
     const p=ctx.read(input,Math.round(start+i*Math.max(0,total-size)/Math.max(1,frames-1)))
     for(let k=0;k<ctx.bins;k++)matrix[k][i]=p[k]
  }
  const raw=new Float64Array(ctx.bins),power=new Float64Array(ctx.bins)
  for(let k=0;k<ctx.bins;k++){
    const values=matrix[k].sort()
    // Ignore digital zero-padding in automatic learning, which would
    // otherwise make all of the estimated background identically zero.
    let lo=0
    if(auto)while(lo+1<frames&&values[lo]<1e-14)lo++
    raw[k]=values[Math.min(frames-1,lo+Math.floor((frames-lo)*(auto?.18:.67)))]*(auto?3.35:1)
  }
  let rms=0
  for(let k=0;k<ctx.bins;k++){power[k]=localMean(raw,k);rms+=power[k]}
  return {size,power,floor:dbPower(rms/3),windows:frames}
}

type Band=[number,number]
export function spansAt(z:Zone,at:number):Band[]{
 const pen=z.brush
 if(!pen)return [[z.lo,z.hi]]
 const bands:Band[]=[]
 const {line,time,radius}=pen
 for(let i=0;i<line.length;i++){
   const [a,u]=line[Math.max(0,i-1)],[b,v]=line[i]
   if(at<Math.min(a,b)-time||at>Math.max(a,b)+time)continue
   const span=b-a
   if(!span){
     const r=radius*Math.sqrt(Math.max(0,1-((at-a)/time)**2))
     bands.push([Math.min(u,v)-r,Math.max(u,v)+r]);continue
   }
   // Vertical slice through the capsule swept by a brush in time and frequency.
   const x=(at-a)/time,dx=span/time,dy=(v-u)/radius
   const q=dy*Math.sign(dx)/Math.hypot(dx,dy)
   const ends=[lim((x-q)/dx),lim((x+q)/dx)]
   let lo=Infinity,hi=-Infinity
   for(const f of ends){
     const r=radius*Math.sqrt(Math.max(0,1-(x-f*dx)**2)),m=u+(v-u)*f
     lo=Math.min(lo,m-r);hi=Math.max(hi,m+r)
   }
   if(hi>lo)bands.push([lo,hi])
 }
 if(bands.length<2)return bands
 bands.sort((a,b)=>a[0]-b[0])
 const result=[bands[0]]
 for(let i=1;i<bands.length;i++){
    const top=result[result.length-1],b=bands[i]
    if(top[1]>=b[0])top[1]=Math.max(top[1],b[1])
    else result.push(b)
 }
 return result
}
/** Smallest live hit wins over later full-range repairs. Brushed selections
 * use the same capsule union as the FFT, not a rectangular bounding box. */
export function zoneAt(zones:Zone[],at:number,hz:number){
 let best=Infinity,hit=-1,off=true
 for(let i=zones.length-1;i>=0;i--){
   const z=zones[i]
   if(z.a>at||at>=z.b||hz<z.lo||hz>z.hi||z.off&&!off)continue
   for(const [a,b] of spansAt(z,at)){
     if(hz<a||hz>b)continue
     const area=(z.b-z.a)*(b-a)
     if(area<best||off&&!z.off){hit=i;best=area;off=!!z.off}
   }
 }
 return hit
}
function weights(ctx:WindowFFT,z:Zone,at:number,profile?:NoiseModel){
 const {power:p,mono:gain,half,step}=ctx
 gain.fill(1)
 const bands=spansAt(z,clamp(at,z.a,z.b-1))
 let reduction=z.db
 if(z.op==='ess'){
   let high=0,low=0
   for(let k=1;k<=half;k++){
     const f=k*step
     if(f>=z.lo&&f<=z.hi)high+=p[k]
     if(f>=110&&f<4000)low+=p[k]
   }
   const relative=dbPower(high)-dbPower(low)
   reduction*=soften(.5+(relative-z.bias)/16)*soften((dbPower(high)+66)/16)
 }
 const powerBias=10**(z.bias/10)
 const factor=10**(reduction/20)
 for(const [low,high] of bands){
    const fine=high-low<=2*step
    const left=Math.max(0,Math.ceil(low/step-(fine?.5:0))),right=Math.min(half,Math.floor(high/step+(fine?.5:0)))
    const taper=Math.max(0,(high-low)*z.edge)
    for(let k=left;k<=right;k++){
       const f=k*step
       let v=fine?lim((Math.min(f+step*.5,high)-Math.max(f-step*.5,low))/step):taper===0?1:Math.min(low<=0?1:soften((f-low)/taper),high>=23999.999?1:soften((high-f)/taper))
       if(z.op==='hum'){
          const multiple=Math.max(1,Math.round(f/z.mains)),d=Math.abs(f-z.mains*multiple)
          v*=soften((2.4*step-d)/(1.25*step))
       }
       if(z.op==='clean'){
          const noise=profile?.power[k]||0
          if(noise<1e-15)continue
          const energy=localMean(p,k)
          const ratio=energy/(noise*powerBias+1e-18)
          v*=1/(1+ratio*Math.sqrt(ratio))
          gain[k]=10**(v*reduction/20)
       }else gain[k]=1+(factor-1)*v
    }
 }
 return gain
}
/**
 * Return only [range.a,range.b) in interleaved stereo. Samples needed on
 * either side come from the unmodified input. Align to the absolute sample
 * grid so a preview or a second file block does not restart the FFT phase.
 */
export function zoneBlock(input:Signal,range:Span,z:Zone,ctx:WindowFFT,profile?:NoiseModel):Float32Array{
 const {size:n,hop,half,weights:w,left,right}=ctx
 const start=range.a,stop=range.b,length=stop-start
 const out=input.pcm.slice((start-input.a)*2,(stop-input.a)*2)
 if(out.length!==length*2)throw Error('音频预读范围不足')
 if(z.off||z.db===0||stop<=z.a||start>=z.b)return out
 const change=new Float64Array(out.length)
 const begin=Math.max(z.a,start),end=Math.min(z.b,stop)
 const norm=2/(3*n)
 for(let center=Math.floor((begin-half)/hop)*hop+hop;center<end+half;center+=hop){
    ctx.read(input,center,z.side)
    const level=weights(ctx,z,center,profile)
    ctx.difference(level,z.side)
    const first=center-half
    const s=Math.max(0,begin-first),e=Math.min(n,end-first)
    for(let i=s,j=2*(first+s-start);i<e;i++,j+=2){
       const alpha=norm*w[i]
       change[j]+=left[i]*alpha;change[j+1]+=right[i]*alpha
    }
 }
 const fade=Math.min(.5*(z.b-z.a),Math.round(z.fade*sampleRate/1000))
 for(let i=begin,j=(begin-start)*2;i<end;i++,j+=2){
    const mix=fade>0?soften(Math.min(i-z.a,z.b-1-i)/fade):1
    if(z.side!=='right')out[j]+=mix*change[j]
    if(z.side!=='left')out[j+1]+=mix*change[j+1]
 }
 return out
}
export function changeSignal(source:Signal,plan:Spectrum,profile?:NoiseModel){
 const signal={...source,pcm:source.pcm.slice()},select=editWindow(plan)
 for(const z of plan.zones){
    const a=Math.max(z.a,signal.a),b=Math.min(z.b,signal.b)
    if(a>=b||z.off||z.db===0)continue
    signal.pcm.set(zoneBlock(signal,{a,b},z,select(z),profile),2*(a-signal.a))
 }
 return signal
}
export type Energy={peak:number;rms:number;over:number}
export function energy(values:Float32Array):Energy{
 let sum=0,peak=0,over=0
 for(let i=0;i<values.length;i++){
   const v=values[i],a=Math.abs(v)
   sum+=v*v
   if(a>peak)peak=a
   if(a>1)over++
 }
 if(!Number.isFinite(sum))throw Error('音频中存在无效采样')
 return {rms:Math.sqrt(sum/Math.max(1,values.length)),peak,over}
}
export function section(source:Signal,span:Span):Signal{
 const a=Math.max(source.a,span.a),b=Math.min(source.b,span.b)
 if(a>=b)throw Error('没有这一段声音数据')
 return {a,b,pcm:source.pcm.subarray(2*(a-source.a),2*(b-source.a))}
}
