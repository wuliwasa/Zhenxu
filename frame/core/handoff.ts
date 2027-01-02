import {active,atKey,end,lengthOf,trueFPS,type Clip,type Project,type Sequence} from './model'
import {audible} from './sound'

export type HandoffOptions={target:'jianying'|'draft'|'ae';source:boolean}
export type HandoffCut={start:number;stop:number;name:string}
export function primaryCuts(s:Sequence):HandoffCut[]{
 const len=lengthOf(s)
 if(!len)return []
 const usable=(c:Clip)=>!c.hidden&&!c.adjustment&&!c.repair&&!!c.asset
 const row=s.tracks.slice().reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.some(usable))
 const clips=row?.clips.filter(usable).sort((a,b)=>a.start-b.start)||[]
 if(!clips.length)return [{start:0,stop:len,name:'合成画面'}]
 const marks=new Set([0,len])
 // Keep every frame of the flattened picture exactly once. In an overlap
 // put the editorial cut in the centre of the existing transition.
 for(const [i,c] of clips.entries()){
   const left=clips[i-1],right=clips[i+1]
   if(!left||end(left)<=c.start)marks.add(c.start)
   else marks.add(c.start+Math.floor((Math.min(end(c),end(left))-c.start)/2))
   if(!right||right.start>=end(c))marks.add(end(c))
 }
 const sorted=[...marks].sort((a,b)=>a-b)
 let cursor=0
 return sorted.slice(1).map((stop,i)=>{
    const start=sorted[i],mid=(start+stop-1)/2
    while(cursor+1<clips.length&&clips[cursor+1].start<=mid&&end(clips[cursor])<=mid)cursor++
    const a=clips[cursor],b=clips[cursor+1]
    const c=b&&b.start<=mid&&mid>=(b.start+end(a)-1)/2?b:a
    return {start,stop,name:c&&c.start<=mid&&end(c)>mid?c.name:'合成画面'}
 })
}
export const audioTracks=(p:Project)=>active(p).tracks.filter(t=>!t.muted&&t.db>-60&&audible(p,t)&&t.clips.some(c=>!c.muted&&!c.freeze&&p.media.some(a=>a.audio&&a.id===c.asset)))
export const visibleText=(s:Sequence)=>s.tracks.filter(t=>!t.hidden&&t.type==='text').flatMap(t=>t.clips.filter(c=>!c.hidden&&c.text?.trim()&&c.style))
export function exchangeData(p:Project,picture:string,stems:{name:string;file:string}[],source:boolean){
 const s=active(p),len=lengthOf(s),fps=trueFPS(s.fps)
 const pose=(c:Clip)=>{
    const points=new Set([0,...c.keys.map(k=>k.f)])
    if(c.fadeIn||c.fadeOut){points.add(c.fadeIn);points.add(c.len-c.fadeOut);points.add(c.len)}
    return [...points].filter(t=>t>=0&&t<=c.len).sort((a,b)=>a-b).map(t=>{
       const k=atKey(c,t)
       const weight=Math.min(1,c.fadeIn?t/c.fadeIn:1,c.fadeOut?(c.len-t)/c.fadeOut:1)
       return {at:c.start+t,x:s.w*k.x,y:s.h*k.y,turn:k.rotation,scale:100*k.scale,alpha:k.opacity*100*weight}
    })
 }
 const text=visibleText(s).filter(c=>c.caption||source).map(c=>{
    const st=c.style!,size=Math.min(s.w,s.h)*st.size
    return {start:c.start,stop:end(c),text:c.text!,caption:!!c.caption,font:st.font,bold:!!st.bold,size,align:st.align,fill:st.fill,outline:st.outline,stroke:st.stroke*size,pose:pose(c)}
 })
 const files=new Map(p.media.map(a=>[a.id,a]))
 const original=source?s.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(c=>!c.hidden&&!c.adjustment&&c.asset&&files.has(c.asset)).map(c=>{
    const a=files.get(c.asset!)!
    return {name:c.name,file:a.path,start:c.start,stop:end(c),offset:c.offset,speed:c.speed,freeze:!!c.freeze,still:a.kind==='image',fit:c.fit,flipX:c.flipX,flipY:c.flipY,pose:pose(c)}
 })):[]
 return {name:s.name,w:s.w,h:s.h,fps,len,picture,stems,cuts:primaryCuts(s),text,original,markers:s.marks.filter(m=>m.frame>=0&&m.frame<len).map(m=>({frame:m.frame,text:m.text}))}
}
export type HandoffData=ReturnType<typeof exchangeData>
