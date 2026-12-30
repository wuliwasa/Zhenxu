import {active,lengthOf,type Project,type Word} from '../core/model'
import {type Cue,type Flag,storyRows,mainPictures,spokenCues,orderFlags,inspected,mergeFlags,editorialFlags} from '../core/story-pass'
import {motionReview,type analyzeMotion} from '../core/motion-review'
import {voiceReview} from '../core/voice-review'
import {cutReview} from '../core/cut-review'

export type PassAccess={frames:boolean;script?:boolean}
type Motion=ReturnType<typeof analyzeMotion>
type Range=[number,number]
function addRange(items:Range[],from:number,to:number){
 if(!Number.isFinite(from+to)||to<from)return
 let i=0
 while(i<items.length&&items[i][1]<from)i++
 let j=i
 while(j<items.length&&items[j][0]<=to){
   from=Math.min(from,items[j][0]);to=Math.max(to,items[j++][1])
 }
 items.splice(i,j-i,[from,to])
}
// This records tool output, not whether a model understood an image. No raw
// images, filenames, transcript text or new permissions persist across tasks.
export class EditorialPass{
 private skim=new Map<string,Range[]>()
 private points=new Map<string,Set<number>>()
 private pages=new Map<string,Motion[]>()
 private pageCount=0
 private brief:Range[]=[]
 private script?:string
 private frames=new Set<number>()
 private revision=-1
 private audited=-1
 private cues:Cue[]=[]
 private flags:Flag[]=[]
 constructor(private prompt:string,private access:PassAccess){}
 accessible(p:Project,ids:string[]){
   const scope=new Set(ids)
   return active(p).tracks.every(t=>t.clips.every(c=>!c.asset||scope.has(c.asset)))
 }
 private get readScript(){return this.access.script&&!/不(?:要|用)?(?:看|读|按|参考)(?:工程)?剧本/.test(this.prompt)}
 private current(p:Project){
   if(p.revision!==this.revision){
     this.revision=p.revision;this.frames.clear();this.audited=-1;this.flags=[];this.cues=[]
   }
   if(this.readScript&&this.script!==p.brief){this.brief=[];this.script=p.brief}
 }
 remember(p:Project,cmd:string,args:any,out:any){
   this.current(p)
   if(cmd==='script'&&this.readScript&&typeof out?.text==='string')addRange(this.brief,out.offset,out.offset+out.text.length)
   if(!this.access.frames)return
   const source=(id:string,from:number,to:number)=>{
     if(from===to){const set=this.points.get(id)??new Set<number>();set.add(from);this.points.set(id,set);return}
     const list=this.skim.get(id)??[]
     addRange(list,from,to);this.skim.set(id,list)
   }
   if(cmd==='contact'&&out?.preview){
     if(args.asset&&Number.isFinite(out.to))source(args.asset,out.from,out.to)
     else for(const q of out.samples)source(q.asset,q.seconds,q.seconds)
   }
   if(cmd==='frame'&&out?.data){
     if(args.asset)source(args.asset,args.seconds??0,args.seconds??0)
     else this.frames.add(args.frame)
   }
   if(cmd==='screen'&&out?.preview&&out.revision===p.revision)for(const f of out.samples)this.frames.add(f)
 }
 retain(asset:string,page:Motion){
   if(!this.access.frames)return
   const list=this.pages.get(asset)||[]
   const i=list.findIndex(x=>x.from===page.from)
   if(i>=0)list[i]=page
   else if(this.pageCount<240){list.push(page);this.pageCount++}
   else return
   this.pages.set(asset,list);this.audited=-1
 }
 invalidateSpeech(){this.cues=[];this.flags=[];this.audited=-1}
 candidate(p:Project){
    const s=active(p)
    return editorialFlags(mergeFlags(cutReview(p,s).flags,voiceReview(p,s).flags),this.prompt)
 }
 assess(p:Project,words:ReadonlyMap<string,readonly Word[]>){
   this.current(p)
   const s=active(p)
   this.cues=spokenCues(s,words)
   this.flags=editorialFlags(mergeFlags(cutReview(p,s).flags,voiceReview(p,s,words).flags,
     this.readScript&&p.brief?orderFlags(p.brief,this.cues):[],
     this.pages.size?motionReview(p,s,this.pages).flags:[]),this.prompt)
   this.audited=p.revision
 }
 sheet(p:Project){
   this.current(p)
   return storyRows(active(p),this.cues,this.flags)
 }
 report(p:Project){
   this.current(p)
   const s=active(p),rows=this.sheet(p),progress=inspected(rows,this.frames)
   const pending:{asset:string;offset:number}[]=[]
   const media=new Map(p.media.map(a=>[a.id,a]))
   const used=new Set<string>()
   if(this.access.frames)for(const c of mainPictures(s)){
     const id=c.asset!,a=media.get(id)
     if(!a||a.compound||a.art||a.world||a.figure||a.layer||a.offline||a.changed)continue
     const from=a.kind==='image'?0:c.offset,until=from+(c.freeze||a.kind==='image'?0:c.len*c.speed/s.fps)
     const chunks=this.skim.get(id)
     // An exact source frame inside the chosen interval or a contact sheet
     // covering its midpoint counts. An unrelated part of a long file does not.
     const mid=Math.max(0,Math.min((from+until)/2,a.duration-.00001))
     if(chunks?.some(([l,r])=>l<=mid&&r>mid)||Array.from(this.points.get(id)||[]).some(pt=>pt>=from-.001&&(pt<until||pt===from)))continue
     const offset=a.kind==='image'?0:Math.max(0,Math.floor(mid/30)*30),key=id+'|'+offset
     if(!used.has(key)){pending.push({asset:id,offset});used.add(key)}
   }
   if(!rows.length)return {revision:p.revision,audited:p.revision===this.audited,remainingSources:0,sources:[],shown:0,total:0,spoken:0,flags:this.flags,blocking:0,next:null,ready:true}
   const scriptOffset=this.brief[0]?.[0]===0?this.brief[0][1]:0
   const more=this.readScript&&!!p.brief&&scriptOffset<p.brief.length
   const audited=p.revision===this.audited
   const common={project:p.id,sequence:s.id,revision:p.revision}
   const critical=this.flags.filter(x=>x.blocking)
   const near=this.flags.filter(x=>x.blocking||['motionRepeat','bar','split','occlusion','sync','captionMismatch','storyOrder'].includes(x.code))
   const focus=this.access.frames?near.find(x=>!this.frames.has(x.frame)||!this.frames.has(Math.max(0,x.frame-1))||!this.frames.has(Math.min(lengthOf(s)-1,x.frame+1))):undefined
   const next=more?{tool:'zx_script',args:{offset:scriptOffset}}:
    pending.length?{tool:'zx_contact',args:pending[0]}:
    !audited?{tool:'zx_audit',args:{}}:
    focus?{tool:'zx_screen',args:{...common,center:focus.frame}}:
    this.access.frames&&progress.first>=0?{tool:'zx_screen',args:{...common,overview:true,offset:progress.first}}:null
   return {revision:p.revision,audited,remainingSources:pending.length,sources:pending.slice(0,8),shown:progress.shown,total:progress.total,
    spoken:this.cues.length,flags:this.flags,blocking:critical.length,next,ready:!next&&!critical.length}
 }
 check(p:Project,reason:unknown){
   const r=this.report(p),notes:string[]=[]
   if(r.next)throw Error('整片精剪尚未复核完。请调用 '+r.next.tool+'('+JSON.stringify(r.next.args)+')，按 zx_status.review.pass.next 继续。修改后重查当前版本。')
   if(r.blocking){
     const items=r.flags.filter(f=>f.blocking).slice(0,3).map(f=>'F'+f.frame+' '+f.message).join(' ')
     if(typeof reason!=='string'||reason.trim().length<12||reason.length>1600||!r.flags.filter(f=>f.blocking).every(f=>new RegExp('F'+f.frame+'(?![0-9])','i').test(reason)))
       throw Error('需要返工。'+items+' 如确属有意设计，先看过疑点，在 keepRisk 中逐一写 F帧号 和保留理由（12–1600 字）。')
     notes.push('保留风险说明 · '+reason.trim())
   }
   notes.push('本版合成取样覆盖 '+r.shown+'/'+r.total+' 个区间。'+(r.spoken?'已对照时间线上的本地转写。':'无可用同秒转写，台词请回听。'))
   for(const f of r.flags.slice(0,12))notes.push('F'+f.frame+' · '+f.message)
   return notes
 }
}
