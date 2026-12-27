import {active,assert,clamp,end,frameAt,mediaBy,tc,type Project,type Asset,type Sequence,type Clip} from '../core/model'
import {buildRecut,handleAvailable,type Change,type RecutPlan} from '../core/recut'
import {checkRequest,type RecutRequest,type Target} from '../core/recut-scope'
import {type SceneIndex} from '../core/scenes'
import {type Job} from '../desktop/jobs'
import {detectScenes,region} from '../desktop/scenes'
import {checkAssets} from '../desktop/projects'
import {available,type Client} from './brain'
import {beats,layerOptions,selectBeats,type Beat} from './layer-plan'
import {consult} from './layer-cut'
import {recutIntent} from './recut-intent'

function windows(s:Sequence,b:Target){
 const lo=Math.max(b.lo,b.clip.start+b.clip.fadeIn),hi=Math.min(b.hi,end(b.clip)-b.clip.fadeOut)
 const blockers=s.tracks.slice(0,s.tracks.indexOf(b.track)+1).filter(t=>t.type==='video'&&!t.hidden)
   .flatMap(t=>t.clips.filter(k=>k!==b.clip&&!k.hidden&&!k.adjustment&&k.start<hi&&end(k)>lo)).sort((a,b)=>a.start-b.start)
 let from=lo
 const clean:{from:number;to:number}[]=[]
 for(const c of blockers){
   if(c.start>from)clean.push({from,to:c.start})
   from=Math.max(from,end(c))
 }
 if(hi>from)clean.push({from,to:hi})
 return clean
}

/** Prefer a continuous, bright, well-defined take with motion near its middle.
 * Reject black starts. A retry favours a different part of the same source. */
export function takeOffset(a:Asset,index:SceneIndex|undefined,seconds:number,variant:number,used:[number,number][]){
 if(a.kind==='image')return 0
 const room=a.duration-seconds
 assert(room>=-1e-5,'替换素材太短，请换一份素材或缩小重剪范围。')
 const span=Math.max(0,room),profile=index?.profile||[],edges=index?.rows||[]
 const starts=new Set([0,span])
 for(let i=1;i<32;i++)starts.add(span*i/32)
 for(const r of edges.slice(0,120))if(r.sec>=0&&r.sec<=span)starts.add(r.sec)
 const ranked=Array.from(starts,t=>{
   let score=0,n=0
   const last=t+seconds
   for(const x of profile){
     if(x[0]<t)continue
     if(x[0]>=last)break
     score+=x[4]?-4:x[1]*1.4+Math.min(.5,x[3]*3)*(1-Math.abs((x[0]-t)/seconds-.5))
     n++
   }
   score/=Math.max(1,n)
   if(edges.some(x=>x.sec>t+.05&&x.sec<last-.05&&x.score>.3))score-=.65
   for(const [l,r] of used)score-=Math.max(0,Math.min(last,r)-Math.max(t,l))/seconds*3
   return {t,score}
 }).sort((a,b)=>b.score-a.score)
 const options:number[]=[]
 for(const k of ranked){
   if(options.length>=4||k.score<ranked[0].score-.65)break
   if(!options.some(x=>Math.abs(x-k.t)<Math.min(.6,Math.max(.04,span*.23))))options.push(k.t)
 }
 const t=options[variant%options.length]
 used.push([t,t+seconds])
 return t
}

