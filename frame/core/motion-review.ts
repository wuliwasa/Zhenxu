import {atKey,dimensions,end,fades,sorted,type Asset,type Clip,type Project,type Sequence} from './model'
import {intersectClips} from './shot-review'

// One 16 × 9 signed descriptor per sample. No reference to the decoder buffer survives.
const W=16,H=9,N=W*H
type MotionPage={from:number;hz:number;bars:number[];centers:number[];tone:Uint8Array;texture:Int8Array}
type Flag={code:'motionRepeat'|'bar';frame:number;stop:number;message:string;blocking:false}
type Peak={i:number;x:number;score:number}
const millis=(t:number)=>Math.round(t*1000)/1000

/** Narrow, vertically consistent shadows in the middle of a shot. Check for a
 * clear view on BOTH sides in time, so permanent posts and bars at cuts do
 * not suffice. This is a sampling hint, not evidence of a face or a defect. */
function darkBands(raw:Uint8Array,n:number,hz:number,w:number,h:number){
 const pad=Math.floor(h*.1),rows=h-2*pad,area=w*h
 const col=new Float32Array(n*w),peaks:Peak[]=[]
 for(let i=0;i<n;i++){
   for(let y=pad;y<h-pad;y++)for(let x=0;x<w;x++)col[i*w+x]+=raw[i*area+y*w+x]/rows
 }
 const radius=Math.max(1,Math.round(hz*.55))
 for(let i=1;i+1<n;i++){
   const k=i*w
   let best:Peak|undefined
   for(let l=Math.max(2,Math.floor(w*.25));l<w*.68;l++){
     const before=(col[k+l-2]+col[k+l-1])/2
     if(col[k+l]>104||before-col[k+l]<13)continue
     let sum=0
     for(let r=l+1;r<=Math.min(w-2,l+Math.ceil(w*.13));r++){
       sum+=col[k+r-1]
       const x=(l+r)/(2*w),shade=sum/(r-l)
       if(x<.32||x>.68||shade>90)continue
       const after=(col[k+r]+col[k+r+1])/2
       const depth=Math.min(before,after)-shade
       if(depth<26||after-col[k+r-1]<13)continue
       let good=0
       for(let y=pad;y<h-pad;y++){
         const o=i*area+y*w
         let total=0
         for(let j=l;j<r;j++)total+=raw[o+j]
         const side=Math.min(raw[o+l-1]+raw[o+l-2],raw[o+r]+raw[o+r+1])/2
         if(side-total/(r-l)>18)good++
       }
       if(good<rows*.58)continue
       const clear=(dir:number)=>{
         for(let j=1;j<=radius;j++){
           const b=(i+j*dir)*w
           if(b<0||b>=col.length)break
           let inside=0,outside=0
           for(let u=0;u<w;u++){
             if(u>=l&&u<r)inside+=col[b+u]
             else outside+=Math.abs(col[b+u]-col[k+u])
           }
           // Don't attribute a cut, exposure change or fade to a moving band.
           if(outside/(w-r+l)>33)break
           if(inside/(r-l)-shade>=Math.max(22,depth*.43)+outside/(w-r+l)*.4)return true
         }
         return false
       }
       if(!clear(-1)||!clear(1))continue
       const score=depth*(good/rows)*(1-Math.abs(x-.5)*2.8)
       if(!best||score>best.score)best={i,x,score}
     }
   }
   if(!best)continue
   const prev=peaks.at(-1)
   if(prev&&i-prev.i<=hz*.85){if(best.score>prev.score)peaks[peaks.length-1]=best}
   else peaks.push(best)
 }
 return peaks.sort((a,b)=>b.score-a.score).slice(0,6).sort((a,b)=>a.i-b.i)
}

