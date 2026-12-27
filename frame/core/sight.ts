import {atKey,clamp,dimensions,type Asset,type Clip,type Sequence,end,isCovering,tc,type QC} from './model'
import {type Attention,focusPatch,frameBox} from './framing'
import {layoutText} from './caption'

export type Box=[left:number,top:number,width:number,height:number,confidence:number]
export type FaceSample={f:number;boxes:Box[]}
export type Rect={l:number;t:number;r:number;b:number}
const area=(a:Rect)=>Math.max(a.r-a.l,0)*Math.max(a.b-a.t,0)
const intersect=(a:Rect,b:Rect)=>Math.max(0,Math.min(a.r,b.r)-Math.max(a.l,b.l))*Math.max(0,Math.min(a.b,b.b)-Math.max(a.t,b.t))
const screen={l:0,t:0,r:1,b:1}
const fraction=(a:Rect,b:Rect)=>intersect(a,b)/Math.max(1e-8,area(a))
function large(boxes:Box[]){
 const weight=(b:Box)=>b[2]*b[3]*b[4]**2
 const ordered=boxes.filter(b=>b[4]>=.72).sort((a,b)=>weight(b)-weight(a))
 if(!ordered.length)return []
 return ordered.filter(b=>weight(b)>=.22*weight(ordered[0])).slice(0,6)
}
export function projectRect(s:Sequence,c:Clip,a:Asset,f:number,b:Box):Rect{
 const [x,y,w,h]=b,k=atKey(c,f),d=dimensions(c,a,s.w,s.h)
 const sx=d.w*k.scale/s.w,sy=d.h*k.scale/s.h
 const l=k.x+((c.flipX?1-x-w:x)-.5)*sx,t=k.y+((c.flipY?1-y-h:y)-.5)*sy
 return {l,t,r:l+w*sx,b:t+h*sy}
}
export function faceScore(s:Sequence,c:Clip,a:Asset,frames:FaceSample[]){
 let loss=0,weight=0,clipped=0,total=0
 let worst=-1,position=0
 for(const {f,boxes} of frames){
   const main=large(boxes)
   if(!main.length)continue
   let miss=0,weights=0
   for(const b of main){
     const face=projectRect(s,c,a,f,b)
     const missing=1-fraction(face,screen)
     const score=b[2]*b[3]*b[4]
     weight+=score;loss+=missing*score
     miss+=missing*score;weights+=score
   }
   total++
   if(miss/weights>.095)clipped++
   if(miss/weights>worst){worst=miss/weights;position=f}
 }
 return {loss:loss/Math.max(1e-7,weight),clipped,total,position}
}
/** Follow a group if it fits within the crop. Smooth in source space, then validate in the actual viewport. */
export function protectFaces(s:Sequence,c:Clip,a:Asset,frames:FaceSample[],fixed=false,base:Attention[]=[]){
 const box=frameBox(s,c,a),idx=box.axis==='x'?0:1,half=box.window*.5
 const samples:Attention[]=[],cuts=base.filter(v=>v.cut).map(v=>v.f)
 let i=0,last:number|undefined
 for(const {f,boxes} of frames){
    let cut=false
    while(i<cuts.length&&cuts[i]<=f){i++;cut=true;last=undefined}
    const bound=(b:Box)=>[b[idx],b[idx]+b[idx+2]]
    const group=large(boxes)
    if(!group.length){samples.push({f,center:last??.5,conf:0,cut});continue}
    const left=Math.min(...group.map(b=>bound(b)[0])),right=Math.max(...group.map(b=>bound(b)[1]))
    let l=left,r=right
    if(right-left>box.window*.92){
       const nearest=group.find(b=>last!=null&&Math.abs(b[idx]+b[idx+2]/2-last)<.18*box.window&&b[2]*b[3]>.67*group[0][2]*group[0][3])
       ;[l,r]=bound(nearest||group[0])
    }
    const room=idx===1?Math.min((box.window-(r-l))*.18,box.window*.1):0
    const mid=clamp((l+r)/2+Math.max(0,room),half,1-half)
    const jump=last!=null&&Math.abs(mid-last)>box.window*.78
    last=mid
    samples.push({f,center:mid,conf:1,cut:cut||jump})
 }
 // Only fill short gaps that are supported by adjacent detections. A single low-confidence match cannot move a long shot.
 const first=samples.findIndex(v=>v.conf)
 const hits=samples.filter(v=>v.conf).length
 const before=faceScore(s,c,a,frames)
 if(first<0||hits<Math.min(2,frames.length)||hits<frames.length*.36||box.window>=.99)return {before,after:before}
 for(let j=0;j<samples.length;j++){
   const v=samples[j]
   if(v.conf)continue
   const l=j===0?undefined:samples[j-1]
   const r=samples.slice(j+1).find(n=>n.conf||n.cut)
   if(!l&&r&&!r.cut)v.center=r.center
   else if(l&&r&&!r.cut&&!v.cut)v.center=l.center+(r.center-l.center)*(v.f-l.f)/(r.f-l.f)
   else if(l&&!v.cut)v.center=l.center
   else if(r&&!r.cut)v.center=r.center
   else v.center=.5
   v.conf=.28
 }
 const patch=focusPatch(c,s,box,samples,fixed)
 const after=faceScore(s,{...c,...patch},a,frames)
 if(after.clipped>before.clipped||after.loss>before.loss-.008&&after.clipped===before.clipped)return {before,after:before}
 return {before,after,patch}
}

