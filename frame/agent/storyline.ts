
/** Recut only unused, interchangeable picture material, before composing transitions, keyframes or titles. */
import {type Asset,type Clip,tc,stepSec} from '../core/model'
import {capacity,placed,type Relevance,type Row,visualOrder,terms,shared} from './coverage'
import {type Goal,instructions} from './intents'
import {type Shot} from './analyze'
import {type Client,type ImageInput,think,str,objectSchema} from './brain'
import {type Job} from '../desktop/jobs'
import {mediaFile,extractJPEG} from '../desktop/media'
import {exists,log} from '../desktop/system'
export type Choice={n:number;before:Row;after:Row;reason:string;benefit:number;fixed:boolean}
function distance(a:string,b:string){
 if(a===b)return 0
 if(a.length!==24||b.length!==24||!/^[0-9a-f]+$/.test(a+b))return 9
 let n=0
 for(let i=0;i<24;i++)n+=Math.abs(parseInt(a[i],16)-parseInt(b[i],16))
 return n/24
}
const safe=(x:Shot,a:Asset,c:Clip)=>!a.audio||c.muted
export function alternatives(rows:Row[],pool:Shot[],assets:Asset[],ctx:Relevance,tags:Map<Shot,Set<string>>,goal:Goal,fps:number){
 const possible:Choice[]=[]
 if(goal.repairs===0||visualOrder(goal)||/保留重复|重复播放|不要换镜|不换镜|只(?:检查|审片)|按原片|不返工|不要返工|原样|全部素材|每段完整/.test(goal.prompt))return possible
 const used=new Set(rows.map(r=>r.shot)),sources=new Map(assets.map(a=>[a.id,a]))
 const check=pool.filter(q=>!used.has(q)&&q.score>0)
 if(!check.length)return possible
 const hist=new Map<string,number>()
 for(const row of rows)hist.set(row.shot.sig,(hist.get(row.shot.sig)||0)+1)
 const protect=goal.protect||/保留原声|所有原声|保留对白|完整台词/.test(instructions(goal.prompt))
 const quiet=(a:Asset)=>!a.audio||/关闭原声|去掉原声|静音|原声关闭/.test(instructions(goal.prompt))
 const top=check.slice().sort((a,b)=>(ctx.boosts.get(b)||0)-(ctx.boosts.get(a)||0)+b.score-a.score).slice(0,300)
 for(let i=0;i<rows.length;i++){
   const before=rows[i],c=before.clip,a=sources.get(c.asset!)!,x=before.shot
   if(c.freeze||c.locked||c.hidden||ctx.required.has(x)||(ctx.boosts.get(x)||0)>=3||(!safe(x,a,c)&&(!quiet(a)||protect)))continue
   if(rows[i+1]?.clip.freeze||/保留开头|片头保留|开头用|开场用|先用|先放/.test(goal.prompt)&&i===0||/结尾用|保留结尾|最后放/.test(goal.prompt)&&i===rows.length-1)continue
   const left=rows[i-1]?.shot,right=rows[i+1]?.shot
   const same=(q:Shot)=>left?.sig===q.sig||right?.sig===q.sig
   const near=(q:Shot)=>Math.min(left?distance(q.sig,left.sig):9,right?distance(q.sig,right.sig):9)<.42
   const line=terms(before.line)
   const hits=(q:Shot)=>tags.has(q)?shared(line,tags.get(q)!):0
   const strength=(q:Shot)=>Math.min((ctx.boosts.get(q)||0),1.6)+q.score+(same(q)?-2.2:near(q)?-.85:0)+(hist.get(q.sig)!>(q===x?1:0)?-.42:0)+Math.min(5,hits(q)*1.6)
   const base=strength(x),rank=hits(x)
   let winner:Choice|undefined
   for(const q of top){
     const b=sources.get(q.a)!
     if(!b||b.kind==='audio'||q.sig===x.sig||hist.has(q.sig)||!c.muted&&!quiet(b)||capacity(q,b,fps)<c.len)continue
     if(protect&&(a.audio||b.audio)||rank>hits(q)||same(q)||near(q))continue
     if(goal.mode==='story'&&before.line===''&&q.a!==x.a&&!same(x))continue
     const gain=strength(q)-base
     if(gain<-.1||winner&&gain<=winner.benefit)continue
     const reason=same(x)?'相邻画面指纹重复':near(x)?'相邻构图相近':rank<hits(q)?'旁白关键词匹配更好':q.score-x.score>.24?'新画面亮度与细节评分更高':'核对镜头内容'
     const fixed=(same(x)||x.score<=.02)&&gain>.85&&q.score+.08>=x.score&&rank<=hits(q)
     const after=placed(q,b,c.start,c.len,fps,before.line,c.muted)
     winner={n:i,before,after,reason,benefit:gain,fixed}
   }
   if(winner)possible.push(winner)
 }
 const result:Choice[]=[],reserved=new Set<string>()
 for(const pick of possible.sort((a,b)=>+b.fixed-+a.fixed||b.benefit-a.benefit)){
   if(reserved.has(pick.after.shot.sig)||result.some(r=>Math.abs(pick.n-r.n)<=1))continue
   reserved.add(pick.after.shot.sig);result.push(pick)
   if(result.length>=16)break
 }
 return result
}
export function applyRecut(rows:Row[],choice:Choice,fps:number,notes:string[],decision:string){
 const row=rows[choice.n],c=row.clip,alt=choice.after
 if(c.id!==choice.before.clip.id||c.len!==alt.clip.len||c.start!==alt.clip.start||c.muted!==alt.clip.muted||rows.some(x=>x.shot.sig===alt.shot.sig))return false
 notes.push('换镜 · '+tc(c.start,fps)+' 「'+c.name.slice(0,44)+'」→「'+alt.clip.name.slice(0,44)+'」 · '+decision.slice(0,120))
 alt.clip.id=c.id
 rows[choice.n]=alt
 return true
}
type Verdict={n:number;better:string;why:string;certain:boolean}
const schema=objectSchema({votes:{type:'array',maxItems:5,items:objectSchema({n:{type:'integer'},better:{type:'string',enum:['甲','乙','相当']},why:{...str,maxLength:54},certain:{type:'boolean'}})}})
export async function recut(rows:Row[],pool:Shot[],list:Asset[],ctx:Relevance,tags:Map<Shot,Set<string>>,goal:Goal,fps:number,notes:string[],job:Job,client:Client|undefined,maxFrames:number){
 if(goal.repairs===0||!rows.length||visualOrder(goal))return
 const possible=alternatives(rows,pool,list,ctx,tags,goal,fps)
 if(!possible.length)return
 let swaps=0
 for(const v of possible.filter(x=>x.fixed))if(applyRecut(rows,v,fps,notes,v.reason+'，替换后重新检查相邻镜头。'))swaps++
 // Keep one local call for the completed film. Composite frames and derived dialogue never go to the cloud.
 if(client&&!client.remote&&client.calls<client.maxCalls-1){
   const chosen=possible.filter(x=>!x.fixed).slice(0,Math.min(4,Math.floor(maxFrames/2)))
   const frames:ImageInput[]=[],cases:{n:number;line:string;duration:number}[]=[],keys:Choice[]=[]
   const assets=new Map(list.map(a=>[a.id,a]))
   for(const q of chosen){
     await job.checkpoint()
     try{
       const number=cases.length+1
       const pair=number%2?[q.after,q.before]:[q.before,q.after]
       const pics:ImageInput[]=[]
       for(const [j,r] of pair.entries()){
          const c=r.clip,a=assets.get(c.asset!)!,src=mediaFile(a,'proxy')
          const t=a.kind==='image'?0:c.offset+(c.len-1)*.5/fps
          pics.push({id:'第 '+number+' 组 '+(j?'乙':'甲'),data:await extractJPEG(a,t,352,248,client.signal,await exists(src)?src:a.path)})
       }
       frames.push(...pics);keys.push(q);cases.push({n:number,line:q.before.line.slice(0,145),duration:stepSec(q.before.clip.len/fps)})
     }catch(e){job.check();log(e)}
   }
   if(cases.length){
      job.say('本机对比 '+cases.length+' 组候选画面，核对要求和对应原话')
      try{
       const out=await think(client,`审看同一时间位置的两种剪法。用户要求：${goal.prompt.slice(0,650)}。位置清单：${JSON.stringify(cases)}。同组甲乙图为同一位置备选，比较可见内容对原话与要求的支持、主体完整性、图像清晰度。不要推测动作和声音，相同或证据不足写相当。只有明确看出实质差异时 certain 才填 true。返回 {"votes":[{"n":1,"better":"甲","certain":true,"why":"简述可见差异，不超过40字"}]}。`,frames,schema,540)
       for(const [i,v] of keys.entries()){
         const votes:Verdict[]=Array.isArray(out.votes)?out.votes.filter((x:any)=>x?.n===i+1):[]
         if(votes.length!==1)continue
         const decision=votes[0]
         if(decision.better===(i%2?'乙':'甲')&&decision.certain===true&&typeof decision.why==='string'&&decision.why.trim().length>=4&&v.benefit>=0&&applyRecut(rows,v,fps,notes,'本机对比 · '+decision.why))swaps++
       }
       notes.push('本机比较 '+cases.length+' 组画面。画面证据不足、重复或本地评分下降的备选不采用。')
      }catch(e){job.check();log(e);notes.push('画面对比未完成，保留技术检查通过的镜头。')}
   }
 }
 if(swaps)notes.push('重选 '+swaps+' 个镜头，时长、声音和切点保持不变。')
}
