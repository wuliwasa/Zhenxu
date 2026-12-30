import {atKey,end,frameAt,type Clip,type Project,type Sequence,type Track,type Word} from './model'
import {offsetAt} from './automation'
import {audioFade,mixOf,speaking,type Mixer} from './sound'
import {continuation} from './reading'

export type VoiceFlag={code:string;frame:number;stop:number;message:string;blocking:boolean}
type Lane={t:Track;c:Clip;mix:Mixer}
const fixed=({c,t}:Lane)=>!!(c.locked||t.locked)
const clean=(text:string)=>text.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
const byStart=(a:Lane,b:Lane)=>a.c.start-b.c.start
// Approximate automation and fades, not the recorded signal or loudness of the mix.
function level({c,t}:Lane,f:number){
 const db=atKey(c,f-c.start).db,auto=offsetAt(t.automation,'db',f)
 return db<=-60||auto<=-60?-Infinity:t.db+auto+db+20*Math.log10(audioFade(c,f-c.start))
}

// Return the only overlapping source, not necessarily the clip visible in the picture.
// A second speaker or crossfade makes a transcript comparison ambiguous.
function singleSource(rows:Lane[]){
 let last=0
 const stops=rows.map(({c})=>last=Math.max(last,end(c)))
 return (start:number,stop:number)=>{
   let lo=0,hi=stops.length
   while(lo<hi){const mid=(lo+hi)>>>1;if(stops[mid]<=start)lo=mid+1;else hi=mid}
   if(rows[lo]?.c.start<stop&&!(rows[lo+1]?.c.start<stop))return rows[lo]
 }
}

function mismatch(c:Clip,source:Lane,words:readonly Word[],fps:number){
 const voice=source.c,line=clean(c.text!)
 if(line.length<5||line.length>80||c.len<fps*.65||voice.start>c.start||end(voice)<end(c))return false
 const from=frameAt(voice,c.start,fps),to=frameAt(voice,end(c),fps)
 const pad=.22*voice.speed
 // Transcript timestamps are on the original media clock. Restrict the search even
 // when thousands of captions refer to the same multi-hour recording.
 let lo=0,hi=words.length
 while(lo<hi){const mid=(lo+hi)>>>1;if(words[mid].e<=from-pad)lo=mid+1;else hi=mid}
 let text='',confident=0,coverage=0
 for(let i=lo;i<words.length&&words[i].s<to+pad;i++){
   if(i-lo>=100)return false
   const w=words[i]
   if(typeof w.t!=='string'||w.t.length>160||w.e<=w.s)return false
   text+=clean(w.t)
   const overlap=Math.min(to,w.e)-Math.max(from,w.s)
   if(overlap>0){
     if(!((w.confidence??0)>=.86))return false
     confident++;coverage+=overlap
   }
 }
 if(confident<3||coverage<(to-from)*.55||text.length<5)return false
 // Do not treat captions translated into a different language as dialogue errors.
 if(!/^\p{Script=Han}+$/u.test(line)||!/^\p{Script=Han}+$/u.test(text))return false
 const chars=new Set(text)
 return [...line].filter(x=>chars.has(x)).length<line.length*.2
}