export function analyzeMotion(raw:Uint8Array,from:number,hz:number,width:number,height:number):MotionPage{
 if(!Number.isFinite(from)||from<0||!Number.isFinite(hz)||hz<=0||
    !Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<W||height<H)
    throw Error('无效的灰度取样规格')
 const area=width*height,n=Math.floor(raw.length/area)
 const tone=new Uint8Array(n),texture=new Int8Array(n*N),tiles=new Float32Array(N)
 for(let i=0;i<n;i++){
   let sum=0,sum2=0
   for(let y=0;y<H;y++)for(let x=0;x<W;x++){
     const top=Math.floor(y*height/H),bottom=Math.floor((y+1)*height/H)
     const l=Math.floor(x*width/W),r=Math.floor((x+1)*width/W)
     let total=0
     for(let v=top;v<bottom;v++)for(let u=l;u<r;u++)total+=raw[i*area+v*width+u]
     const avg=total/((bottom-top)*(r-l))
     tiles[y*W+x]=avg
     sum+=avg;sum2+=avg*avg
   }
   const mean=sum/N,contrast=Math.sqrt(Math.max(0,sum2/N-mean*mean))
   if(mean<14||mean>243||contrast<9)continue
   tone[i]=Math.round(mean)
   for(let j=0;j<N;j++)texture[i*N+j]=Math.max(-110,Math.min(110,Math.round((tiles[j]-mean)*32/contrast)))
 }
 const peaks=darkBands(raw,n,hz,width,height)
 return {from,hz,bars:peaks.map(b=>millis(from+b.i/hz)),centers:peaks.map(b=>b.x),tone,texture}
}

// Only exclude definite opaque full-screen inserts. Titles, mattes and small
// overlays cannot be assumed to hide the underlying picture.
function covers(c:Clip,a:Asset|undefined,s:Sequence,frame:number){
 const t=frame-c.start
 if(t<0||t>=c.len||!a||a.alpha||a.art||a.layer||a.figure||a.world||a.portrait||a.compound||
   c.mask.shape!=='none'||c.keyer?.enabled||c.roto?.length||c.pins?.length||c.rig||c.bindings?.length||
   c.seam||c.blend&&c.blend!=='normal')return false
 const k=atKey(c,t),f=fades(c,t)
 if(k.rotation||k.opacity*f.alpha<.985||f.slide||Math.min(f.circle,f.diagonal,f.open,f.wipe)<1)return false
 const size=dimensions(c,a,s.w,s.h)
 return size.w*k.scale/s.w>=.995+2*Math.abs(k.x-.5)&&size.h*k.scale/s.h>=.995+2*Math.abs(k.y-.5)
}

type Point={page:MotionPage;i:number;f:number;seconds:number}
// Compute viable five-sample windows once per clip. Static footage never
// enters the pairwise search. Missing or hidden frames break a window.
function candidates(points:Point[]){
 const starts:number[]=[]
 let run=0,bits=0
 for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i]
   if(Math.abs((b.seconds-a.seconds)*b.page.hz-1)>.08){run=bits=0;continue}
   let energy=0
   for(let j=0;j<N&&energy<N*7;j++){
     const delta=a.page.texture[a.i*N+j]-b.page.texture[b.i*N+j]
     energy+=delta*delta
   }
   bits=((bits<<1)|(energy>=N*7?1:0))&15
   if(++run>=4&&[7,11,13,14,15].includes(bits))starts.push(i-4)
 }
 return starts
}

function close(a:Point,b:Point){
 if(Math.abs(a.page.tone[a.i]-b.page.tone[b.i])>25)return false
 let err=0
 for(let j=0;j<N;j++){
   const d=a.page.texture[a.i*N+j]-b.page.texture[b.i*N+j]
   err+=d*d
   if(err>N*49)return false
 }
 return true
}
// Require motion in at least three intervals, in the same tiles AND the same
// direction. Similar stills, a single cut, flashes and global fades don't count.
function movingMatch(a:Point[],b:Point[],i:number,j:number){
 let moving=0
 for(let k=0;k<5;k++){
   const x=a[i+k],y=b[j+k]
   if(!close(x,y))return false
   if(!k)continue
   const u=a[i+k-1],v=b[j+k-1]
   let energy=0,err=0
   for(let p=0;p<N;p++){
     const dx=x.page.texture[x.i*N+p]-u.page.texture[u.i*N+p]
     const dy=y.page.texture[y.i*N+p]-v.page.texture[v.i*N+p]
     energy+=dx*dx+dy*dy
     err+=(dx-dy)*(dx-dy)
   }
   if(energy>=N*20){
     if(err>energy*.32)return false
     moving++
   }
 }
 return moving>=3
}