type Scan=(a:Asset,c?:Clip)=>Promise<SceneIndex|undefined>
async function rolls(p:Project,shots:Target[],variant:number,scan:Scan,allowSpeech:boolean):Promise<Change[]>{
 const s=active(p),fps=s.fps,changes:Change[]=[]
 for(const l of shots){
   const edge=end(l.clip),r=shots.find(b=>b.track===l.track&&b.clip.start===edge)
   if(!r||r.lo!==edge||l.hi!==edge)continue
   const n=Math.min(Math.round(fps*[.2,.27,.14][variant%3]),Math.floor(Math.min(edge-l.lo,r.hi-edge)*.32))
   if(n<2||s.tracks.some(t=>!t.hidden&&t.type==='text'&&t.clips.some(c=>!c.hidden&&c.caption&&c.start<edge+n&&end(c)>edge-n)))continue
   if(!allowSpeech&&[l,r].some(b=>b.a?.audio&&!b.clip.muted&&!b.track.muted))continue
   const candidates: {d:Change;score:number}[]=[]
   for(const donor of [l,r]){
     const target=donor===l?r:l,from=donor===l?edge:edge-n,to=from+n
     if(!handleAvailable(p,l.clip,r.clip,donor.clip,n)||!windows(s,target).some(b=>b.from<=from&&b.to>=to))continue
     const a=donor.a!,offset=frameAt(donor.clip,from,fps),stop=frameAt(donor.clip,to,fps)
     const index=await scan(a,{...donor.clip,offset,len:n})
     if(!index||index.rows.some(b=>b.sec>=offset-.05&&b.sec<=stop+.05))continue
     const profile=(index.profile||[]).filter(k=>k[0]>=offset-.07&&k[0]<=stop+.07)
     if(!profile.length||profile.some(k=>k[4]))continue
     const score=profile.reduce((z,k)=>z+k[1]+k[3],0)/profile.length
     candidates.push({d:{kind:'roll',id:target.clip.id,from,to,donor:donor.clip.id},score})
   }
   candidates.sort((a,b)=>b.score-a.score)
   if(candidates.length)changes.push(candidates[variant%candidates.length].d)
   if(changes.length>=48)break
 }
 return changes
}

