import {type Project,type Clip,type Sequence,type Mark,mediaBy,clamp,end,frameAt,uid} from './model'
import {type Op} from './edit'
export type Attack={time:number;strength:number}
export type Rhythm={hits:Attack[];bpm:number;confidence:number;length:number}
export type Pulse={frame:number;strength:number}
export const beatOptions={gate:35,interval:.28,window:.3}
export type BeatSettings=typeof beatOptions
/** Relative onset strength for 10 ms windows. Uses a moving floor to follow changes of loudness. */
export function peaks(flux:ArrayLike<number>,rate=100):Rhythm{
 const hits:Attack[]=[],smooth=new Float32Array(flux.length)
 let total=0
 for(let i=0;i<flux.length;i++){
  smooth[i]=flux[i]+.42*((flux[i-1]||0)+(flux[i+1]||0))+.15*((flux[i-2]||0)+(flux[i+2]||0))
  total+=smooth[i]
 }
 const mean=total/Math.max(1,flux.length)
 const length=flux.length/rate
 if(mean<.0000001)return {hits,bpm:0,confidence:0,length}
 const delta=Math.round(rate*.3)
 let sum=0
 for(let i=0;i<Math.min(delta,flux.length);i++)sum+=smooth[i]
 for(let i=0;i<smooth.length;i++){
   const cur=smooth[i],local=sum/(Math.min(flux.length,i+delta)-Math.max(0,i-delta))
   if(cur>Math.max(.0001,local*1.4,mean*.25)&&cur>(smooth[i-1]||0)&&cur>=(smooth[i+1]||0)){
     const strength=cur/Math.max(mean*.48,local)*Math.sqrt(cur/(mean*1.1+cur))
     const last=hits.at(-1),time=i/rate
     if(last&&time-last.time<.085){
       if(strength>last.strength)hits[hits.length-1]={time,strength}
     }else hits.push({time,strength})
   }
   if(i>=delta)sum-=smooth[i-delta]
   if(i+delta<flux.length)sum+=smooth[i+delta]
 }
 const list=hits.map(x=>x.strength).sort((a,b)=>a-b),ceiling=list[Math.floor(.92*list.length)]||1
 for(const h of hits)h.strength=Math.min(1,h.strength/ceiling)
 const votes=new Float64Array(111)
 // Evaluate periodicity around events over the full selection, not just its introduction.
 const stride=Math.max(1,Math.ceil(hits.length/24000))
 let weight=0
 for(let i=0;i<hits.length;i+=stride){
   const a=hits[i];weight+=a.strength
   for(let j=i+1;j<hits.length;j++){
     const b=hits[j],d=b.time-a.time
     if(d>1.12)break
     if(d<.25)continue
     const n=Math.round(d*rate)
     for(let k=Math.max(0,n-4);k<=Math.min(110,n+4);k++)votes[k]+=a.strength*b.strength*Math.exp(-.125*(k-n)**2)
   }
 }
 let best=0,score=0
 for(let k=30;k<=97;k++){
   const vote=(votes[k]+(votes[k*2]||0)*.35)*(.82+.18*Math.exp(-((k-53)**2)/500))
   if(vote>score){best=k;score=vote}
 }
 // Require recurring events across several cycles; isolated speech onsets have no reliable tempo.
 const confidence=hits.length>=8&&length>=5?clamp(score/Math.max(1,weight),0,1):0
 return {length,hits,bpm:best&&confidence>.61?Math.round(60*rate/best):0,confidence}
}
export function selectBeats(r:Rhythm,c:Clip,fps:number,opt:BeatSettings):Pulse[]{
 const result:Pulse[]=[],interval=Math.round(fps*opt.interval)
 for(const h of r.hits){
   if(h.strength*100<opt.gate)continue
   const frame=c.start+Math.round(h.time*fps/c.speed)
   if(frame>=end(c)||frame<c.start)continue
   const item={frame,strength:h.strength},last=result.at(-1)
   if(last&&item.frame-last.frame<Math.max(1,interval)){
     if(item.strength>last.strength)result[result.length-1]=item
   }else result.push(item)
 }
 return result
}
export function beatMarks(pulses:Pulse[],c:Clip,fps:number):Mark[]{
 return pulses.map(({frame,strength},i)=>({id:uid(),kind:'note',frame,text:'节奏点 '+(i+1)+' · '+Math.round(strength*100)+'%',source:{asset:c.asset!,t:frameAt(c,frame,fps)}}))
}
/** Roll adjacent cuts inside the original source handles. Ignore protected audio, title and grouped edits. */
export function beatPlan(p:Project,s:Sequence,pulses:Pulse[],opt:BeatSettings,guide:string,trackId?:string,protect=false){
 const t=trackId?s.tracks.find(t=>t.id===trackId):s.tracks.slice().reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.length)
 const changes:Op[]=[]
 let total=0,matched=0
 if(!t||t.type!=='video'||t.locked)return {total,matched,changes}
 const fps=s.fps,window=Math.round(opt.window*fps)
 const by=new Map(p.media.map(a=>[a.id,a]))
 const clips=t.clips
 let cursor=0,previous=-1
 for(let i=1;i<clips.length;i++){
   const l=clips[i-1],r=clips[i],cut=r.start
   if(end(l)!==cut||l.id===guide||r.id===guide)continue
   const a=by.get(l.asset!)!,b=by.get(r.asset!)!
   if(!a||!b||l.locked||r.locked||l.group||r.group||l.freeze||r.freeze||l.hidden||r.hidden||a.figure||b.figure)continue
   if(protect&&!t.muted&&(!l.muted&&a.audio||!r.muted&&b.audio))continue
   total++
   const head=b.kind==='image'?Infinity:Math.floor(r.offset*fps/r.speed+1e-6)
   const tail=a.kind==='image'?Infinity:Math.floor((a.duration-l.offset)*fps/l.speed+1e-6)-l.len
   const minL=Math.max(1,Math.min(Math.ceil(.15*fps),Math.floor(l.len*.6)),l.fadeIn+l.fadeOut)
   const minR=Math.max(1,Math.min(Math.ceil(.15*fps),Math.floor(r.len*.6)),r.fadeIn+r.fadeOut)
   const lo=Math.max(cut-window,cut-head,Math.max(previous,l.start)+minL)
   const hi=Math.min(cut+window,cut+Math.max(0,tail),end(r)-minR)
   let best=-1,score=-Infinity
   while(cursor<pulses.length&&pulses[cursor].frame<cut-window)cursor++
   for(let j=cursor;j<pulses.length&&pulses[j].frame<=hi;j++){
     const {frame,strength}=pulses[j]
     if(frame<lo)continue
     const z=strength*.34-Math.abs(frame-cut)/Math.max(1,window)
     if(z>score){score=z;best=frame}
   }
   if(best>=0){
     previous=best;matched++
     if(best!==cut)changes.push({op:'roll',id:l.id,right:r.id,frame:best})
   }
 }
 return {total,matched,changes}
}
