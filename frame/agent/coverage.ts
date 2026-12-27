
import {type Asset,type Clip,type Transcript,type Project,type Mark,type Word,type Sequence,assert,clamp,makeClip,end,mainTrack,uid,stepSec,tc} from '../core/model'
import {mapWords} from '../core/paper'
import type {Goal} from './intents'
import {instructions} from './intents'
import type {Shot} from './analyze'
import {talkPlan} from './selection'
import type {Client} from './brain'
import type {Job} from '../desktop/jobs'
import {readJson} from '../desktop/system'
import {mediaFile} from '../desktop/media'

export type CutWindow={start:number;len:number;line:string}
export type Row={shot:Shot;clip:Clip;line:string}
export type Coverage={rows:Row[];audio:Clip[];marks:Mark[]}
export type Relevance={boosts:Map<Shot,number>;required:Set<Shot>}
export type CuePlan={windows:CutWindow[];audio:Clip[];length:number}
export const keepVoice=(text:string)=>/完整(?:保留|使用)?(?:全部)?(?:旁白|录音|配音|音频|解说)|(?:旁白|录音|配音|音频|解说).{0,4}(?:完整|不删|不剪|不动|原样|一字不)|一字不(?:落|删|漏)|不(?:要)?(?:删|剪).{0,3}(?:旁白|配音|录音|解说)/.test(text)
export const cueRequest=(text:string)=>/按(?:照)?(?:每句|句子|台词|旁白|解说|配音|文案).{0,8}(?:选镜|配画|配图|匹配|铺画|选画)|旁白|声音配|配音|录音|解说/.test(instructions(text))
export const visualOrder=(goal:Goal)=>/素材顺序|按顺序|原顺序|原始顺序|按时间|依次拼接|顺序拼接|按编号|按文件名/.test(instructions(goal.prompt))
export function cueWindows(words:Word[],fps:number,count:number,limit:number,pace=3.4){
 if(count<1)return []
 const n=Math.max(1,Math.min(Math.round(count/fps/pace),limit,3600))
 const span=count/n
 const points=[0]
 // Snap cuts to real pauses, punctuation and word boundaries. No independently rounded durations.
 let cursor=0
 for(let i=1;i<n;i++){
    const target=span*i,lo=Math.max(points.at(-1)!+1,target-span*.4),hi=Math.min(count-1,target+span*.4)
    while(cursor<words.length&&words[cursor].s*fps<lo)cursor++
    let best=Number.NEGATIVE_INFINITY,at=Math.round(target)
    for(let j=cursor;j<words.length&&words[j].s*fps<=hi;j++){
      const w=words[j],prev=words[j-1]
      const gap=Math.max(0,w.s-(prev?.e||0)),f=Math.round((w.s-Math.min(.14,gap/2))*fps)
      if(f<lo||f>hi)continue
      const ending=/[。?!！？.…][”’"]?\s*$/.test(prev?.t||'')?1:/[,，、:：;；]\s*$/.test(prev?.t||'')?.65:0
      const merit=ending+Math.min(.8,gap*2.4)-Math.abs(f-target)/span*2.15
      if(merit>best){at=f;best=merit}
    }
    if(at>points.at(-1)!&&at<count)points.push(at)
 }
 points.push(count)
 let k=0
 return points.slice(0,-1).map((start,i)=>{
    let line=''
    while(k<words.length&&(words[k].s+words[k].e)*.5*fps<points[i+1]){if(line.length<300)line+=words[k].t;k++}
    return {start,len:points[i+1]-start,line:line.trim()}
 })
}
export function voiceWords(audio:Clip[],tr:Map<string,Transcript>,fps:number){
 return audio.flatMap(c=>mapWords(c,tr.get(c.asset!)?.words||[],fps)).sort((a,b)=>a.s-b.s)
}
export async function voicePlan(voices:Asset[],tr:Map<string,Transcript>,fps:number,goal:Goal,limit:number,client:Client|undefined,job:Job,notes:string[]):Promise<CuePlan>{
 const source=new Map(voices.map(a=>[a.id,a]))
 const total=voices.reduce((n,a)=>n+a.duration,0)
 const cut=goal.target&&total>goal.target+.1
 const trim=!keepVoice(goal.prompt)&&!goal.protect&&(cut||/(?:精剪|压缩|去掉|删除|去|剪掉|缩短).{0,4}(?:空白|停顿|重复|口误|解说|旁白)/.test(instructions(goal.prompt)))
 const parts=trim&&voices.every(a=>tr.get(a.id)?.words.length)?await talkPlan(voices,tr,goal,client,job,notes):voices.map(x=>({a:x.id,start:0,end:x.duration}))
 let stop=0
 const audio=parts.map(x=>{
    const a=source.get(x.a)!,len=Math.max(1,Math.round((x.end-x.start)*fps))
    const c=makeClip(a,stop,fps,{len,offset:x.start});stop+=len
    if(trim&&len>3)c.audioIn=c.audioOut=1
    return c
 })
 const want=Math.max(stop,Math.round(goal.target*fps))
 if(cut&&stop-goal.target*fps>1)notes.push('旁白保留到 '+stepSec(stop/fps)+' 秒，超过目标时长。可取消完整保留或调整目标时长。')
 if(want-stop>fps*.4)notes.push('旁白在 '+stepSec(stop/fps)+' 秒结束，后续 '+stepSec((want-stop)/fps)+' 秒保留画面。')
 const words=voiceWords(audio,tr,fps)
 const pace=/快切|快节奏|紧凑/.test(goal.prompt)?2:/慢节奏|舒缓|长镜头/.test(goal.prompt)?5.5:3.4
 const windows=cueWindows(words,fps,want,limit,pace)
 notes.push('旁白独立成轨 · '+audio.length+' 段，'+stepSec(stop/fps)+' 秒。'+(words.length?'根据 '+words.length+' 个词和停顿划分 '+windows.length+' 段配画区间。':'没有可用字词时间码，按时长安排画面。'))
 return {windows,audio,length:want}
}

export function terms(raw:string){
 const set=new Set<string>()
 for(const s of raw.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]{2,}/gu)||[]){
    if(/^[\p{Script=Han}]/u.test(s)){
      if(s.length===1)set.add(s)
      for(let j=1;j<s.length&&j<420;j++)set.add(s.slice(j-1,j+1))
    }else if(!/^(?:and|that|the|for|our|with|this|you|your|they|then|are|its|was|not|mp4|mov|jpg|png|mkv)$/.test(s))set.add(s)
 }
 return set
}
export const shared=(a:Set<string>,b:Set<string>)=>{let n=0;for(const k of a)if(b.has(k))n++;return n}
export async function clipTags(pool:Shot[],assets:Asset[]){
 const keys=new Set(pool.map(x=>x.a))
 const items=assets.filter(a=>keys.has(a.id))
 const index=new Map<string,Record<string,string>>()
 for(let i=0;i<items.length;i+=12){
  await Promise.all(items.slice(i,i+12).map(async a=>index.set(a.id,await readJson(mediaFile(a,'tags'),{}))))
 }
 const info=new Map(items.map(a=>[a.id,[a.name.replace(/\.[a-z0-9]+$/i,''),a.tag,a.notes?.slice(0,240)].filter(Boolean).join(' ')]))
 return new Map(pool.map(x=>[x,terms([info.get(x.a),index.get(x.a)?.[String(x.start)],x.line].join(' '))]))
}
export function capacity(x:Shot,a:Asset,fps:number){
 return a.kind==='image'?Infinity:Math.max(0,Math.round((Math.min(x.end,a.duration)-x.start)*fps))
}
export function placed(x:Shot,a:Asset,start:number,len:number,fps:number,line:string,muted:boolean):Row{
 const offset=a.kind==='image'?0:clamp(x.point-len/fps*.5,x.start,Math.max(x.start,Math.min(a.duration,x.end)-len/fps))
 const clip=makeClip(a,start,fps,{len,offset,muted,note:line?'对应原话 · '+line.slice(0,270):x.line?.slice(0,220)||undefined})
 return {shot:x,clip,line}
}
// Rank only viable footage. Future word matches are reserved for later phrases when possible.
export function pairCues(plan:CuePlan,pool:Shot[],list:Asset[],ranked:Shot[],ctx:Relevance,tags:Map<Shot,Set<string>>,goal:Goal,fps:number,notes:string[],overlay=false):Coverage{
 const rows:Row[]=[],marks:Mark[]=[],windows=plan.windows
 const assets=new Map(list.map(a=>[a.id,a])),priority=new Map(ranked.map((x,i)=>[x,1/(1+i*.28)]))
 const order=visualOrder(goal)
 const mute=overlay||!goal.protect&&!/保留原声|保留现场声/.test(instructions(goal.prompt))
 const lookup=new Map<string,Shot[]>(),buckets=new Map<Shot,number>()
 let remaining=0,stills=0
 for(const x of pool){
   const n=capacity(x,assets.get(x.a)!,fps)
   if(n<1)continue
   if(!isFinite(n))stills++;else remaining+=n
   buckets.set(x,n)
   for(const token of tags.get(x)||[]){
     if(!lookup.has(token))lookup.set(token,[])
     const bucket=lookup.get(token)!
     if(bucket.length<140)bucket.push(x)
   }
 }
 const cueWords=windows.map(w=>terms(w.line)),future=new Map<string,number>()
 for(const [i,set] of cueWords.entries())for(const k of set)future.set(k,i)
 const baseline=(x:Shot)=>(priority.get(x)||0)*.72+x.score+Math.min(1,(ctx.boosts.get(x)||0)*.36)+Math.min(.22,x.motion)
 const ordered=order?[...buckets.keys()]:[...buckets.keys()].sort((a,b)=>baseline(b)-baseline(a))
 const must=new Set([...ctx.required].filter(x=>buckets.has(x)))
 let next=0,placedByText=0
 const sigs=new Set<string>()
 let f=0
 for(let i=0;i<windows.length&&buckets.size;i++){
    const w=windows[i],keys=cueWords[i]
    if(overlay)f=w.start
    const finish=w.start+w.len
    while(f<finish&&buckets.size){
      while(next<ordered.length&&!buckets.has(ordered[next]))next++
      const options=new Set<Shot>()
      if(order)options.add(ordered[next])
      else{
         for(let j=next;j<ordered.length&&options.size<60;j++)if(buckets.has(ordered[j]))options.add(ordered[j])
         for(const key of keys)for(const x of lookup.get(key)||[])if(buckets.has(x))options.add(x)
         for(const x of must)options.add(x)
      }
      const last=rows.at(-1)?.shot
      let best=-Infinity,pick:Shot|undefined,match=0
      for(const x of options){
         const n=buckets.get(x)!,words=tags.get(x)||new Set<string>(),common=shared(keys,words)
         let later=0
         if(common===0)for(const token of words)if((future.get(token)??0)>i)later++
         const repeat=sigs.has(x.sig)?(last?.sig===x.sig?2.6:1.6):last?.a===x.a?.33:0
         const required=must.has(x)?(must.size>=windows.length-i?40:2):0
         const score=baseline(x)+Math.min(6,common*2.1)-Math.min(1.4,later*.82)+required-repeat+(n>=finish-f?.4:-.3)-(n<fps*.4?1:0)
         if(score>best){best=score;pick=x;match=common}
      }
      if(!pick)break
      const n=buckets.get(pick)!,a=assets.get(pick.a)!
      must.delete(pick);buckets.delete(pick);sigs.add(pick.sig)
      if(n===Infinity)stills--;else remaining-=n
      let length=Math.min(n,finish-f)
      if(!overlay){
        // Reserve source capacity to the end, carrying early deficits across window boundaries.
        if(!stills)length=Math.min(n,Math.max(length,plan.length-f-remaining))
        if(!isFinite(n)&&!stills&&remaining===0)length=plan.length-f
        const left=plan.length-f-length
        if(left>0&&left<fps*.33&&n>=length+left)length+=left
      }
      if(overlay&&length<fps*.42)continue
      const row=placed(pick,a,f,length,fps,w.line,mute)
      if(match)placedByText++
      rows.push(row)
      f+=length
      if(overlay)break
    }
 }
 if(!overlay&&f<plan.length&&rows.length){
   const row=rows.at(-1)!,a=assets.get(row.shot.a)!,len=plan.length-f
   if(a.kind==='image')row.clip.len+=len
   else{
     const offset=Math.min(a.duration-.5/Math.max(a.fps||fps,1),row.clip.offset+(row.clip.len-1)/fps)
     const text='画面素材不足，末帧定格 '+stepSec(len/fps)+' 秒，可替换补镜。'
     if(/不要定格|不许定格|无定格|禁止定格|不定格|不能定格/.test(goal.prompt))throw Error('原片长度不足，按指令未用定格填尾。请补充画面或缩短目标时长。')
     rows.push({shot:row.shot,line:'',clip:makeClip(a,f,fps,{len,offset:Math.max(0,offset),freeze:true,muted:true,name:'末帧定格 · '+a.name.slice(0,320),note:text})})
     marks.push({id:uid(),frame:f,kind:'warn',text});notes.push(tc(f,fps)+' · '+text)
   }
 }
 if(!rows.length)throw Error('没有时长足够的可用画面，请检查原片和选材范围。')
 if(must.size)throw Error('必留镜头无法全部放入目标区间，请延长时长或减少必留项。')
 if(placedByText)notes.push('其中 '+placedByText+' 个画面与原话存在同词线索，时间线上保留了对应原话。')
 if(!overlay)assert(rows[0].clip.start===0&&rows.every((r,i)=>!i||r.clip.start===end(rows[i-1].clip))&&end(rows.at(-1)!.clip)===plan.length,'配画未覆盖整条声音，已停止提交。')
 return {rows,marks,audio:plan.audio}
}
