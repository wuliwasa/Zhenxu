import {type Asset,type Clip,type Sequence,clamp,makeClip,track,tc,sorted} from '../core/model'
import type {SceneIndex} from '../core/scenes'
import type {Job} from '../desktop/jobs'
import {detectScenes} from '../desktop/scenes'
import type {Beat,LayerOptions} from './layer-plan'

// Only use deliberately labelled supplementary footage. A random unused shot
// is not evidence for a reaction or an insert.
const flag=/(?:反应镜头|反打镜头|插入镜头|插镜|补镜|空镜|反应特写|反应画面|B[ _-]?roll|cutaway|reaction)/i
const label=(a:Asset)=>[a.tag,a.name.replace(/\.[a-z0-9]+$/i,'')].filter(Boolean).join(' ')
export const cutaway=(a:Asset)=>a.kind!=='audio'&&!a.reference&&!a.offline&&!a.changed&&flag.test(label(a))
const terms=(v:string)=>v.toLowerCase().replace(new RegExp(flag.source,'gi'),' ').replace(/(?:[0-9]+|镜头|对白|素材|画面|场景|人物|样例|部分|工程标记|shot|video|frame)/gi,' ').match(/[a-z]{3,}|[\u3400-\u9fff]{2,}/g)||[]
export function relevance(a:Asset,b:Beat){
 if(!cutaway(a)||a.id===b.a.id||a.hash===b.a.hash||b.vote==='pass')return 0
 const names=terms(label(a)),context=[b.kind==='mark'?b.why:'',b.line,b.clip.name,b.a.tag,b.a.name].filter(Boolean).join(' ').toLowerCase()
 const exact=names.some(k=>context.includes(k))
 const anchored=b.kind==='mark'&&flag.test(b.why)
 if(anchored&&(exact||!names.length))return 12
 if(exact&&(b.kind==='mark'||b.line||b.vote==='reaction'))return 8
 if(exact&&b.kind!=='attack')return 5
 return 0
}
export function clearWindow(scan:SceneIndex,lo:number,hi:number,seconds:number){
 let best=-Infinity,start:number|undefined
 const cuts=[lo,...scan.rows.filter(r=>r.sec>lo&&r.sec<hi&&r.kind!=='manual').map(r=>r.sec).sort((a,b)=>a-b),hi]
 const profile=scan.profile||[]
 let i=0
 for(let k=1;k<cuts.length;k++){
   const l=cuts[k-1],r=cuts[k]
   if(r-l<seconds-1e-6)continue
   while(i<profile.length&&profile[i][0]<l)i++
   const begin=i
   while(i<profile.length&&profile[i][0]<r)i++
   if(i===begin){
     if(!profile.length&&best<0){start=l+(r-l-seconds)/2;best=0}
     continue
   }
   let first=begin,last=begin,dark=0
   for(let j=begin;j<i;j++){
     const [at,detail,,,dim]=profile[j]
     if(dim)continue
     const x=clamp(at-seconds*.45,l,Math.max(l,r-seconds))
     while(last<i&&profile[last][0]<x+seconds){if(profile[last][4])dark++;last++}
     while(first<last&&profile[first][0]<x){if(profile[first][4])dark--;first++}
     if(dark)continue
     const score=detail+Math.min(.3,x-l,r-x-seconds)
     if(score>best){best=score;start=x}
   }
 }
 return start
}
export async function insertsFor(s:Sequence,picks:Beat[],allowed:Asset[],opt:LayerOptions,job:Job,notes:string[],dependencies:Set<string>){
 const result=new Map<Beat,Clip>()
 if(!opt.insert)return result
 const occupied=new Set(s.tracks.flatMap(t=>t.clips.flatMap(c=>c.asset?[c.asset]:[])))
 const shelf=allowed.filter(a=>cutaway(a)&&!occupied.has(a.id))
 if(!shelf.length)return result
 const scores=picks.flatMap(b=>shelf.map(a=>({a,b,score:relevance(a,b)})).filter(v=>v.score>0))
 scores.sort((u,v)=>v.score-u.score||v.b.weight-u.b.weight)
 const used=new Set<string>(),reports=new Map<string,SceneIndex>(),lane=track('video','反应与插镜')
 for(const {a,b,score} of scores){
   if(used.has(a.hash)||result.has(b)||result.size>=Math.max(1,Math.ceil(picks.length/3))&&score<12)continue
   const index=picks.indexOf(b),left=picks[index-1],right=picks[index+1]
   const lo=Math.max(b.lo,left?Math.ceil((left.at+b.at)/2):0),hi=Math.min(b.hi,right?Math.floor((right.at+b.at)/2):b.hi)
   const take=a.selects?.[0],from=take?.start??0,to=take?.end??(a.kind==='image'?4:a.duration)
   const len=Math.min(hi-lo,Math.floor((to-from)*s.fps),Math.round(s.fps*(opt.calm?1.22:opt.comic?.67:.88)))
   if(len<s.fps*.39)continue
   const start=clamp(b.at-Math.floor(len*(b.kind==='mark'?0:.12)),lo,hi-len)
   let offset=0
   await job.checkpoint()
   if(a.kind==='video'){
     const span=makeClip(a,0,s.fps,{len:Math.min(Math.floor((to-from)*s.fps),Math.round(20*s.fps)),offset:from})
     try{
       if(!reports.has(a.id))reports.set(a.id,await detectScenes(a,{signal:job.signal,check:()=>job.check(),update:()=>{}},span,s.fps))
       const safe=clearWindow(reports.get(a.id)!,from,from+span.len/s.fps,len/s.fps)
       if(safe==null)continue
       offset=safe
     }catch{job.check();notes.push('插镜未能复核，已略过 · '+a.name);continue}
   }
   const c=makeClip(a,start,s.fps,{offset,len,muted:true,fit:'cover',color:'#247e86',name:('插镜 · '+a.name).slice(0,110),
      note:'分层精剪 · 以标记、对白或镜头名匹配 · '+b.clip.name.slice(0,55)+' · 原声连续'})
   result.set(b,c);used.add(a.hash);dependencies.add(a.id);lane.clips.push(c)
   notes.push(tc(start,s.fps)+' · 插镜 '+a.name+'，保留主画面原声。')
 }
 if(lane.clips.length){sorted(lane.clips);s.tracks.splice(s.tracks.findIndex(t=>t.type==='video'),0,lane)}
 else notes.push('没有与标记、对白或镜头名匹配的可用插镜，保留原片。')
 return result
}
