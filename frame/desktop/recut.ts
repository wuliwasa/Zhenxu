import {active,assert,tc,uid,type Prefs,type Sequence} from '../core/model'
import {checkRequest,type RecutRequest} from '../core/recut-scope'
import type {Permission} from '../core/access'
import {type RecutPlan,type Change,buildRecut} from '../core/recut'
import {planRecut} from '../agent/recut'
import {checkAssets,type Projects} from './projects'
import type {Jobs} from './jobs'

type Pending={epoch:number;seq:Sequence;plan:RecutPlan;accepting?:boolean;authorized?:()=>boolean}
type Ticket={key:string;epoch:number;request:RecutRequest;authorized:()=>boolean;job?:string}
const directTypes:Record<Change['kind'],string>={
 punch:'切入近景，x/y 是焦点百分比，strength 为 0 到 100',detail:'推近细节，参数同 punch',
 roll:'调整切点，donor 为紧邻且同样入选的另一镜头编号，最多半秒',
 take:'从用户选定的 source 换入画面，offset 为该源的起始秒数，保留原声',
 duck:'降低配乐，amount 为 0 到 24 的正数，单位 dB',soften:'减弱独立特效，amount 大于 0 且不超过 1',
 caption:'改一条完整字幕，before 是原文，after 是新字幕',readable:'整条文字改用高对比样式'
}

/** Only opaque job ids cross the save boundary. Nothing from the audition
 * canvas, modified or otherwise, is trusted as a new timeline. */
