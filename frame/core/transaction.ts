import {type Clip,type Project,type Sequence,type Snapshot,type Track,active} from './model'
import type {Op} from './edit'
// Fast path for changes with an explicit write set. Everything outside this list is isolated by a deep copy.
const explicit=new Set(['captionStyle','set','key','slip','trim','move','lock','group','delete','split','sceneCuts','copy','replace','extract','audioCut','speed'])
const metadata=new Set(['card','project','marker','mark','unmark','track','trackMatte','moveTrack','newTrack','dropTrack','adjustment','cueSheet','text','add'])
export function copyForEdit(old:Project,ops:Op[]):Project{
 const touched=new Set<string>()
 for(const cmd of ops){
   if(explicit.has(cmd.op)){
     if(cmd.ripple||cmd.ids&&!Array.isArray(cmd.ids))return structuredClone(old)
     for(const id of cmd.ids||[cmd.id])touched.add(id)
     if(cmd.id)touched.add(cmd.id)
   }else if(!metadata.has(cmd.op)||(cmd.op==='text'||cmd.op==='add')&&cmd.mode&&cmd.mode!=='overlay')return structuredClone(old)
 }
 const s=active(old)
 const seq={...s,marks:structuredClone(s.marks),tracks:s.tracks.map(t=>({...t,clips:t.clips.map(c=>touched.has(c.id)?structuredClone(c):c)}))}
 const media=old.media.some(x=>x.compound)?old.media.map(a=>a.compound?structuredClone(a):a):old.media
 return {...old,sequences:old.sequences.map(x=>x===s?seq:x),media}
}
type Reference={at:number;length:number}
type Piece=Clip|Reference
type TrackChange=Omit<Track,'clips'>&{parts:Piece[]}
type WireSequence=Omit<Sequence,'tracks'>&{tracks:TrackChange[]}
export type Delta={prior:number;snapshot:Omit<Snapshot,'project'>;project:Omit<Project,'media'|'sequences'|'luts'|'board'|'brief'>;sequence:WireSequence;media?:Project['media'];brief?:string;board?:Project['board'];replaceBrief:boolean}
export function diffSnapshot(prev:Project,snap:Snapshot):Delta|undefined{
 const {project:p,...snapshot}=snap
 const s=active(p)
 if(p.id!==prev.id||prev.active!==p.active||prev.revision+1!==p.revision||p.luts!==prev.luts||p.sequences.length!==prev.sequences.length||p.sequences.some((x,i)=>x!==s&&x!==prev.sequences[i]))return
 const previous=new Map(active(prev).tracks.map(t=>[t.id,t]))
 const tracks=s.tracks.map(t=>{
   const {clips,...rest}=t,old=previous.get(t.id)?.clips||[]
   let map:Map<Clip,number>|undefined
   const parts:Piece[]=[]
   let tail:Reference|undefined
   let next=0
   for(const c of clips){
     if(old[next]!==c){map??=new Map(old.map((v,i)=>[v,i]));next=map.get(c)??-1}
     if(next<0){tail=undefined;parts.push(c);continue}
     if(tail&&tail.at+tail.length===next)tail.length++
     else {tail={at:next,length:1};parts.push(tail)}
     next++
   }
   return {...rest,parts}
 })
 const {sequences,media,luts,brief,board,...project}=p
 const replaceBrief=brief!==prev.brief||board!==prev.board
 return {prior:prev.revision,snapshot,project,sequence:{...s,tracks},media:media===prev.media?undefined:media,replaceBrief,...(replaceBrief?{...(Object.hasOwn(p,'brief')?{brief}:{}),...(Object.hasOwn(p,'board')?{board}:{})}:{})}
}
export function joinSnapshot(prev:Project|undefined,d:Delta):Snapshot|undefined{
 if(!prev||prev.id!==d.project.id||prev.revision!==d.prior||prev.active!==d.sequence.id)return
 const s=active(prev),oldTracks=new Map(s.tracks.map(t=>[t.id,t]))
 const tracks:Track[]=d.sequence.tracks.map(({parts,...t})=>{
   const prior=oldTracks.get(t.id)?.clips||[],clips:Clip[]=[]
   for(const part of parts){
     if('id' in part)clips.push(part)
     else for(let i=0;i<part.length;i++)clips.push(prior[part.at+i])
   }
   return {...t,clips}
 })
 const seq:Sequence={...d.sequence,tracks}
 const project:Project={...prev,...d.project,media:d.media||prev.media,sequences:prev.sequences.map(x=>x===s?seq:x),...(d.replaceBrief?{brief:d.brief,board:d.board}:{})}
 if(d.replaceBrief){if(!Object.hasOwn(d,'brief'))delete project.brief;if(!Object.hasOwn(d,'board'))delete project.board}
 return {...d.snapshot,project}
}
