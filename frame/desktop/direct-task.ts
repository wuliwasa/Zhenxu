import {EditorialPass,type PassAccess} from './editorial-pass'
import {active,assert,type Project,type Word} from '../core/model'
import {directReview,direction,isSong,pictureEnd,pictureReview,usableSong} from '../core/direct-review'
import {scorePlan,checkScore,type Score} from '../core/scoring'
import type {MusicLibrary} from './music'

/** Lifetime is one pasted task on the active bridge. Does not grant filesystem access. */
export class DirectTask{
 readonly goal:ReturnType<typeof direction>
 private seen=new Set<string>()
 private screened=-1
 private audited=-1
 readonly pass?:EditorialPass
 constructor(private prompt:string,readonly library?:MusicLibrary,music=true,access?:PassAccess){
   this.goal=direction(prompt,music)
   if(access&&this.goal.cut==='refine')this.pass=new EditorialPass(prompt,access)
   if(this.goal.music==='off')this.library=undefined
 }
 observe(cmd:string,revision:number,args:any,out:any){
   if(cmd==='contact'&&out?.preview)for(const x of out.samples)this.seen.add(x.asset)
   if(cmd==='frame'&&args.asset&&out?.data)this.seen.add(args.asset)
   if(cmd==='screen'&&out?.preview)this.screened=revision
   if(cmd==='audit'&&out?.review)this.audited=revision
 }
 review(p:Project,selected:Set<string>,simulate=false){
   const report=directReview(p,this.goal,selected,this.library?.count)
   const pass=simulate?undefined:this.pass?.report(p)
   return {...report,pass,...(simulate&&this.pass?{candidate:this.pass.candidate(p)}:{}),inspected:this.seen.size,screened:!simulate&&this.screened===p.revision,audited:pass?.audited??(!simulate&&this.audited===p.revision)}
 }
 verify(p:Project,ids:Set<string>,reason:unknown,frames:boolean,keepRisk?:unknown){
   const r=this.review(p,ids),notes:string[]=[]
   const blocked=[]
   if(r.assembly){
     const shown=!frames||(r.screened&&pictureReview(p,active(p)).assets.every(id=>this.seen.has(id)))
     if(!shown||!r.audited||typeof reason!=='string'||reason.trim().length<8||reason.length>300){
       blocked.push('疑似整段顺拼，请按 zx_audit.review 重选镜头。确有必要保留整段时，'+(frames?'用 zx_contact 取样各主画面原片、zx_screen 回看当前版本，':'')+'用 zx_audit 复审后传 keepWhole 写明具体叙事理由（8 至 300 字）。')
     }else notes.push('整段保留原因 · '+reason.trim())
   }
   if(r.music.missing)blocked.push(r.music.count||r.music.library?'未检测到有效配乐。用 zx_music 选曲，单独提交 zx_edit 的 ops=[{"op":"score"}] 后复查。':'要求了配乐，但曲库与工程都没有可用音乐。请拖入音乐文件夹，或改为只保留原声后重新复制任务。')
   assert(!blocked.length,blocked.join(' '))
   if(this.pass)notes.push(...this.pass.check(p,keepRisk))
   if(r.music.placed){
     const titles=new Set(r.music.clips.map(c=>p.media.find(a=>a.id===c.asset)?.name).filter(Boolean))
     notes.push('配乐轨 · '+[...titles].join('、')+'，覆盖 '+(r.music.frames/active(p).fps).toFixed(1)+' 秒。请回听混音。')
   }else if(this.goal.music!=='off')notes.push('没有可用配乐，本版未加音乐。')
   if(r.replays.length)notes.push('相邻原片时间重叠，请核查帧 '+r.replays.map(x=>x.frame).join('、'))
   return notes
 }
 list(p:Project,ids:Set<string>,args:any){
   const {offset=0,limit=24,query=''}=args
   assert(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=60&&typeof query==='string'&&query.length<=100,'查询用 query，分页 offset 从 0 起，每页 1 至 60 首')
   if(this.goal.music==='off')return {total:0,items:[],next:null,guide:'本次任务不自动添加音乐。'}
   const s=active(p)
   const project=p.media.filter(a=>ids.has(a.id)&&isSong(a)&&a.name.toLowerCase().includes(query.toLowerCase()))
     .map(a=>({asset:a.id,title:a.name,seconds:a.duration}))
   const library=this.library?.browse(this.prompt,query,pictureEnd(s)/s.fps)||[]
   const total=project.length+library.length
   const items=[...project.slice(offset,offset+limit),...library.slice(Math.max(0,offset-project.length),Math.max(0,offset+limit-project.length))
     .map(x=>({musicId:x.id,title:x.title,seconds:x.seconds}))]
   return {total,items,next:offset+limit<total?offset+limit:null,
    guide:total?'曲名仅供选曲。先剪画面，单独预演和提交 ops=[{"op":"score"}] 默认本集配乐优先。指定 asset 或 musicId 选曲，start/end 为时间线帧，offset 为原曲秒数，db 默认 -18。支持分段，勿叠放。':'没有匹配曲目。可拖入音乐文件夹，再查 zx_music。'}
 }
 async score(p:Project,ids:Set<string>,x:Score,words?:ReadonlyMap<string,readonly Word[]>){
   checkScore(x)
   assert(this.goal.music!=='off','本次不自动配乐，请按原声要求剪辑')
   const s=active(p)
   let a=p.media.find(item=>ids.has(item.id)&&(x.asset?item.id===x.asset&&usableSong(item):isSong(item)))
   if(x.asset)assert(a,'请用已授权的本集音频素材编号')
   if(x.musicId||!a){
     assert(this.library,'请在已授权的工程配乐中选择')
     const track=x.musicId?await this.library.source(x.musicId):await this.library.best(this.prompt,pictureEnd(s)/s.fps)
     const exists=p.media.find(item=>item.path.toLowerCase()===track.path.toLowerCase())
     assert(!exists||ids.has(exists.id),'该配乐未包含在本次素材内')
     a=track
   }
   const plan=scorePlan(p,a,x,words)
   return {ops:plan.ops,summary:plan.summary,added:!ids.has(plan.asset)?plan.asset:undefined}
 }
}
