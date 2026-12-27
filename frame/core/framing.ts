
import {type Asset,type Clip,type Key,type Sequence,clamp,dimensions,newKey} from './model'
export interface Attention{f:number;center:number;conf:number;cut:boolean}
export interface Framing{axis:'x'|'y';window:number;span:number;flip:boolean}
export function frameBox(s:Sequence,c:Clip,a:Asset):Framing{
 const dims=dimensions({...c,fit:'cover'},a,s.w,s.h),x=dims.w/s.w,y=dims.h/s.h
 return {axis:x>=y?'x':'y',window:1/Math.max(x,y),span:Math.max(x,y),flip:x>=y?c.flipX:c.flipY}
}
export function canReframe(c:Clip){
 return c.type==='video'&&!c.roto?.some(m=>!m.off)&&!c.rig&&!c.pins?.length&&!c.adjustment&&!c.locked&&!c.hidden&&!c.freeze&&!c.rotation&&c.scale===1&&c.x===.5&&c.y===.5&&!c.keys.length&&c.mask.shape==='none'&&!c.repair
}
/** Determine likely visual focus along the cropped axis. No person identity or training data is involved. */
export function measureAttention(bytes:Uint8Array,w:number,h:number,frames:number[],box:Framing){
 const stride=w*h*3,horizontal=box.axis==='x',n=horizontal?w:h,extent=clamp(box.window,2/n,1)
 const samples:Attention[]=[]
 let last:Uint8Array|undefined,prior=.5,prevHist:Uint32Array|undefined
 const px=(k:number)=>clamp((k+.5)/n,0,1)
 for(let k=0;k<frames.length;k++){
  const frame=bytes.subarray(k*stride,(k+1)*stride)
  const hist=new Uint32Array(512)
  for(let i=0;i<stride;i+=3)hist[(frame[i]>>5)*64+(frame[i+1]>>5)*8+(frame[i+2]>>5)]++
  const cut=!!prevHist&&hist.reduce((v,x,i)=>v+Math.abs(x-prevHist![i]),0)/(2*w*h)>.64
  if(cut){prior=.5;last=undefined}
  const raw=new Float32Array(n)
  let motion=0,center=0,sum=0
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=(y*w+x)*3,bucket=horizontal?x:y
    const r=frame[i],g=frame[i+1],b=frame[i+2]
    const rare=1-Math.min(1,Math.sqrt(hist[(r>>5)*64+(g>>5)*8+(b>>5)]/(w*h)*6))
    const luma=.28*r+.55*g+.17*b
    const grad=(Math.abs(g-frame[i-2])+Math.abs(g-frame[i-3*w+1])+Math.abs(r-frame[i-3])+Math.abs(b-frame[i-3*w+2]))/4
    const diff=last?Math.abs(g-last[i+1])*.5+Math.abs(r-last[i])*.25+Math.abs(b-last[i+2])*.25:0
    const detail=Math.min(1,Math.max(0,grad-2)/44)
    const moving=Math.min(1,Math.max(0,diff-8)/48)
    const edge=Math.min(1,x/(.08*w),(w-1-x)/(.08*w),y/(.06*h),(h-1-y)/(.06*h))
    const factor=edge*(.7+.3*Math.sin(Math.PI*x/w))*(.66+.34*Math.sin(Math.PI*y/h))
    const local=factor*(.009+.2*rare*(luma>28?.9:.4)+detail*(.9+.42*rare)+moving*(1+detail))
    raw[bucket]+=local;motion+=moving;sum+=local
  }
  let best=-1,mid=0,peak=.5
  function score(pos:number){
    let weight=0
    for(let i=0;i<n;i++){
      const d=Math.abs(px(i)-pos)/extent
      if(d<.51)weight+=raw[i]*(1-2.4*d*d)
    }
    return weight/Math.max(.001,sum)
  }
  mid=score(.5)
  for(let i=0;i<n;i++){
    const u=clamp(px(i),extent*.5,1-extent*.5)
    const scoreHere=score(u)-Math.abs(u-.5)*.038-Math.abs(u-prior)*.061
    if(scoreHere>best){peak=u;best=scoreHere}
  }
  const useful=sum/(w*h)>.013
  const confidence=useful?clamp((best-mid)/(.12+.08*extent),0,1):0
  center=.5+(peak-.5)*confidence
  if(last&&Math.abs(prior-center)<.022*extent)center=prior
  samples.push({f:frames[k],center,conf:confidence,cut})
  prior=center;last=frame;prevHist=hist
 }
 return samples
}
function simplify(v:Attention[],tol:number){
 if(v.length<=2)return v
 const keep=new Set<number>([0,v.length-1]),pending=[[0,v.length-1]]
 while(pending.length){
  const [l,r]=pending.pop()!
  let d=tol,i=-1
  for(let x=l+1;x<r;x++){
    const k=(v[x].f-v[l].f)/(v[r].f-v[l].f)
    const e=Math.abs(v[x].center-((1-k)*v[l].center+k*v[r].center))
    if(e>d){i=x;d=e}
  }
  if(i>=0){keep.add(i);pending.push([l,i],[i,r])}
 }
 return [...keep].sort((a,b)=>a-b).map(x=>v[x])
}
export function focusPatch(c:Clip,s:Sequence,box:Framing,attention:Attention[],staticView:boolean){
 const grouped:Attention[][]=[[]]
 for(const p of attention){
   if(p.cut&&grouped.at(-1)!.length)grouped.push([])
   grouped.at(-1)!.push({...p})
 }
 const keys:Key[]=[]
 for(const list of grouped){
  if(!list.length)continue
  const strong=list.filter(n=>n.conf>.3)
  const positions=strong.map(x=>x.center).sort((a,b)=>a-b)
  const mid=positions[Math.floor(positions.length*.5)]??.5
  if(staticView||strong.length<=1||positions.at(-1)!-positions[0]<.044*box.window){
    for(const v of list)v.center=strong.length>=Math.max(1,list.length*.18)?mid:.5
  }else{
   const avg=list.map((e,i)=>{
    let val=0,n=0,time=0,sq=0,cross=0
    for(let j=Math.max(0,i-6);j<Math.min(list.length,i+7);j++){
      const t=list[j],d=Math.abs(e.f-t.f)/s.fps
      const weight=Math.exp(-d*d/.16)*(.22+t.conf*.78)
      const dt=(t.f-e.f)/s.fps
      time+=weight*dt;sq+=weight*dt*dt;cross+=weight*dt*t.center
      val+=weight*t.center;n+=weight
    }
    const slope=(cross-time*val/n)/Math.max(.00001,sq-time*time/n)
    return clamp(val/n-.82*slope*time/n,box.window/2,1-box.window/2)
   })
   // Symmetric velocity limit removes twitches without making follow shots lag behind the subject.
   for(const dir of [1,-1]){
    for(let i=dir===1?1:list.length-2;i>=0&&i<list.length;i+=dir){
      const prev=avg[i-dir],dt=Math.abs(list[i].f-list[i-dir].f)/s.fps
      const cap=dt*box.window*1.6
      avg[i]=prev+clamp(avg[i]-prev,-cap,cap)
    }
   }
   for(const [i,n] of list.entries())n.center=avg[i]
  }
  if(!staticView&&list===grouped.at(-1)&&list.length>=3){
    const last=list.at(-1)!,prev=list.at(-3)!,gap=c.len-1-last.f
    if(gap>0){
      const tail=clamp((last.center-prev.center)*gap/(last.f-prev.f),-box.window*.08,box.window*.08)
      list.push({...last,f:c.len-1,center:clamp(last.center+tail,box.window/2,1-box.window/2)})
    }
  }
  const ticks=simplify(list,.009*box.window)
  for(const [i,p] of ticks.entries()){
    if(i===0&&keys.length)keys.at(-1)!.ease='hold'
    if(i===1&&ticks.length===2&&Math.abs(p.center-ticks[0].center)<.0001)continue
    const k=newKey(c,p.f),bound=Math.min(3.5,(box.span-1)*.5)
    k[box.axis]=.5+clamp((.5-p.center)*box.span*(box.flip?-1:1),-bound,bound)
    keys.push(k)
  }
 }
 if(keys.length<2||keys.every(k=>Math.abs(k[box.axis]-keys[0][box.axis])<.002)){
   return {fit:'cover' as const,...(keys[0]?{x:keys[0].x,y:keys[0].y}:{}),keys:[]}
 }
 return {fit:'cover' as const,x:keys[0].x,y:keys[0].y,keys}
}