export function motionReview(p:Project,s:Sequence,pages:ReadonlyMap<string,MotionPage[]>){
 const flags:Flag[]=[]
 if(!pages.size)return {flags}
 const visible=(c:Clip)=>!!c.asset&&!c.hidden&&!c.adjustment&&!c.audioOnly&&!c.repair&&(c.opacity>0||c.keys.some(k=>k.opacity>0))
 const matte=new Set(s.tracks.map(t=>t.matte?.source))
 const layers=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&!matte.has(t.id)&&t.clips.some(visible))
 const main=layers.at(-1)
 if(!main)return {flags}
 const assets=new Map(p.media.map(a=>[a.id,a]))
 const shots=sorted(main.clips.filter(visible))
 const inserts=sorted(layers.slice(0,-1).filter(t=>!t.matte).flatMap(t=>t.clips.filter(visible)))
 const overlap=new Map<Clip,Clip[]>()
 intersectClips(shots,inserts,(a,b)=>{
   if(!overlap.has(a))overlap.set(a,[])
   overlap.get(a)!.push(b)
 })
 const index=new Map<string,MotionPage[]>()
 const recent:{clip:Clip;points:Point[];starts:number[]}[]=[]
 for(const c of shots){
   if(flags.length>=24)break
   const source=assets.get(c.asset!)
   if(!source||source.kind!=='video'||source.changed||source.offline||source.reference||source.compound||
     c.freeze||c.speed<=0||!pages.has(source.id))continue
   if(!index.has(source.id))index.set(source.id,[...pages.get(source.id)!].sort((a,b)=>a.from-b.from))
   const chunks=index.get(source.id)!,until=Math.min(source.duration,c.offset+c.len*c.speed/s.fps)
   const frame=(t:number)=>c.start+Math.round((t-c.offset)*s.fps/c.speed)
   const shown=(f:number)=>f>=c.start&&f<end(c)&&atKey(c,f-c.start).opacity*fades(c,f-c.start).alpha>.5&&
     !overlap.get(c)?.some(o=>covers(o,assets.get(o.asset!),s,f))
   // At most 12 source seconds on each side of a cut at 6 Hz.
   const head:Point[]=[],tail:Point[]=[]
   let previous=-Infinity,lastBar=-Infinity
   // Pages from a survey span at most 30 s, and may overlap when the
   // caller requests a second offset. Skip irrelevant pages by start.
   let lo=0,hi=chunks.length
   while(lo<hi){
     const mid=(lo+hi)>>>1
     if(chunks[mid].from<c.offset-30)lo=mid+1;else hi=mid
   }
   for(let k=lo;k<chunks.length;k++){
     const page=chunks[k]
     const {from,hz,bars,centers,tone}=page
     if(from>=until)break
     if(from+tone.length/hz<=c.offset)continue
     for(let j=0;j<bars.length&&flags.length<24;j++){
       // Reconstruct the sample instant before testing the half-open interval;
       // milliseconds are for display and can round across an in/out point.
       const time=from+Math.round((bars[j]-from)*hz)/hz,x=centers[j],f=frame(time)
       if(time<c.offset||time>=until||time-lastBar<.85||x<c.crop.l||x>1-c.crop.r||!shown(f))continue
       lastBar=time
       flags.push({code:'bar',frame:f,stop:Math.min(end(c),f+Math.max(1,Math.round(s.fps/c.speed/hz))),blocking:false,
         message:'原片中央短暂出现窄暗竖条，逐帧核对主体和前后动作。有意遮镜可保留。'})
     }
     for(let i=Math.max(0,Math.ceil((c.offset-from)*hz-1e-6));i<tone.length;i++){
       const seconds=from+i/hz
       if(seconds>=until-1e-8)break
       if(seconds-previous<.75/hz||!tone[i]||seconds-c.offset>12&&until-seconds>12)continue
       const f=frame(seconds)
       if(!shown(f))continue
       previous=seconds
       const point={page,i,f,seconds}
       if(seconds-c.offset<12&&head.length<72)head.push(point)
       if(until-seconds<=12&&tail.length<72)tail.push(point)
     }
   }
   // Bounded search across the previous cut or a short reaction insert.
   const starts=candidates(head)
   search:for(const old of recent){
     if(old.clip.asset===c.asset||c.start-end(old.clip)>s.fps*4||flags.length>=24)continue
     for(const j of starts)for(const i of old.starts){
       if(!movingMatch(old.points,head,i,j))continue
       const frame=head[j].f,stop=Math.min(end(c),head[j+4].f+1)
       flags.push({code:'motionRepeat',frame,stop,blocking:false,
         message:'本段与前面 F'+old.points[i].f+' 附近不同素材的连续画面及动作相似，核对是否重复播放。'})
       break search
     }
   }
   if(tail.length>=5){recent.unshift({clip:c,points:tail,starts:candidates(tail)});recent.length=Math.min(2,recent.length)}
 }
 return {flags:flags.sort((a,b)=>a.frame-b.frame)}
}
