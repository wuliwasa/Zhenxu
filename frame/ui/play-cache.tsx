import React,{useEffect,useState,useRef} from 'react'
import {active,lengthOf,type Project} from '../core/model'
import {workRange,bestRanges,type Span,type CacheSpan} from '../core/workrange'
import {state,getP,run,use,useProject,call,set,toast,close} from './store'
import {clock} from './clock'
import {ExactVideo} from './decoder'

type View={p:Project;quality:number;parts:ReturnType<typeof bestRanges>}
let current:View|undefined
export async function cachePictures(region?:Span,resolution?:number){
 const p=getP(),s=active(p)
 if(!lengthOf(s)){toast('请先将素材放在时间线上');return}
 const area=region??workRange(s,state.focus,clock.frame)
 const short=Math.min(s.w,s.h)
 const requested=resolution??(state.quality<0?1080:state.quality||2160)
 const quality=[360,540,720,1080,2160].find(q=>q>=requested)??2160
 const id=await run('cache-pictures',{project:p.id,sequence:p.active,revision:p.revision,quality,...area})
 if(id&&state.snap?.project===p){
   if(state.modal?.name==='proof')close()
   if(Math.min(short,state.quality<0?1080:state.quality||short)>quality)set({quality})
   set({cachedPlayback:true})
   toast('正在后台预渲染选区。标尺下的绿线表示可复用画面。')
 }
}
export function CacheBar({px,pad,lo,hi}:{px:number;pad:number;lo:number;hi:number}){
 const p=useProject(),quality=use('quality'),enabled=use('cachedPlayback')
 const [info,I]=useState<View>()
 const [version,V]=useState(0)
 const hadParts=useRef(false)
 useEffect(()=>window.zx.on((event)=>{if(event==='playcache')V(n=>n+1)}),[])
 useEffect(()=>{
    if(!enabled){
      current=undefined;I(undefined)
      if(hadParts.current)clock.paint()
      hadParts.current=false
      return
    }
    let stopped=false
    const seq=active(p),height=Math.min(seq.w,seq.h,quality<0?1080:quality||Infinity)
    const timer=window.setTimeout(()=>{
       if(stopped||state.snap?.project!==p)return
       void call<CacheSpan[]>('cached-pictures',{project:p.id,revision:p.revision,sequence:p.active}).then(data=>{
         if(stopped||state.snap?.project!==p)return
         current={p,quality,parts:bestRanges(data,height)}
         const hasParts=!!current.parts.length
         if(hasParts||hadParts.current){
           I(hasParts?current:undefined)
           clock.paint()
         }
         hadParts.current=hasParts
       }).catch(()=>{})
    },55)
    return ()=>{stopped=true;clearTimeout(timer);if(current?.p===p)current=undefined}
 },[p,quality,enabled,version])
 if(!enabled||!info||info.p!==p||info.quality!==quality)return null
 return <>{info.parts.filter(x=>x.hi>lo&&x.lo<hi).map(x=><i className="cached-bar" key={x.lo} data-cache={x.span.key} style={{position:'absolute',height:2,left:pad+x.lo*px,bottom:0,width:Math.max(.5,(x.hi-x.lo)*px),pointerEvents:'none',background:'#53d69d',zIndex:3}}/>)}</>
}
type Source={decoder:ExactVideo;file:string}
export class CachedVideo{
 private open=new Map<string,Source>()
 private rejected=new Set<string>()
 clear(){for(const src of this.open.values())src.decoder.close();this.open.clear();this.rejected.clear()}
 paint(p:Project,frame:number,g:CanvasRenderingContext2D,refresh:()=>void){
   const parts=current?.p===p&&current.quality===state.quality&&state.cachedPlayback?current.parts:undefined
   if(!parts?.length||state.layers||state.draft||clock.rate<0||clock.rate>2){
     if(this.open.size)this.clear()
     return false
   }
   const fps=clock.fps,keep=new Set<string>()
   let l=0,r=parts.length
   while(l<r){const m=(l+r)>>>1;if(parts[m].hi<=frame)l=m+1;else r=m}
   let drawn=false
   for(let i=l;i<parts.length&&i<=l+1;i++){
     const x=parts[i],span=x.span,key=span.key
     if(x.lo>frame+fps*.86||this.rejected.has(key))break
     const sec=(Math.max(frame,x.lo)-span.lo)/fps
     let source=this.open.get(key)
     const file='zxmedia://smooth/'+key+'/file'
     if(!source){
       if(!ExactVideo.supports(file))continue
       const decoder=new ExactVideo(file,sec,span.height>1080,refresh,()=>{
         this.rejected.add(key);this.open.delete(key);refresh()
       })
       source={decoder,file};this.open.set(key,source)
     }
     keep.add(key)
     const pic=source.decoder.at(sec)
     if(x.lo<=frame&&clock.playing&&pic&&Math.abs(pic.timestamp/1e6-sec)<.48/fps){
        g.drawImage(pic,0,0,g.canvas.width,g.canvas.height)
        drawn=true
     }
   }
   for(const [k,v] of this.open)if(!keep.has(k)){v.decoder.close();this.open.delete(k)}
   return drawn
 }
}
