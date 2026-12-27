import {explicitCount} from '../core/direction'
import {type Asset,type Transcript,type Word,clamp,stepSec,assert} from '../core/model'
import {type Goal,numeric,instructions} from './intents'
import {type Shot,distinctCandidates} from './analyze'
import {type Client,think,str,nums,objectSchema} from './brain'
import type {Job} from '../desktop/jobs'

const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const sen=/[。？！.!?…]["”’]?\s*$/
const pause=/[,，:：;；、。？！.!?…]["”’]?\s*$/
const lead=/^(所以|但是|然而|因为|当时|首先|最后|因此|关键|答案|结果|实际上|其实|原来|总之|首先|为什么|怎样|如何|没想到|你知道|what|how|why|when|first|finally|important)/i
function keywords(text:string){
 const s=text.toLowerCase().normalize('NFKC')
 const codes=new Set<string>()
 for(const row of s.match(/[\p{Script=Han}]+|[a-z0-9]{2,}/gu)||[]){
  if(!/[\p{Script=Han}]/u.test(row)){if(row.length>2)codes.add(row);continue}
  for(let i=0;i<row.length-1;i++)codes.add(row.slice(i,i+2))
 }
 return codes
}
export function materialScope(sources:Asset[],prompt:string){
 const allow=new Set<string>(),skip=new Set<string>(),order:string[]=[]
 for(const clause of prompt.split(/[，,。！!；;\n]/)){
   const used=/(?:仅用|只用|只选|仅选|只采用|只使用|只剪|限定使用|只取|仅使用)/.test(clause)
   const omit=/(?:排除|不采用|不使用|不用|别用|不要用|跳过)/.test(clause)
   const sort=/(?:按|依次|先用|先放|再用|再放|最后用|最后放)/.test(clause)
   if(!used&&!omit&&!sort)continue
   if(/台词|句子|字幕|原话|对白|主题|话题|包含|画面内容/.test(clause))continue
   for(const m of clause.matchAll(/[“「『"‘']([^”」』"’'\n]+)[”」』"’']/gu)){
    const key=m[1].trim().toLowerCase()
    const found=sources.filter(x=>x.name.toLowerCase()===key||x.name.replace(/\.[a-z0-9]+$/i,'').toLowerCase()===key)
    if(found.length>1)throw Error('有多个同名素材「'+m[1]+'」，请在素材库指定范围。')
    if(!found.length){if((used||omit)&&(/素材|文件|原片/.test(clause)||/\.[a-z0-9]{2,6}$/i.test(key)))throw Error('指定范围中找不到「'+m[1]+'」。');continue}
    const id=found[0].id
    if(omit){skip.add(id);continue}
    if(used)allow.add(id)
    order.push(id)
   }
 }
 const ids=order.filter((id,i)=>order.indexOf(id)===i)
 const eligible=sources.filter(a=>(!allow.size||allow.has(a.id))&&!skip.has(a.id))
 const list=[...ids.map(i=>eligible.find(a=>a.id===i)).filter(Boolean) as Asset[],...eligible.filter(a=>!ids.includes(a.id))]
 assert(list.length||!sources.length,'指令排除了全部可用素材，请检查所选范围。')
 return {list,ordered:ids.length>=2,restricted:!!allow.size||!!skip.size}
}
function topics(raw:string){
 const positive:string[]=[],negative:string[]=[],must:string[]=[]
 for(const fragment of raw.split(/[\n，。!?；;,]/)){
   const minus=/不(?:要|用|保留|要保留)|去掉|跳过|排除|不要出现|删掉/.test(fragment)
   const require=/必须|务必|一定要|重点保留|不能删|不要剪掉|必留/.test(fragment)
   const include=/关于|相关|主题|重点|保留|聚焦|突出|围绕|精选|讲到|提到|选出|选择|讨论|主要讲|原话|台词/.test(fragment)
   if(/标题|文字|片名|素材名|用素材/.test(fragment))continue
   if(!include&&!require&&!minus)continue
   const quotes=[...fragment.matchAll(/[“「『"‘']([^”」』"’'\n]+)[”」』"’']/gu)].map(m=>m[1])
   const inline=fragment.match(/(?:主题(?:是|为)?|关于|重点(?:是|放在)?|聚焦|突出|围绕|主要讲|讨论|讲到|提到)(?:的|在|是|为)?\s*([^“”「」"'，。\n]{2,35})/)?.[1]
   for(const q of quotes.length?quotes:inline?[inline.replace(/(?:相关|有关|的?部分|的?内容|的?片段|的?精彩内容|的?镜头)$/,'')]:[]){
     const phrase=clean(q)
     if(phrase.length<2)continue
     if(require&&quotes.length)must.push(phrase)
     if(minus&&!require)negative.push(phrase);else positive.push(phrase)
   }
 }
 return {positive,must,negative}
}
export function topicScore(shots:Shot[],prompt:string,meta?:Map<string,string>){
 const topicsIn=topics(prompt)
 const words=new Set(keywords(topicsIn.positive.length?topicsIn.positive.join(' '):instructions(prompt)))
 const data=shots.map(x=>x.line+' '+(meta?.get(x.a)||''))
 const tokens=data.map(keywords)
 const df=new Map<string,number>()
 for(const k of tokens)for(const token of k)if(words.has(token))df.set(token,(df.get(token)||0)+1)
 const boosts=new Map<Shot,number>(),excluded=new Set<Shot>(),required=new Set<Shot>()
 const need=new Set(topicsIn.must)
 for(const [i,x] of shots.entries()){
   const text=clean(data[i])
   if(topicsIn.negative.some(q=>text.includes(q))){excluded.add(x);continue}
   const direct=topicsIn.positive.filter(q=>text.includes(q)).length
   let amount=0
   for(const k of tokens[i])if(words.has(k))amount+=1+Math.log(1+tokens.length/(df.get(k)||1))
   const score=direct*3+Math.min(2,amount/(1+Math.sqrt(tokens[i].size)*.6))
   boosts.set(x,score)
   for(const q of need)if(text.includes(q)){required.add(x);need.delete(q)}
 }
 return {boosts,excluded,required,missing:[...need]}
}
export function visualSelection(shots:Shot[],assets:Asset[],goal:Goal,limit:number){
 const meta=new Map(assets.map(a=>[a.id,[a.name,a.tag,a.notes].filter(Boolean).join(' ')]))
 const context=topicScore(shots,goal.prompt,meta)
 const pool=shots.filter(q=>!context.excluded.has(q))
 const best=[...pool].filter(x=>context.boosts.get(x)!>0).sort((a,b)=>context.boosts.get(b)!-context.boosts.get(a)!)
 const front=[...context.required,...best.slice(0,Math.ceil(limit*.4))]
 const selected=Array.from(new Set([...front,...distinctCandidates(pool,limit),...best])).slice(0,limit)
 const order=new Map(shots.map((q,i)=>[q,i]))
 selected.sort((a,b)=>order.get(a)!-order.get(b)!)
 return {pool,selected,best,...context}
}
export type Unit=Shot&{words:Word[];complete:boolean;index:number}
export function speechUnits(a:Asset,tr:Transcript,tight=true,max=15){
 const result:Unit[]=[]
 const words=tr.words.filter(w=>w.e>w.s&&w.t.trim().length>0)
 let group:Word[]=[]
 function flush(){
  if(!group.length)return
  const first=group[0],last=group.at(-1)!
  const line=group.map(w=>w.t).join('').trim(),sig=clean(line)
  if(!sig.length){group=[];return}
  const start=Math.max(0,first.s-(tight?.105:.22)),stop=Math.min(a.duration,last.e+(tight?.145:.27))
  const confidence=group.reduce((a,b)=>a+(b.confidence??.9),0)/group.length
  const complete=sen.test(line)
  const score=.12+confidence*.2+(complete?.22:pause.test(line)?.08:0)+Math.min(.13,sig.length*.006)+(lead.test(line)?.14:0)
  const next:Unit={a:a.id,start,end:stop,sig,line,words:group,score,index:result.length,complete,point:(start+stop)/2,motion:0}
  const prev=result.at(-1)
  if(prev&&prev.end>start){
    const middle=Math.max(prev.start+.01,Math.min(stop-.01,(prev.words.at(-1)!.e+first.s)/2))
    prev.end=middle;next.start=middle
  }
  if(stop-next.start>.05)result.push(next)
  group=[]
 }
 for(const [i,w] of words.entries()){
    if(group.length&&w.s-group.at(-1)!.e>(tight?.6:1.5))flush()
    group.push(w)
    const n=w.e-group[0].s
    const mustStop=n>max&&words[i+1]&&words[i+1].e-group[0].s>max*1.2
    if(sen.test(w.t)&&n>.34||pause.test(w.t)&&n>Math.min(5,max*.65)||mustStop)flush()
 }
 flush()
 return result
}
const safeRestart=/[不未无别没禁止错反非零一二三四五六七八九十百千万亿0-9百分之]|(?:^|\s)(?:n[o']t|never|no|less|more|none|one|two|three|four|five|six|seven|eight|nine|ten|cannot|don't|isn't)\b/i
export function removeRetakes(units:Unit[],notes:string[]){
 const result:Unit[]=[]
 let count=0
 for(const u of units){
  const prev=result.at(-1)
  if(prev&&prev.a===u.a&&u.start-prev.end<2.8&&prev.sig.length>=5){
    const same=prev.sig===u.sig
    const prefix=!prev.complete&&u.sig.startsWith(prev.sig)&&prev.sig.length>=u.sig.length*.37&&!safeRestart.test(prev.line)
    if(same||prefix){count++;result.pop()}
  }
  result.push(u)
 }
 if(count)notes.push('去除 '+count+' 处相邻重复或未说完即重说的开头，保留后一次完整表述。')
 return result
}
function bestCandidates<T extends Shot>(pool:T[],values:(x:T)=>number,limit:number){
 if(pool.length<=limit)return pool
 const best=new Set([...pool].sort((a,b)=>values(b)-values(a)).slice(0,Math.floor(limit*.55)))
 const left=pool.filter(x=>!best.has(x)),n=limit-best.size
 for(let i=0;i<n;i++){
   const block=left.slice(Math.floor(left.length*i/n),Math.floor(left.length*(i+1)/n))
   if(block.length)best.add(block.sort((a,b)=>values(b)-values(a))[0])
 }
 return pool.filter(x=>best.has(x))
}
async function nominations<T extends Shot>(units:T[],score:(x:T)=>number,goal:Goal,client:Client|undefined,job:Job,notes:string[],target:number){
 const bonus=new Map<T,number>()
 if(!client||client.remote&&!goal.sendText||client.calls>=client.maxCalls||units.length<2)return bonus
 const chunks=Math.min(Math.max(1,client.maxCalls-client.calls-(client.remote?0:1)),Math.ceil(units.length/54),5)
 const list=bestCandidates(units,score,chunks*54)
 const groups=Array.from({length:chunks},(_,i)=>list.slice(Math.floor(i*list.length/chunks),Math.floor((i+1)*list.length/chunks)))
 let reviewed=0
 for(const batch of groups){
   await job.checkpoint()
   const rows=batch.map((x,i)=>[i+1,stepSec(x.end-x.start),x.line.slice(0,125)])
   try{
    const r=await think(client,`要求 ${goal.prompt.slice(0,1200)}。剪辑访谈或口播，目标约 ${target} 秒。以下为转写候选，每行依次为编号、秒数、原话。按重要性优先选出包含具体信息、必要前提、回答与结论的编号。保留否定与数字对应的主语，不要虚构编号。重复内容只取一次。输出 {"why":"不超过50字的选句依据","ids":[3,1]}。\n${JSON.stringify(rows)}`,[],objectSchema({why:{...str,maxLength:65},ids:{...nums,maxItems:Math.min(108,rows.length)}}),480)
    const ids=new Set<number>()
    if(Array.isArray(r.ids))for(const i of r.ids)if(Number.isInteger(i)&&i>0&&i<=batch.length)ids.add(i)
    if(ids.size)client.selections=(client.selections||0)+ids.size
    let weight=1
    for(const id of ids){bonus.set(batch[id-1],weight);weight*=.88}
    if(typeof r.why==='string'&&r.why&&ids.size&&chunks<3)notes.push('对白选择 · '+r.why.slice(0,100))
    reviewed+=batch.length
   }catch(e){job.check();notes.push('本轮模型选句未完成，已保留本地语句评分。');break}
 }
 if(reviewed)notes.push('从 '+units.length+' 段候选中交给模型复核 '+reviewed+' 段原话，其余候选仍参与本地选段。')
 return bonus
}
function within(u:Unit,seconds:number):Unit|undefined{
 if(u.end-u.start<=seconds+.015)return u
 const ok=u.words.filter(w=>w.e-u.start<=seconds+.003)
 const last=ok.at(-1)
 if(!last)return
 const best=ok.filter(w=>pause.test(w.t)&&w.e-u.start>=seconds*.62).at(-1)||last
 const words=ok.slice(0,ok.indexOf(best)+1)
 const stop=Math.min(u.start+seconds,best.e+.06,u.end)
 const line=words.map(x=>x.t).join('').trim()
 if(stop-u.start<.15||!clean(line))return
 return {...u,words,end:stop,point:(u.start+stop)/2,sig:clean(line),line,complete:sen.test(line)}
}
function joinSpeech(units:Unit[],tight:boolean){
 const out:Shot[]=[]
 for(const u of units){
   const last=out.at(-1)
   if(last&&last.a===u.a&&Math.abs(u.start-last.end)<.026){
     last.end=u.end;last.point=(last.start+last.end)/2;last.line+=' '+u.line
   }else out.push({a:u.a,start:u.start,end:u.end,sig:u.sig,score:u.score,point:u.point,motion:0,line:u.line})
 }
 return out
}
export async function talkPlan(dialogue:Asset[],tr:Map<string,Transcript>,goal:Goal,client:Client|undefined,job:Job,notes:string[]){
 const tight=goal.tighter!==false&&!/不要(?:收紧|压缩|剪掉|删除)停顿|保留停顿/.test(goal.prompt)
 const target=goal.target
 const raw=dialogue.flatMap(a=>speechUnits(a,tr.get(a.id)!,tight,Math.max(4,Math.min(15,target||15))))
 const units=tight&&!/保留重复|不要去重|不去重|保留重说/.test(goal.prompt)?removeRetakes(raw,notes):raw
 const ctx=topicScore(units,goal.prompt)
 if(ctx.missing.length)throw Error('未在转写中找到要求保留的原话「'+ctx.missing.join('、')+'」，请核对转写内容。')
 const keep=units.filter(x=>!ctx.excluded.has(x))
 if(!keep.length)throw Error('没有符合要求的对白，请调整排除条件。')
 const total=keep.reduce((n,x)=>n+x.end-x.start,0)
 const rank=(x:Unit)=>(ctx.boosts.get(x)||0)+x.score+(ctx.required.has(x)?20:0)
 const full=!target||target>=total
 const beginning=/从头剪|保留开头|取前|前面.{0,4}秒|前\s*\d+\s*秒|从前往后|开头.{0,5}秒/.test(instructions(goal.prompt))
 const pool=full||beginning?keep:bestCandidates(keep,rank,Math.max(700,Math.ceil(target*3)))
 const bonus=full||beginning?new Map<Unit,number>():await nominations(pool,rank,goal,client,job,notes,target)
 const candidates=new Map<Unit,Unit>()
 let left=target||total
 const indexes=new Map(keep.map((u,i)=>[u,i]))
 const merit=(x:Unit)=>rank(x)+(bonus.get(x)||0)*1.55+
   (indexes.get(x)===0?.18:0)+(indexes.get(x)===keep.length-1?.17:0)
 const sort=full||beginning?pool:[...pool].sort((a,b)=>merit(b)-merit(a))
 const hard=[...ctx.required] as Unit[]
 if(target&&hard.reduce((n,x)=>n+x.end-x.start,0)>target+.04)throw Error('必留原话超过目标时长，请延长成片时长。')
 for(const x of new Set([...hard,...sort])){
  if(!full&&left<.1)break
  let take:Unit|undefined=x
  if(!full&&x.end-x.start>left+.015){
    if(ctx.required.has(x))throw Error('必留原话超过目标时长。')
    if(beginning||!candidates.size&&x.end-x.start>target&&!keep.some(k=>k.end-k.start<=target))take=within(x,left)
    else continue
  }
  if(take){
   candidates.set(x,take);left-=take.end-take.start
   if(take!==x)break
  }
 }
 if(!full&&!beginning&&left>Math.min(1,target*.16)&&candidates.size){
   // Use duration *and* meaning. Greedy selection can strand a large pause behind a short greeting.
   const seconds=(x:Unit)=>x.end-x.start
   const value=(u:Unit)=>merit(u)+Math.min(8,seconds(u))*.16+(u.complete?.25:0)+(safeRestart.test(u.line)?.2:0)
   const before=left
   for(let pass=0;pass<5;pass++){
      const available=sort.filter(u=>!candidates.has(u)).slice(0,400)
      const current=[...candidates.keys()].filter(u=>!ctx.required.has(u)&&candidates.get(u)===u).slice(0,250)
      let best:{x:Unit;y:Unit;benefit:number;more:number}|undefined
      for(const x of current)for(const y of available){
         const more=seconds(y)-seconds(x)
         if(more<.2||more>left+.01||(ctx.boosts.get(x)||0)>(ctx.boosts.get(y)||0)+.28)continue
         const benefit=value(y)-value(x)
         if(benefit>.04&&(!best||benefit>best.benefit))best={x,y,benefit,more}
      }
      if(!best)break
      candidates.delete(best.x);candidates.set(best.y,best.y);left-=best.more
   }
   if(before-left>.2)notes.push('复查句子完整性与时长，换入更长的完整语段，增加有效对白 '+stepSec(before-left)+' 秒。')
 }
 if(!full&&left>1.1&&left/target>.28&&!beginning){
   for(const extra of sort)if(!candidates.has(extra)){
     const part=within(extra,left)
     if(!part||!pause.test(part.line))continue
     candidates.set(extra,part);break
   }
 }
 const chosen=keep.map(k=>candidates.get(k)).filter(Boolean) as Unit[]
 if(!chosen.length)throw Error('目标时长容不下原话，请延长成片时长。')
 if(!tight&&(!target||full&&target>=dialogue.reduce((n,a)=>n+a.duration,0)))for(let i=1;i<chosen.length;i++){
   const l=chosen[i-1],r=chosen[i]
   if(l.a===r.a&&r.index===l.index+1&&r.start>l.end)l.end=r.start
 }
 notes.push('在 '+raw.length+' 段转写中选入 '+chosen.length+' 段，按原始顺序排列。'+(ctx.excluded.size?'已排除 '+ctx.excluded.size+' 段指定内容。':'')+(ctx.required.size?'必留原话全部命中。':''))
 if(!full&&chosen.length)notes.push('保留原话 · '+chosen.slice(0,4).map(q=>'「'+q.line.slice(0,32)+'」').join('、'))
 return joinSpeech(chosen,tight)
}
export function interviewWindows(a:Asset,tr:Transcript,seconds:number){
 const limit=Math.min(a.duration,Math.max(.25,seconds))
 const units=speechUnits(a,tr,true,Math.min(15,Math.max(3,limit)))
 const windows:Shot[]=[]
 for(const [i,first] of units.entries()){
    const maxEnd=first.start+limit
    let best:Shot|undefined,words='',avg=0
    for(let j=i;j<units.length&&j-i<150&&units[j].start<maxEnd;j++){
      const next=units[j]
      if(j>i&&next.start-units[j-1].end>2.5)break
      const part=next.end>maxEnd?within(next,maxEnd-next.start):next
      if(!part)break
      words+=' '+part.line;avg+=part.score
      const fullness=(part.end-first.start)/limit
      const isOpen=sen.test(units[i-1]?.line||'')||!i||first.start-units[i-1].end>.45
      const score=(isOpen?.24:0)+(part.complete?.34:pause.test(part.line)?.17:0)+Math.min(1,fullness)*.72+avg/(j-i+1)*.34
      if(!best||score>best.score)best={a:a.id,start:first.start,end:part.end,line:words.trim(),sig:clean(words).slice(0,60),point:(first.start+part.end)/2,score,motion:0}
      if(part!==next)break
    }
    if(best)windows.push(best)
 }
 return windows
}
export function nonOverlapping(ranked:Shot[],count:number){
 const chosen:Shot[]=[],signatures=new Set<string>()
 for(const x of ranked){
   if(chosen.length>=count)break
   if(signatures.has(x.sig)&&x.sig.length>=10)continue
   if(chosen.some(q=>q.a===x.a&&Math.min(q.end,x.end)-Math.max(q.start,x.start)>.035))continue
   if(x.sig)signatures.add(x.sig)
   chosen.push(x)
 }
 return chosen
}

export function wantsOriginal(goal:Goal){
 if(goal.pace?.silent)return false
 const text=instructions(goal.prompt)
 if(/静音|关闭原声|去掉(?:原声|声音)|无声版|仅(?:保留|要)画面|舍弃原声|原声关闭/.test(text))return false
 return goal.protect||!!goal.normalize||/原声|原音|同期声|保留(?:人声|说话|对白)|留着声音|听到(?:人物)?声音|保留音轨|保留声音/.test(text)
}
export function wantsSeam(goal:Goal){
 const text=instructions(goal.prompt)
 return !/无转场|直接硬切|不加转场/.test(text)&&/转场|溶解|交叉淡化|交叉淡入|叠化|转场过渡|擦除过渡|划像过渡/.test(text)
}
export function requestedShots(goal:Goal){return explicitCount(instructions(goal.prompt))}
/** Completion step after model ranking. Preserve requested shots and the
 * requested audio first; then improve picture variety within the time budget. */
export function completeSelection(goal:Goal,pool:Shot[],initial:Shot[],assets:Asset[],required:Set<Shot>,boosts:Map<Shot,number>,fps:number,seconds:number,ordered:boolean,bed:boolean,notes:string[]){
 const media=new Map(assets.map(a=>[a.id,a]))
 const audio=(q:Shot)=>!!media.get(q.a)?.audio&&media.get(q.a)?.kind==='video'
 const video=(q:Shot)=>media.get(q.a)?.kind==='video'
 const preserve=wantsOriginal(goal)&&(!bed||/原声|对白|同期声/.test(goal.prompt)||goal.protect)
 const transition=wantsSeam(goal)
 const exact=requestedShots(goal)
 const mix=!exact&&seconds>=1.3&&/混剪|集锦|蒙太奇|快剪|多镜头|预告片/.test(instructions(goal.prompt))
 const span=(q:Shot)=>q.end-q.start
 const enough=Math.max(1,Math.round(seconds*fps))
 const picks=initial.slice(),used=new Set(picks)
 const ranked=new Map(pool.map((q,i)=>[q,i]))
 const needed=new Set(required)
 const add=(x:Shot)=>{if(!used.has(x)){picks.push(x);used.add(x)}}
 for(const x of required)add(x)
 const priority=(q:Shot)=>q.score+Math.min(1,boosts.get(q)||0)+Math.min(.32,span(q)/10)+(q.line?.trim()? .08 : 0)
 const best=(test:(x:Shot)=>boolean)=>{
   let chosen:Shot|undefined,top=-Infinity
   const pictures=new Set(picks.map(x=>x.a)),seen=new Set(picks.map(x=>x.sig))
   for(const x of pool){
     if(used.has(x)||!test(x))continue
     const v=priority(x)+(pictures.has(x.a)?0:.55)+(seen.has(x.sig)?0:.35)
     if(v>top){top=v;chosen=x}
   }
   return chosen
 }
 if(preserve){
   const current=picks.find(audio),item=current||best(audio)
   if(item){
      if(!current){add(item);notes.push('已补入带同期声的镜头，避免只保留静帧或无声画面。')}
      needed.add(item)
   }else notes.push('可选画面里没有带原声的视频，请在交片前检查声音要求。')
 }
 if(!picks.some(video)&&pool.some(video)&&!exact&&(!ordered||transition||mix)){
   const x=best(video);if(x)add(x)
 }
 const minimum=Math.min(enough,pool.length,exact||(transition||mix?2:1))
 while(picks.length<minimum){
   const x=best(q=>span(q)>=.15)
   if(!x)break
   add(x)
 }
 if(exact){
   while(picks.length>exact){
     let i=picks.length-1
     while(i>=0&&needed.has(picks[i]))i--
     if(i<0)break
     picks.splice(i,1)
   }
   if(picks.length!==exact)notes.push('目标 '+exact+' 个镜头，当前素材与必留条件可排 '+picks.length+' 个。')
 }
 if(transition&&picks.length<2)notes.push('没有可衔接的第二个镜头，转场未加入。')
 if(ordered||goal.mode==='story'&&!initial.some((x,i)=>i&&ranked.get(initial[i-1])!>ranked.get(x)!))picks.sort((a,b)=>ranked.get(a)!-ranked.get(b)!)
 return picks
}