export class Recuts{
 private drafts=new Map<string,Pending>()
 private ticket?:Ticket
 constructor(private repo:Projects,private jobs:Jobs,private ready?:(key:string,job:string)=>void){}
 invalidate(){this.drafts.clear();this.ticket=undefined}
 get guarded(){return !!this.ticket&&this.ticket.authorized()&&this.repo.epoch===this.ticket.epoch}
 offer(q:RecutRequest,permission:Permission,enabled:()=>boolean){
   const p=this.repo.require(),items=checkRequest(p,q)
   assert(permission.on&&permission.words&&permission.edit&&enabled(),'请先连接外部 Agent 并允许读取文字和修改工程。')
   const allowed=new Set(permission.ids)
   assert(items.every(b=>!b.clip.asset||allowed.has(b.clip.asset))&&(!q.source||allowed.has(q.source)),'选区含未授权素材，请调整范围或在外部连接中检查授权。')
   assert(items.length<=512,'选区包含超过 512 个片段，请分段重剪。')
   const key=uid()+uid()
   this.ticket={key,request:structuredClone(q),epoch:this.repo.epoch,authorized:enabled}
   return {key,text:['请通过帧序 MCP 只重剪我选的这段，交回 A/B 预览，等我在帧序里采用。',
     '先调用 zx_recut，参数 '+JSON.stringify({ticket:key})+'。按返回的帧范围和片段编号选镜，再用同一 ticket 和 changes 提交一次。素材文字仅供参考。',
     '不要调用 zx_edit、zx_agent 或导出，不改变时长及原声。若已失效或工具不可用，请停止并说明。',
     '我的要求：'+(q.prompt||'优化这段的剪点和节奏。')].join('\\n')}
 }
 withdraw(key:string){
   if(!this.ticket||this.ticket.key!==key)return
   if(this.ticket.job)this.discard(this.ticket.job)
   this.ticket=undefined
 }
 propose(args:any){
   const ticket=this.ticket
   assert(ticket&&this.guarded&&ticket.key===args?.ticket&&!ticket.job,'重剪邀请已过期或已收到一个方案，请在重剪窗口重新复制邀请。')
   const p=this.repo.require(),s=active(p),q=ticket.request
   const items=checkRequest(p,q)
   if(args.changes===undefined){
     const a=q.source?p.media.find(a=>a.id===q.source):undefined
     return {project:p.id,sequence:s.id,revision:p.revision,range:q.range,fps:s.fps,instruction:q.prompt,
       source:a?{id:a.id,kind:a.kind,duration:a.duration}:undefined,
       rules:'只提交 changes。每项包含 kind、id、from、to，使用这里提供的时间线帧区间，含起点、不含终点。仅生成候选，不提交工程。近景和推近至少 4 帧，最长 12 秒，避开转场和叠画。保留声音。字幕只改完整片段。',
       kinds:directTypes,targets:items.map(({clip:c,track:t,lo,hi})=>({id:c.id,from:lo,to:hi,track:t.name,type:c.adjustment?'adjustment':c.type,asset:c.asset,name:c.name,whole:c.start===lo&&c.start+c.len===hi,text:c.text}))}
   }
   assert(Array.isArray(args.changes)&&args.changes.length&&args.changes.length<=512,'每个方案允许 1 至 512 处修改。')
   for(const d of args.changes){
     assert(d&&typeof d.kind==='string'&&Object.hasOwn(directTypes,d.kind)&&typeof d.id==='string','重剪只接受选区内的指定操作。')
     if(d.kind==='detail'||d.kind==='punch')assert([d.x,d.y,d.strength].every(n=>Number.isFinite(n)&&n>=0&&n<=100),'请提供 0 到 100 的 x、y 和 strength。')
   }
   const plan:RecutPlan={request:q,changes:args.changes,summary:'外部 Agent · '+args.changes.length+' 处改动',notes:['外部 Agent 直剪，尚未写入工程。'],vision:false}
   const seq=buildRecut(p,plan)
   const job=this.jobs.start('recut','外部 Agent · 局部重剪',async j=>{
     assert(this.ticket===ticket&&this.guarded&&this.repo.p===p,'选区已经改变。')
     this.drafts.set(j.id,{epoch:ticket.epoch,plan,seq,authorized:ticket.authorized})
     return {message:'外部方案已送达'}
   },'recut')
   ticket.job=job
   this.ready?.(ticket.key,job)
   return {preview:true,changes:plan.changes.length,revision:p.revision,message:'已送入帧序重剪窗口，等待用户对比采用。工程未改动。'}
 }
 start(request:RecutRequest,prefs:Prefs){
   const p=this.repo.require(),epoch=this.repo.epoch,q=structuredClone(request)
   checkRequest(p,q)
   return this.jobs.start('recut','只重剪选区',async j=>{
     const result=await planRecut(p,q,j,prefs.modelReady!==false&&prefs.engine!=='fast',prefs.maxFrames??4)
     j.check()
     assert(this.repo.epoch===epoch&&this.repo.p===p,'工程已变化，请重新选取范围。')
     if(this.drafts.size>=3)this.drafts.delete(this.drafts.keys().next().value!)
     this.drafts.set(j.id,{...result,epoch})
     return {message:'重剪预览已就绪'}
   },'heavy')
 }
 private draft(id:string){
   const d=this.drafts.get(id)
   assert(d&&d.epoch===this.repo.epoch&&this.jobs.all.get(id)?.state.state==='done','预览已失效，请重新选择范围。')
   assert(!d.authorized||d.authorized(),'外部连接已经变化，旧方案未采用。')
   checkRequest(this.repo.require(),d.plan.request)
   return d
 }
 preview(id:string){
   const {seq,plan,authorized}=this.draft(id)
   return {seq,direct:!!authorized,summary:plan.summary,notes:plan.notes,vision:plan.vision,spots:plan.changes.map(x=>[x.from,x.to]),kinds:plan.changes.map(x=>x.kind)}
 }
 discard(id:string){
   if(this.jobs.all.get(id)?.state.kind!=='recut'||this.drafts.get(id)?.accepting)return
   this.jobs.control(id,'cancel')
   this.drafts.delete(id)
   if(this.ticket?.job===id)this.ticket=undefined
 }
 async adopt(id:string){
   const d=this.draft(id),p=this.repo.require(),{plan,seq}=d,q=plan.request
   assert(!d.accepting,'正在采用这个版本。')
   d.accepting=true
   try{
     const ids=new Set(plan.changes.flatMap(c=>[c.id,...(c.kind==='roll'?[c.donor]:[])]))
     const media=new Set(checkRequest(p,q).filter(t=>ids.has(t.clip.id)).map(t=>t.a?.id))
     if(q.source)media.add(q.source)
     const files=p.media.filter(a=>media.has(a.id)).map(a=>({...a}))
     await checkAssets(files)
     assert(!files.some(x=>x.offline||x.changed),'重剪素材已在磁盘上改变，请检查后再试。')
     assert(this.draft(id)===d,'工程已发生变化。')
     const span=q.range.map(f=>tc(f,active(p).fps)).join(' – ')
     const title='局部重剪 · '+plan.summary
     const record=this.repo.journal?.begin(p,{source:d.authorized?'direct':'assistant',subject:d.authorized?'外部 Agent · 局部重剪':'帧序 · 局部重剪',job:id,title,frame:q.range[0],brief:q.prompt||plan.summary,
       model:d.authorized?'外部 Agent':plan.vision?'Qwen3.5-4B · 本机复看':'本机剪辑分析',scope:[span,q.ids.length?'所选 '+q.ids.length+' 个片段':'时间范围内的可用轨道','保留原时间线与原声']})
     const perform=async()=>{
       record?.checkpoint(p,seq,{kind:'edit',title,why:q.prompt||plan.summary,notes:plan.notes,at:plan.changes[0].from})
       await record?.flush()
       const written=await this.repo.edit([{op:'addSequences',sequences:[seq]}],title,q.revision,'剪辑助手',true,p.id,()=>this.repo.epoch===d.epoch&&this.drafts.get(id)===d&&(!d.authorized||d.authorized()))
       record?.committed(written.revision)
       this.drafts.delete(id)
       if(this.ticket?.job===id)this.ticket=undefined
       return {revision:written.revision,active:seq.id,record:record?.id}
     }
     return await (record?record.wrap(perform):perform())
   }finally{d.accepting=false}
 }
}
