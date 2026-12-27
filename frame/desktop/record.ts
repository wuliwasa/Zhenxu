import {active,assert,uid,lengthOf,seqClone,sorted,type Sequence,type Project,type Asset,type Clip,type Track} from '../core/model'
import {type Op,validate} from '../core/edit'
import {type BeginOptions,type RunDetail,type PointOptions,type VisualTrack,type ReviewStep,type RunState,type EditFrame,
 frameSpot,clipSpot,changeSpot,describeOp,opSpot,recLabel,journalRoutes} from '../core/journal'
import {changes} from '../agent/changes'

export const MAX_RAW=196*1024**2
type Bond=Pick<Asset,'id'|'hash'|'size'|'sample'|'packedSHA'|'kind'>
type Layout={base:number;layers:number[][];refs:number[];looks:number[]}
export type Recording={schema:1;detail:RunDetail;pool:string[];frames:Layout[]}
type Scene={s:Sequence;refs:Bond[];luts:Project['luts']}
const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b)
const normal=(s:string)=>s.replace(/\s+/g,' ').trim()
const unique=(notes:string[],limit=70)=>Array.from(new Set(notes.map(v=>recLabel(v,550)).filter(Boolean))).slice(-limit)
export function readScene(r:Recording,i:number):Scene{
 const layout=r.frames[i]
 assert(layout&&Number.isSafeInteger(i)&&i>=0&&Array.isArray(layout.layers)&&layout.layers.length<=128,'无效的回放位置')
 let remaining=MAX_RAW
 const ref=<T,>(n:number):T=>{
   const v=r.pool[n]
   assert(Number.isInteger(n)&&n>=0&&typeof v==='string'&&(remaining-=v.length)>0,'回放内容不完整')
   return JSON.parse(v)
 }
 const s=ref<Sequence>(layout.base)
 s.tracks=layout.layers.map(l=>{
   assert(Array.isArray(l)&&l.length>0&&l.length<=250001,'回放轨道不完整')
   const t=ref<Track>(l[0]);t.clips=sorted(l.slice(1).map(idx=>ref<Clip>(idx)))
   return t
 })
 const refs=layout.refs.map(k=>ref<Bond>(k))
 const luts=Object.fromEntries(layout.looks.map(k=>ref<[string,unknown]>(k))) as Project['luts']
 return {s,refs,luts}
}
function comparable(c:Clip){return JSON.stringify({...c,id:undefined,group:undefined})}
export function describeFrame(r:Recording,i:number):{frame:EditFrame;data:Scene}{
 const step=r.detail.steps[i],data=readScene(r,i),{s}=data,idx=step.previous
 const prev=idx>=0&&idx<i?readScene(r,idx).s:undefined
 const difference=prev?changes(prev,s,i,step.title):undefined
 const positions=(difference?.rows||[]).map(row=>({f:frameSpot(s,row.start),label:row.check.actual}))
 const compare=new Map(prev?.tracks.flatMap(t=>t.clips.map(c=>[c.id,c] as const)))
 const tracks:VisualTrack[]=s.tracks.map((t,ti)=>{
   const old=prev?.tracks.find(x=>x.id===t.id)??prev?.tracks[ti+prev.tracks.length-s.tracks.length]
   const properties=(q:Track)=>({...q,id:undefined,clips:undefined})
   const changed=!!prev&&(!old||!same(properties(t),properties(old)))
   return {changed,type:t.type,name:t.name,off:!!(t.hidden||t.muted&&t.type==='audio'),clips:t.clips.map((c,ci)=>{
     const a=compare.get(c.id)||(old?.type===t.type?old.clips[ci]:undefined)
     return {id:c.id,start:c.start,len:c.len,label:recLabel(c.text||c.name,120),changed:!!prev&&(!a||comparable(c)!==comparable(a)),muted:!!(c.hidden||c.muted&&c.type==='audio')}
   })}
 })
 return {frame:{tracks,positions,before:idx,changes:difference?.changed?difference.notes.map(n=>recLabel(n,600)):[],count:difference?.changed||0},data}
}
export function matches(a:Asset,b:Bond){
 return a.size===b.size&&a.kind===b.kind&&(
   a.hash===b.hash&&!(a.sample&&b.sample&&a.sample!==b.sample)||
   !!a.packedSHA&&a.packedSHA===b.packedSHA||
   !!a.sample&&a.sample===b.sample&&!(a.packedSHA&&b.packedSHA&&a.packedSHA!==b.packedSHA))
}
/** Rebind only exact matches in an explicitly requested copy of the project.
 * Never copy a media path, and never alias a replacement to the old source. */