export function voiceReview(p:Project,s:Sequence,words?:ReadonlyMap<string,readonly Word[]>){
 const {fps}=s,media=new Map(p.media.map(a=>[a.id,a]))
 const captions:Lane[]=[],voices:Lane[]=[],beds:Lane[]=[],flags:VoiceFlag[]=[]
 const stencils=new Set(s.tracks.map(t=>t.matte?.source))
 const counts=new Map<string,number>()
 const add=(code:string,frame:number,stop:number,message:string,blocking=false)=>{
   const count=counts.get(code)||0
   if(count>=10||stop<=frame)return
   counts.set(code,count+1)
   flags.push({code,frame,stop,message,blocking})
 }
 let picture=0
 for(const t of s.tracks){
   const mix=mixOf(t)
   if(t.type==='text'){
     if(t.hidden||t.matte||stencils.has(t.id))continue
     const lines=t.clips.filter(c=>c.caption&&!c.hidden&&c.opacity>0&&!!c.text?.trim()&&!c.kinetic&&!c.reveal).sort((a,b)=>a.start-b.start)
     for(const [i,c] of lines.entries()){
       const b=lines[i+1]
       captions.push({t,c,mix})
       if(!b||t.locked||c.locked||b.locked||b.start<end(c)||b.start-end(c)>fps*.09)continue
       if(Math.max(c.len,b.len)<fps*.48)
         add('captionBurst',c.start,end(b),'连续两条字幕都不到半秒。按原声气口重排，避免一闪而过。')
       else if(Math.min(c.len,b.len)<fps*1.1&&continuation(c.text!.trim(),b.text!.trim()))
         add('captionBreak',c.start,end(b),'字幕可能拆开了半句话。核对说话人和原声，保留完整词组与数字单位。')
     }
     continue
   }
   for(const c of t.clips){
     if(t.type==='video'&&!t.hidden&&!c.hidden&&c.asset&&!c.adjustment&&!c.repair&&c.opacity>0)picture=Math.max(picture,end(c))
     const a=media.get(c.asset!)
     // Visibility controls picture only. A hidden video with its sound left on is still mixed.
     if(!a?.audio||a.offline||a.changed||t.muted||t.db<=-60||!speaking(c)||s.masterDb<=-60||mix.role==='foley')continue
     if(mix.role==='music')beds.push({c,t,mix})
     else voices.push({c,t,mix})
   }
 }
 voices.sort(byStart);beds.sort(byStart);captions.sort(byStart)
 const audio=singleSource(voices),music=singleSource(beds),originals=new Map<string,Lane>()
 const checkBed=(v:Lane,start:number,stop:number)=>{
   const bed=music(start,stop)
   if(!bed||fixed(bed)&&fixed(v))return
   // The mixer's automatic duck responds only to a voice bus. Embedded dialogue on
   // a plain source track does not trigger it, even when the knob is turned up.
   const reduction=v.mix.role==='voice'?bed.mix.duck:0
   const l=Math.max(start,bed.c.start),r=Math.min(stop,end(bed.c))
   if(r-l<fps*.5)return
   // Compare the same instants. A ducked or quiet passage should not be scored by a loud intro.
   if([.25,.5,.75].every(part=>{
     const f=l+(r-l)*part,a=level(bed,f)-reduction,b=level(v,f)
     return b> -35&&a> -14&&a>b-6
   }))add('musicMasking',l,r,'对白时配乐增益接近或高于原声。请回听并压低配乐，核对句尾。')
 }
 for(const v of voices){
   const {c,t,mix}=v
   if(!captions.length&&mix.role==='voice')checkBed(v,c.start,end(c))
   if(t.rack||t.spatial||mix.pan||mix.duck||mix.compression||mix.highpass||mix.lows||mix.mids||mix.highs||
      c.voice||c.denoise||t.automation?.pan?.length)continue
   const key=c.asset+'|'+c.speed+'|'+Math.round((c.offset-c.start*c.speed/fps)*1000)
   const earlier=originals.get(key)
   if(!earlier||end(earlier.c)<end(c))originals.set(key,v)
   if(!earlier||fixed(v)&&fixed(earlier))continue
   const stop=Math.min(end(c),end(earlier.c))
   if(stop-c.start<fps*.4)continue
   if([.25,.5,.75].every(part=>{
     const f=c.start+(stop-c.start)*part,a=level(v,f),b=level(earlier,f)
     return Math.min(a,b)> -24&&Math.abs(a-b)<6
   }))add('voiceDuplicate',c.start,stop,'同一段原声在相同时间重复播放。核对视频内嵌原声和独立声音轨，只静音多余的未锁定副本。',true)
 }
 const slots=new Map<string,Lane&{normalized:string}>()
 for(const row of captions){
   const {c}=row,src=audio(c.start,end(c))
   if(src){
     checkBed(src,c.start,end(c))
     const transcript=words?.get(src.c.asset!)
     if(transcript?.length&&!fixed(row)&&level(src,c.start+c.len/2)>-40&&mismatch(c,src,transcript,fps))
       add('captionMismatch',c.start,end(c),'同秒原声的高置信转写与字幕差异很大。核对原声时间、说话人和文字，勿直接照抄转写。')
   }
   if(c.keys.length||c.rotation||c.bindings?.length||c.rig||c.pins?.length||c.mask.shape!=='none'||c.fadeIn||c.fadeOut||c.opacity<.7)continue
   const slot=[Math.round(c.x*20),Math.round(c.y*40),c.style?.align||'center'].join('|'),normalized=clean(c.text!)
   const prev=slots.get(slot)
   if(!prev||end(prev.c)<end(c))slots.set(slot,{...row,normalized})
   if(!prev||fixed(prev)&&fixed(row))continue
   const stop=Math.min(end(prev.c),end(c))
   if(stop-c.start<fps*.16)continue
   if(normalized&&normalized===prev.normalized&&stop-c.start>=fps*.25)
      add('captionDuplicate',c.start,stop,'同一位置重复叠印了相同对白。保留一层，删去未锁定的重复字幕。',true)
   else add('captionOverlap',c.start,stop,'两条字幕同时占据同一位置。核对发言先后和双语排版，错开时间或位置。')
 }
 let covered=0,cursor=0,example:Clip|undefined,peak=-Infinity
 for(const {c,t} of beds){
   if(c.start>=picture)break
   const stop=Math.min(picture,end(c))
   covered+=Math.max(0,stop-Math.max(c.start,cursor));cursor=Math.max(cursor,stop)
   if(!t.locked&&!c.locked)example??=c
   const max=c.keys.length?c.keys.reduce((v,k)=>Math.max(v,k.db),-Infinity):c.db
   if(!t.automation?.db?.length||t.automation.off)peak=Math.max(peak,max+t.db+s.masterDb)
   else peak=Infinity
 }
 if(example){
   const stop=Math.min(picture,end(example))
   if(peak<=-48)add('musicMuted',example.start,stop,'配乐总增益极低，可能听不见。核对轨道和片段音量，回听成片。')
   else if(picture>=fps*10&&covered<Math.min(picture*.06,fps*2))
     add('musicTrace',example.start,stop,'配乐仅覆盖极短片段。若并非有意的点缀，请按情绪段补齐并避让对白。')
 }
 return {flags:flags.sort((a,b)=>Number(b.blocking)-Number(a.blocking)||a.frame-b.frame).slice(0,36)}
}