export function textRect(c:Clip,s:Sequence,f:number,y=c.y):Rect{
 const k=atKey(c,f),layout=layoutText(c,s.w,s.h),dw=layout.w*k.scale/s.w,dh=layout.h*k.scale/s.h
 const l=k.x-dw*(c.style?.align==='left'?0:c.style?.align==='right'?1:.5),mid=k.y+(y-c.y)
 return {l:l-.015,r:l+dw+.015,t:mid-dh/2-.014,b:mid+dh/2+.014}
}
export type FaceView={start:number;out:number;boxes:Rect[]}
export function views(s:Sequence,c:Clip,a:Asset,frames:FaceSample[]){
 return frames.map(({f,boxes},i)=>({
    start:c.start+(i===0?0:Math.ceil((frames[i-1].f+f)*.5)),
    out:i+1<frames.length?c.start+Math.ceil((frames[i+1].f+f)*.5):end(c),
    boxes:large(boxes).map(b=>projectRect(s,c,a,f,b)).filter(b=>fraction(b,screen)>.34&&area(b)>.002)
 })).filter(v=>v.boxes.length)
}
function coverage(c:Clip,s:Sequence,y:number,frames:FaceView[]){
 let max=0,f=c.start,intersects=0,n=0
 for(const frame of frames){
   const at=Math.max(c.start,frame.start)
   const text=textRect(c,s,at-c.start,y)
   for(const b of frame.boxes){
      const v=fraction(b,text)
      if(v>max){max=v;f=at}
      if(v>.04)intersects++
      n++
   }
 }
 return {max,f,intersects,n}
}
export function simpleVisual(c:Clip){
 return c.type==='video'&&!c.hidden&&c.opacity>=.8&&!c.adjustment&&(!c.rig||!!c.rig.off)&&!c.pins?.length&&c.mask.shape==='none'&&!c.roto?.some(m=>!m.off)&&!c.rotation&&!c.keys.some(k=>k.rotation||k.opacity<.8)
}
/** Repair only an entire caption, not its words or timing. Decline mixed corrections without a clearly better placement. */
export function moveCaptions(s:Sequence,observations:FaceView[],repair:boolean,notes:string[],limit?:Set<string>){
 const issues:QC[]=[]
 const marks=s.marks.map(m=>m.frame)
 const matte=new Set(s.tracks.map(t=>t.matte?.source))
 const tracks=s.tracks.filter(t=>t.type==='text'&&!t.hidden&&!matte.has(t.id))
 const frames=observations.slice().sort((a,b)=>a.start-b.start)
 const items=tracks.flatMap(t=>t.clips.filter(c=>!c.hidden&&c.text&&c.opacity>0).map(c=>({c,t}))).sort((a,b)=>a.c.start-b.c.start)
 let touched=0,last:number|undefined,processed=0,first=0,obstacle=0
 for(const {c,t} of items){
   if(!c.caption||c.rotation!==0||limit&&!limit.has(c.id))continue
   while(first<frames.length&&frames[first].out<=c.start)first++
   const active:FaceView[]=[]
   for(let i=first;i<frames.length&&frames[i].start<end(c);i++)if(frames[i].out>c.start)active.push(frames[i])
   if(!active.length)continue
   processed++
   const prior=coverage(c,s,c.y,active)
   if(prior.max<.065)continue
   if(repair&&!t.locked&&!c.locked&&!c.keys.length&&!t.matte&&!c.group&&!marks.some(f=>isCovering(c,f))){
      while(obstacle<items.length&&end(items[obstacle].c)<=c.start)obstacle++
      const blocked:Rect[]=[]
      let unsafe=false
      for(let i=obstacle;i<items.length&&items[i].c.start<end(c);i++){
        const other=items[i].c
        if(other===c||end(other)<=c.start)continue
        if(other.keys.length||other.rotation){unsafe=true;break}
        blocked.push(textRect(other,s,0))
      }
      if(!unsafe){
        const alternatives=[...new Set([last,.905,.85,.8,.743,.68,.625,.17,.235,.305,.385,.53].filter((x):x is number=>x!=null))]
        const choices=alternatives.filter(y=>{
           const b=textRect(c,s,0,y)
           return b.t>=.06&&b.b<=.95&&b.l>=0&&b.r<=1&&!blocked.some(z=>intersect(b,z)>.00001)
        }).map(y=>({y,result:coverage(c,s,y,active),cost:Math.abs(c.y-y)+(last==null?0:.19*Math.abs(y-last))}))
        const option=choices.filter(x=>x.result.max<.005&&!x.result.intersects).sort((a,b)=>a.cost-b.cost)[0]
        if(option){
           const before=c.y
           c.y=option.y;last=option.y;touched++
           if(touched<=10)notes.push(`${tc(prior.f,s.fps)} · 避让面部，字幕高度 ${Math.round(before*100)}% → ${Math.round(c.y*100)}%，复核相同的 ${active.length} 个取样位置。`)
           continue
        }
      }
   }
   issues.push({name:'字幕可能遮挡面部',f:prior.f,clip:c.id,kind:'warn',end:end(c),detail:`${c.text?.slice(0,36)} · 预计覆盖检测框 ${Math.round(prior.max*100)}%，请结合实际画面检查。`})
 }
 return {issues,touched,processed}
}
