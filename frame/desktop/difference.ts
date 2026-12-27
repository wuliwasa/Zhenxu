
import type {CompareSpec,ScanResult,Difference,Measure,ChartBin} from '../core/conform'
import {checkBounds} from '../core/conform'
import {assert,clamp} from '../core/model'
type Plane=Uint8Array|Uint16Array
export type Analyze={spec:CompareSpec;w:number;h:number;start:number;stop:number}
type Sample={frame:number;a:Float32Array;b:Float32Array;delta:number;change?:Measure}
const MAX_ITEMS=200
const quality=(m:Difference)=>(m.code==='timing'?2:0)+Math.log2(2+m.pixels)*Math.log2(1+m.peak)+Math.min(2,Math.log10(m.end-m.start))
/** Read matching limited-range Rec.709 planes at the same output frame.
 * Keep at most two lag windows of thumbnails, a histogram and a bounded set of spans. */
export class DifferenceScan {
 private bounds:ReturnType<typeof checkBounds>
 private time:Sample[]=[]
 private stamp:number
 private newest:number
 private run?:Difference
 private cells:number[]=[]
 private cols:number
 private rows:number
 private tile:Uint32Array
 private peaks:Uint16Array
 private hits:Uint32Array
 private chroma:Uint8Array
 private result:ScanResult
 constructor(readonly input:Analyze){
    const {w,h,start,stop,spec}=input
    this.stamp=start;this.newest=start-1
    this.bounds=checkBounds(w,h,spec.area,spec.scope)
    assert(this.bounds.total>=spec.minimum,'选区的有效像素数小于触发门槛。请缩小门槛或扩大检查区域。')
    this.cols=Math.ceil(w/32);this.rows=Math.ceil(h/32)
    const n=this.cols*this.rows
    this.tile=new Uint32Array(n);this.peaks=new Uint16Array(n)
    this.hits=new Uint32Array(n);this.chroma=new Uint8Array(n)
    const bins=Array.from({length:Math.min(720,stop-start)},(_,i)=>({at:start+Math.floor(i*(stop-start)/Math.min(720,stop-start)),peak:0,fraction:0,count:0,shift:0}))
    this.result={checked:0,flagged:0,offsets:0,peak:0,maxMean:0,bins,runs:0,items:[]}
    const {l,t,r,b}=this.bounds
    const sx=spec.scope==='inside'?l:0,ex=spec.scope==='inside'?r:w
    const sy=spec.scope==='inside'?t:0,ey=spec.scope==='inside'?b:h
    for(let yi=0;yi<18;yi++)for(let xi=0;xi<32;xi++){
       const x=Math.floor(sx+(ex-sx)*(xi+.5)/32),y=Math.floor(sy+(ey-sy)*(yi+.5)/18)
       if(spec.scope==='outside'&&x>=l&&x<r&&y>=t&&y<b)continue
       this.cells.push(y*w+x)
    }
    this.cells=[...new Set(this.cells)]
 }
 push(frame:number,a:Plane,b:Plane){
   const {w,h,stop,spec}=this.input
   assert(frame===this.newest+1&&frame<stop&&a.length===w*h*3&&b.length===a.length,'验版帧序号或像素数量不匹配')
   this.newest=frame
   const {l,t,r,b:bt,total}=this.bounds,n=w*h,threshold=spec.epsilon
   const {tile,peaks,hits,chroma,cols}=this
   tile.fill(0);peaks.fill(0)
   let X=w,Y=h,R=-1,B=-1,count=0,sum=0,peak=0
   const inside=spec.scope==='inside',exclude=spec.scope==='outside'
   const lo=inside?l:0,hi=inside?r:w
   // Exact byte comparisons skip unmodified bands. No checksums or luma-only
   // prefilter: a change to any of the three planes must still be found.
   const stride=w*a.BYTES_PER_ELEMENT,plane=h*stride
   const ba=Buffer.from(a.buffer,a.byteOffset,a.byteLength),bb=Buffer.from(b.buffer,b.byteOffset,b.byteLength)
   const upto=inside?bt:h,compareBands=hi-lo>=w/4&&w>=96
   const match=(i:number,j:number)=>ba.compare(bb,i,j,i,j)===0
   let processUntil=-1
   for(let y=inside?t:0; y<upto;y++){
      if(compareBands&&y>=processUntil){
        processUntil=Math.min(upto,y+8)
        const i=y*stride,j=processUntil*stride
        if(match(i,j)&&match(i+plane,j+plane)&&match(i+plane*2,j+plane*2)){
          y=processUntil-1
          continue
        }
      }
      const offset=y*w,row=(y>>5)*cols
      const omitted=exclude&&y>=t&&y<bt
      for(let x=lo;x<hi;x++){
         if(omitted&&x===l){x=r-1;continue}
         const i=offset+x
         const dy=Math.abs(a[i]-b[i]),du=Math.abs(a[i+n]-b[i+n]),dv=Math.abs(a[i+n*2]-b[i+n*2])
         const max=Math.max(dy,du,dv)
         sum+=max
         if(max>peak)peak=max
         if(max<=threshold)continue
         const idx=row+(x>>5)
         tile[idx]++
         if(max>peaks[idx]){peaks[idx]=max;hits[idx]=i;chroma[idx]=max===dy?0:max===du?1:2}
         X=Math.min(X,x);R=Math.max(R,x);Y=Math.min(Y,y);B=Math.max(B,y)
         count++
      }
   }
   const full=this.result
   full.checked++;full.peak=Math.max(full.peak,peak);full.maxMean=Math.max(full.maxMean,sum/total)
   let change:Measure|undefined
   if(count>=spec.minimum){
      let pick=0
      for(let i=0;i<tile.length;i++)if(peaks[i]>peaks[pick]||peaks[i]===peaks[pick]&&tile[i]>tile[pick])pick=i
      const index=hits[pick]
      change={mean:sum/total,pixels:count,fraction:count/total,peak,plane:chroma[pick] as 0|1|2,x:(index%w+.5)/w,y:(Math.floor(index/w)+.5)/h,box:[X/w,Y/h,(R-X+1)/w,(B-Y+1)/h]}
   }
   const k=spec.deep?.25:1
   const u=new Float32Array(this.cells.length),v=new Float32Array(this.cells.length)
   for(let j=0;j<this.cells.length;j++){
      const at=this.cells[j]
      // Only use points in the checked region, including with an exclusion mask.
      u[j]=a[at]*k;v[j]=b[at]*k
   }
   const sample={frame,a:u,b:v,delta:this.dist(u,v),change}
   this.time.push(sample)
   if(frame-this.stamp>=spec.lag)this.record()
 }
 private dist(a:Float32Array,b:Float32Array){
   let sum=0
   for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i])
   return sum/Math.max(1,a.length)
 }
 private record(){
    const x=this.time.find(q=>q.frame===this.stamp)!
    const m=x.change
    if(m){
       let best=x.delta,delay=0,next=x.delta
       if(x.delta>=2&&x.a.length>=30&&m.fraction>.025)for(const q of this.time){
         if(q.frame===x.frame)continue
         const loss=this.dist(x.a,q.b)
         if(loss<best){next=best;best=loss;delay=q.frame-x.frame}
         else if(loss<next)next=loss
       }
       const confidence=delay?1-best/Math.max(.01,x.delta):0
       if(confidence<.72||best>=next*.66||next<.65)delay=0
       const fresh:Difference={...m,code:delay?'timing':m.fraction>.34?'wide':'local',shift:delay,confidence:delay?confidence:0,at:x.frame,start:x.frame,end:x.frame+1}
       const a=this.run
       if(!a||a.code!==fresh.code||a.shift!==delay){
          this.flush();this.run=fresh
       }else{
          if(m.peak>a.peak||m.peak===a.peak&&m.pixels>a.pixels)this.run={...fresh,start:a.start}
          else a.end=x.frame+1
       }
       const out=this.result
       out.flagged++
       if(delay)out.offsets++
       const k=Math.min(out.bins.length-1,Math.floor((x.frame-this.input.start)*out.bins.length/(this.input.stop-this.input.start)))
       const bin=out.bins[k]
       if(m.peak>bin.peak){bin.at=x.frame;bin.peak=m.peak}
       bin.fraction=Math.max(bin.fraction,m.fraction);bin.count++
       if(delay)bin.shift=delay
    }else this.flush()
    this.stamp++
    while(this.time.length&&this.time[0].frame<this.stamp-this.input.spec.lag)this.time.shift()
 }
 private flush(){
    if(!this.run)return
    const out=this.result
    out.runs++
    out.items.push(this.run)
    if(out.items.length>=MAX_ITEMS*2)out.items.sort((a,b)=>quality(b)-quality(a)).length=MAX_ITEMS
    this.run=undefined
 }
 finish(){
    assert(this.newest+1===this.input.stop,'逐帧检查未读到指定尾帧')
    while(this.stamp<=this.newest)this.record()
    this.flush()
    const out=this.result
    if(out.items.length>MAX_ITEMS)out.items.sort((a,b)=>quality(b)-quality(a)).length=MAX_ITEMS
    out.items.sort((a,b)=>a.start-b.start)
    return out
 }
}