export function moveRecording(r:Recording,from:Project,to:Project){
 assert(r.detail.card.project===from.id,'剪辑回放不属于源工程')
 const before=new Map(from.media.map(a=>[a.id,a])),after=new Map(to.media.map(a=>[a.id,a]))
 const pointers=new Set(r.frames.flatMap(frame=>frame.refs))
 for(const key of pointers){
   assert(Number.isSafeInteger(key)&&key>=0&&key<r.pool.length,'回放引用无效')
   const b=JSON.parse(r.pool[key]) as Bond
   const prev=before.get(b.id),a=after.get(b.id)
   if(prev&&a&&matches(prev,b)&&prev.size===a.size&&prev.kind===a.kind&&(!prev.sample||prev.sample===a.sample)){
      r.pool[key]=JSON.stringify({id:a.id,hash:a.hash,kind:a.kind,size:a.size,sample:a.sample,packedSHA:a.packedSHA})
   }
 }
 r.detail.origin??=recLabel(from.name,100)
 r.detail.card.project=to.id
}
/** Never accept a path, media descriptor or import from a recording.
 * Reuse only original media that the current project can already read. */
export function bindScene(p:Project,data:Scene,restore=false){
 const s=seqClone(data.s,data.s.name)
 const media=new Map(p.media.map(a=>[a.id,a]))
 const used=new Set<Asset>()
 const refs=new Map(data.refs.map(b=>[b.id,b]))
 const luts:Project['luts']={}
 const remap=new Map<string,string>()
 const colours=new Map<string,string>()
 for(const track of s.tracks)for(const c of track.clips){
   if(c.asset){
     const b=refs.get(c.asset)
     assert(b,'缺少原片的回放索引')
     let a=media.get(b.id)
     if(!a||!matches(a,b))a=p.media.find(x=>!x.offline&&!x.changed&&matches(x,b))
     assert(a&&!a.offline&&!a.changed,'原片不在当前工程或已变更。重新连接同一份素材后再试。')
     used.add(a);remap.set(c.asset,a.id);c.asset=a.id
   }
   const key=c.grade?.lut
   if(key){
     assert(data.luts&&Object.hasOwn(data.luts,key)&&/^[a-zA-Z0-9_-]{1,70}$/.test(key),'回放调色表不完整')
     if(!colours.has(key)){
        const id=same(p.luts?.[key],data.luts[key])?key:uid()
        colours.set(key,id)
        if(id!==key)luts[id]=data.luts[key]
     }
     c.grade!.lut=colours.get(key)!
   }
 }
 for(const m of s.marks)if(m.source&&remap.has(m.source.asset))m.source.asset=remap.get(m.source.asset)!
 const project=validate({...p,luts:{...p.luts,...luts},active:s.id,sequences:[...p.sequences,s]})
 if(restore)assert(project.sequences.length>p.sequences.length,'回放版本无效')
 return {s,project,assets:[...used],luts}
}
export class TimelineRecord{
 readonly record:Recording
 private dictionary=new Map<string,number>()
 // Only append-only edits can safely reuse a preceding object's serialized
 // content. In-place changes and ripple operations explicitly break the chain.
 private appended?:WeakMap<Clip,number>
 private heads=new Map<number,number>()
 private size=0
 private lastId=''
 private checkFrame=0
 constructor(p:Project,b:BeginOptions){
   const start=Date.now(),id=uid()
   const subject=recLabel(b.subject||journalRoutes[b.source],90)
   this.record={schema:1,pool:[],frames:[],detail:{card:{id,project:p.id,session:b.session||id,source:b.source,subject,start,end:start,count:0,state:'running',
     before:p.revision,model:b.model?recLabel(b.model,120):undefined,turns:0,title:recLabel(normal(b.title),180)||'剪辑记录',job:b.job},
     brief:recLabel(b.brief||b.title,6500),steps:[],requests:[],scope:unique(b.scope||[],32),log:[]}}
   this.take(p,active(p),{kind:'start',title:'开始前',revision:p.revision,at:b.frame})
 }
 get detail(){return this.record.detail}
 get card(){return this.detail.card}
 get id(){return this.card.id}
 private intern(x:unknown){
   const key=JSON.stringify(x),prior=this.dictionary.get(key)
   if(prior!==undefined)return prior
   this.size+=Buffer.byteLength(key)
   assert(this.size<MAX_RAW,'单次剪辑记录过大，请分批提交')
   const i=this.record.pool.push(key)-1
   this.dictionary.set(key,i);return i
 }
 log(text:string){
   const rows=this.detail.log,clean=recLabel(text,720)
   if(!clean||rows.at(-1)?.text===clean)return
   rows.push({time:Date.now(),text:clean})
   if(rows.length>2000)rows.splice(1,1)
 }
 take(p:Project,s:Sequence,opt:PointOptions,append=false){
   if(!append)this.appended=undefined
   else this.appended??=new WeakMap()
   const {tracks,...head}=s,branch=opt.branch??0
   const refs=new Set<string>(),looks=new Set<string>()
   let clips=0
   const layers=tracks.map(t=>{
     const {clips:list,...info}=t
     clips+=list.length
     return [this.intern(info),...list.map(c=>{
       if(c.asset)refs.add(c.asset)
       if(c.grade?.lut)looks.add(c.grade.lut)
       if(!this.appended)return this.intern(c)
       const match=this.appended.get(c)
       if(match!==undefined)return match
       const key=this.intern(c);this.appended.set(c,key);return key
     })]
   })
   const data:Layout={base:this.intern(head),layers,refs:[],looks:[]}
   for(const a of p.media)if(refs.has(a.id)){
      data.refs.push(this.intern({id:a.id,hash:a.hash,kind:a.kind,size:a.size,sample:a.sample,packedSHA:a.packedSHA}))
   }
   for(const key of looks)if(p.luts?.[key])data.looks.push(this.intern([key,p.luts[key]]))
   const steps=this.detail.steps
   const previous=opt.previous??this.heads.get(branch)??(steps.length?0:-1)
   if(opt.onlyChanged&&previous>=0&&same(data,this.record.frames[previous]))return previous
   assert(steps.length<4096,'一次任务包含过多剪辑步骤，请分批处理')
   const i=steps.length
   const former=previous>=0?steps[previous]:undefined
   const at=opt.at??(former&&same(data,this.record.frames[previous])?former.frame:changeSpot(s,previous>=0?readScene(this.record,previous).s:undefined))
   const item:ReviewStep={kind:opt.kind,title:recLabel(normal(opt.title),200),time:Date.now(),why:recLabel(opt.why,1100),revision:opt.revision,
     frame:frameSpot(s,at),frames:lengthOf(s),fps:s.fps,w:s.w,h:s.h,clips,tracks:tracks.length,name:recLabel(s.name,200),previous,branch,notes:unique(opt.notes||[])}
   this.record.frames.push(data);steps.push(item);this.heads.set(branch,i)
   this.card.count=steps.length;this.card.end=item.time
   return i
 }
 /** Observe after the actual engine operation, including its generated IDs. */
 op(p:Project,cmd:Op,last:string,index:number){
   const s=active(p),prev=this.detail.steps.at(-1)!
   const added=cmd.op==='text'||cmd.op==='add'||cmd.op==='accent'||cmd.op==='adjustment'
   const label=describeOp(s,added?{...cmd,id:last}:cmd,this.lastId)
   const at=opSpot(s,added?{...cmd,id:last}:cmd,this.lastId)??(cmd.op==='delete'?this.checkFrame:undefined)
   const index0=this.take(p,s,{kind:this.card.state==='preview'?'draft':'edit',title:label,at,why:cmd.reason||this.detail.brief},added&&(!cmd.mode||cmd.mode==='overlay')&&!cmd.pairWithLast)
   if(index===0&&prev.kind==='start')prev.frame=frameSpot(readScene(this.record,0).s,this.detail.steps[index0].frame)
   this.lastId=last
 }
 anticipate(p:Project,cmd:Op){
    this.checkFrame=opSpot(active(p),cmd,this.lastId)??0
 }
 seal(state:RunState,revision?:number,error?:string){
   Object.assign(this.card,{state,end:Date.now(),after:revision??this.card.after,error:error?recLabel(error,360):undefined,turns:this.detail.requests.length})
 }
}
