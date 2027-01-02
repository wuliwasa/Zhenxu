import {active,atKey,end,lengthOf,trueFPS,type Asset,type Clip,type Project,type Sequence,type Track} from './model'
import {audible} from './sound'

export type HandoffOptions={target:'jianying'|'draft'|'ae';source:boolean;nativeEffects?:boolean}
export type HandoffCut={start:number;stop:number;name:string}
export type LinkedClip={track:Track;clip:Clip;asset:Asset}

// A Jianying scene effect covers the full frame. Only approximate known
// full-frame adjustment stacks, never infer an effect from a clip's name.
const nativeStacks=new Map<string,NativeCue['name']>([
 ['shockwave','冲击波'],['dive+handheld+chroma','震动'],
 ['speedlines','冲刺'],['glints+haze','雪花']
])
export type NativeCue={start:number;stop:number;name:'冲击波'|'震动'|'冲刺'|'雪花';track:string}
function nativeCue(track:Track,c:Clip):NativeCue|undefined{
 const stack=c.optics
 if(track.type!=='video'||track.matte||!stack?.length||c.mask.shape!=='none'||c.roto?.length||
    c.pins?.length||c.bindings?.length||c.rig||Object.values(c.crop).some(v=>v!==0)||
    c.effects?.length||stack.some(x=>x.local||x.off||!(x.keys?.[0]?.length?x.keys[0].some(k=>k.v>0):x.v[0]>0)))return
 const transformed=(v:Pick<Clip,'x'|'y'|'rotation'|'scale'>)=>v.x!==.5||v.y!==.5||v.rotation!==0||v.scale!==1
 if(c.keys.length?c.keys.some(transformed)||!c.keys.some(k=>k.opacity>0):transformed(c)||c.opacity<=0)return
 const name=nativeStacks.get(stack.map(x=>x.kind).join('+'))
 if(name)return {start:c.start,stop:end(c),name,track:track.id}
}

// The dialog and writer use the same selection. Never link unused media, a
// preview proxy, or an invisible adjustment layer as if it were an original.
export function linkedClips(p:Project){
 const s=active(p),assets=new Map(p.media.map(a=>[a.id,a])),items:LinkedClip[]=[]
 const effects:NativeCue[]=[]
 const info={videos:0,images:0,audios:0,texts:0,blocked:'',approximate:false,effectNames:[] as string[],adjustments:0}
 for(const track of s.tracks){
   if(track.hidden)continue
   for(const clip of track.clips){
     if(clip.hidden)continue
     if(clip.adjustment){
       info.approximate=true
       info.adjustments++
       const cue=nativeCue(track,clip)
       // The target would also affect any overlapping picture above this layer.
       if(cue&&!items.some(v=>v.track.type==='video'&&v.clip.start<cue.stop&&end(v.clip)>cue.start)){
         effects.push(cue);info.effectNames.push(cue.name)
       }
       continue
     }
     if(clip.type==='text'){
       if(clip.text?.trim())info.texts++
       if(clip.keys.length||clip.kinetic||clip.reveal||clip.style?.box)info.approximate=true
       continue
     }
     const a=assets.get(clip.asset||'')
     if(!a||a.offline||a.changed){info.blocked||='原片离线或已变动，请先重新连接「'+clip.name+'」。';continue}
     if(clip.freeze||clip.repair||a.sequenceInfo||a.layer||a.compound||a.art||a.world||a.deform||a.warp){
       info.blocked||='「'+clip.name+'」包含定格、合成或生成素材，请使用「保留成片效果」。'
       continue
     }
     if(track.type==='audio')info.audios++
     else if(a.kind==='image')info.images++
     else info.videos++
     items.push({track,clip,asset:a})
     if(clip.keys.length||clip.optics?.length||clip.effects?.length||clip.grade||clip.keyer||clip.mask.shape!=='none'||
        clip.roto?.length||clip.fadeIn||clip.fadeOut||clip.audioIn||clip.audioOut||clip.seam||clip.joinTo||clip.blur||
        clip.brightness!==1||clip.contrast!==1||clip.saturation!==1||clip.hue||clip.voice||clip.denoise||
        clip.pins?.length||clip.rig||clip.steady||clip.bindings?.length||track.matte||track.automation||track.mix||track.spatial||track.rack)
       info.approximate=true
   }
 }
 if(!info.images&&!info.videos)info.blocked||='请先添加可见的视频或图片。'
 return {info,items,effects}
}
export const linkedInfo=(p:Project)=>linkedClips(p).info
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