export async function planRecut(p:Project,q:RecutRequest,j:Job,useVision:boolean,maxFrames:number){
 const list=checkRequest(p,q),intent=recutIntent(q,list)
 const s=active(p),fps=s.fps,{actions,labels,notes,pictures}=intent
 const other=mediaBy(p,q.source)
 const files=Array.from(new Set([...(intent.picture?pictures.map(b=>b.a!):[]),...(other?[other]:[]),...list.filter(b=>b.a&&actions.some(x=>x.id===b.clip.id)).map(b=>b.a!)]))
 const check=files.map(a=>({...a}))
 await checkAssets(check);j.check()
 assert(!check.some(a=>a.offline||a.changed),'选区中的素材离线或已变动，请先重连。')
 const scans=new Map<string,SceneIndex>()
 let progress=0
 const scan:Scan=async(a,c)=>{
   j.check()
   if(a.kind!=='video')return
   const key=region(a,c,fps).key
   if(!scans.has(key)){
     const report=(v:number)=>j.update(Math.min(.69,.08+.6*(progress+v)/Math.max(1,pictures.length)),'分析画面与动作 · '+a.name.slice(0,50))
     report(0)
     scans.set(key,await detectScenes(a,{check:()=>j.check(),update:report,signal:j.signal},c,fps))
     progress++
   }
   return scans.get(key)
 }
 let vision=false
 if(other){
   const index=await scan(other),used:[number,number][]=[]
   let n=0
   for(const b of pictures)if(b.clip.asset!==other.id)for(const {from,to} of windows(s,b)){
     const offset=takeOffset(other,index,(to-from)/fps,q.variant,used)
     actions.push({id:b.clip.id,kind:'take',from,to,offset});n++
   }
   assert(n,'替换素材与原片相同，或选区被其他画面遮挡。请改选一个镜头。')
   labels.unshift('换入 '+n+' 段画面')
   notes.push('替换画面来自「'+other.name+'」，沿用原来的声音。')
 }else if(intent.picture){
   const changes=intent.detail?[]:await rolls(p,pictures,q.variant,scan,intent.roll)
   if(changes.length){
     actions.push(...changes);labels.unshift('调整 '+changes.length+' 个切点')
     notes.push('使用相邻镜头的原片余量，只移动画面交接处。')
   }
   if(intent.roll)assert(changes.length,'所选相邻镜头没有安全的原片余量。请同时选中切点两侧，避开转场和对白字幕，或改用“节奏更紧凑”。')
   if(!intent.roll&&(!changes.length||intent.tight)){
     const opt=layerOptions(intent.calm?'舒缓':intent.tight?'紧凑 动作强':'动作强')
     const pool:Beat[]=[]
     // Independent FX layers remain above the new cut and need not block it.
     const view={...s,tracks:s.tracks.map(t=>({...t,clips:t.clips.filter(c=>!c.adjustment)}))}
     for(const b of pictures){
       await j.checkpoint()
       const {a,clip:c}=b
       const index=await scan(a!,{...c,len:b.hi-b.lo,offset:frameAt(c,b.lo,fps)})
       const t=view.tracks[s.tracks.indexOf(b.track)]
       const events=beats(view,t,c,a!,{index},opt,q.range)
       for(const k of events){
         if(changes.some(d=>k.at>d.from-fps*.7&&k.at<d.to+fps*.7))continue
         if(q.variant)k.weight+=.7*Math.sin((k.at+3)*(q.variant%13+1)*.116)
         pool.push(k)
       }
     }
     const seed=selectBeats(s,pool,opt,q.range)
     if(seed.length&&useVision&&maxFrames&&await available()){
       j.update(.73,'本机视觉模型正在复看候选画面')
       const client:Client={signal:j.signal,calls:0,maxCalls:1,note:v=>j.say(v)}
       await consult(seed,fps,client,Math.min(6,maxFrames),j,notes)
       vision=seed.some(k=>!!k.vote)
     }
     j.check()
     const avoid=seed.filter(k=>k.vote==='pass')
     const picks=selectBeats(s,pool.filter(k=>!avoid.some(b=>b.clip===k.clip&&Math.abs(k.at-b.at)<fps*.7)),opt,q.range)
     const restrained=!picks.length&&!!avoid.length&&!changes.length
     if(restrained){
       // The model may advise against an aggressive insert. Offer only a
       // subtle alternative in the audition, never overwrite the original.
       const candidate=avoid.slice().sort((a,b)=>b.weight-a.weight)[0]
       picks.push(candidate)
       notes.push('视觉复看建议保留原景，备选只做轻微推近。')
     }
     let count=0
     for(const b of picks){
       const seconds=(intent.calm?1.95:intent.tight?.67:intent.detail?1.45:1.04)*[1,.82,1.16][q.variant%3]
       const len=Math.min(Math.round(seconds*fps),Math.floor((b.hi-b.lo)*.81))
       if(len<4)continue
       const from=clamp(b.at-Math.round(len*[.35,.56,.23][q.variant%3]),b.lo,b.hi-len),to=from+len
       if(actions.some(d=>(d.kind==='roll'||d.kind==='punch'||d.kind==='detail')&&d.from<to&&d.to>from))continue
       const punch=!restrained&&!(intent.calm||intent.detail)&&!!(intent.tight||b.vote==='action'||(q.variant+count)%2===0)
       actions.push({kind:punch?'punch':'detail',id:b.clip.id,from,to,x:b.x,y:b.y,strength:restrained?0:(intent.calm?23:intent.detail?63:45)+[0,9,-8][q.variant%3]})
       count++
       if(count<=4)notes.push(tc(from,fps)+'  '+(punch?'切入近景':'推近细节')+' · '+b.why)
     }
     if(!count&&!changes.length)throw Error(avoid.length?'本机视觉复看建议保留原景。可以换入其他素材或扩大范围。':'没有安全的剪点。请框住约 1 秒以上的清晰镜头，避开过渡和遮挡。')
     if(count)labels.unshift(restrained?'建议保留原景 · 轻推备选':'重剪 '+count+' 处近景')
   }
 }
 j.update(.95,'检查剪点、选区边界和总时长')
 const plan:RecutPlan={request:q,changes:actions,summary:labels.join(' · '),notes,vision}
 const seq=buildRecut(p,plan)
 j.check()
 return {seq,plan}
}
