
import {type Project,type Sequence,type Track,type Asset,type Transcript,assert,active,clamp} from '../core/model'
import {audioKey,speakRanges,speaking,mixOf,type Activity,type Interval} from '../core/sound'
import {readJson,progressArgs,ff} from './system'
import {mediaFile,inputArgs} from './media'
import {checkAssets,type Projects} from './projects'
import {Job} from './jobs'

function join(intervals:Interval[],gap:number){
 const list:Interval[]=[]
 for(const [a,b] of intervals.sort((a,b)=>a[0]-b[0])){
   if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)continue
   const last=list.at(-1)
   if(last&&last[1]+gap>=a)last[1]=Math.max(last[1],b)
   else list.push([a,b])
 }
 return list
}
function sources(p:Project,s:Sequence,t:Track){
 const refs=new Map(p.media.filter(a=>a.audio).map(a=>[a.id,a]))
 const fields=new Map<Asset,Interval[]>()
 for(const c of t.clips){
    const a=refs.get(c.asset||'')
    if(!a||!speaking(c))continue
    const span:Interval=[Math.max(0,c.offset-.2),Math.min(a.duration,c.offset+c.len*c.speed/s.fps+.2)]
    if(!fields.has(a))fields.set(a,[])
    fields.get(a)!.push(span)
 }
 return [...fields].flatMap(([a,fields])=>join(fields,3).map(([from,to])=>({a,from,to})))
}
/** Energy detector on a designated dialogue stem, independent of speech language. */
export function fromLevels(db:number[],from:number,to:number){
 const sorted=Float32Array.from(db).sort()
 const at=(v:number)=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*v))]??-100
 const peak=at(.995),floor=at(.15)
 const limit=clamp(Math.min(peak-13,Math.max(peak-32,floor+10)),-58,-26)
 const active:Interval[]=[]
 let edge=-1
 for(let i=0;i<=db.length;i++){
   if(i<db.length&&db[i]>=limit-(edge===-1?0:3)){
      if(edge===-1)edge=i
   }else if(edge!==-1){
      if(i-edge>=3)active.push([Math.max(from,from+edge*.02-.04),Math.min(to,from+i*.02+.075)])
      edge=-1
   }
 }
 return join(active,.18)
}
async function energy(a:Asset,from:number,to:number,job:Job,progress:(v:number)=>void){
 const db:number[]=[]
 let sum=0,n=0,carry=Buffer.alloc(0)
 const read=(bytes:Buffer)=>{
   const data=carry.length?Buffer.concat([carry,bytes]):bytes
   const stop=data.length-data.length%2
   for(let i=0;i<stop;i+=2){
     const x=data.readInt16LE(i)/32768
     sum+=x*x
     if(++n===320){db.push(10*Math.log10(Math.max(1e-10,sum/n)));sum=0;n=0}
   }
   carry=Buffer.from(data.subarray(stop))
 }
 const start=Math.max(0,from-.25)
 await ff(['-ss',String(start),'-t',String(to-start),...inputArgs(a.path,a),'-map','0:a:0','-vn','-af',
   'aresample=8000:async=1:first_pts=0,atrim=start_sample='+Math.round((from-start)*8000)+',asetpts=N/SR/TB,highpass=f=115:precision=f64,lowpass=f=3400:precision=f64',
   '-ac','2','-ar','8000','-c:a','pcm_s16le','-progress','pipe:2','-f','s16le','pipe:1'],{signal:job.signal,chunk:read,errLine:progressArgs(progress,to-from),nice:true})
 if(n)db.push(10*Math.log10(Math.max(1e-10,sum/n)))
 return fromLevels(db,from,to)
}
export async function analyseDialogue(p:Project,s:Sequence,t:Track,job:Job,show:(v:number,text:string)=>void,words=true){
 assert(t.type!=='text'&&!t.locked&&mixOf(t).role==='voice','请先将未锁定的声音通道设为人声')
 const list=sources(p,s,t)
 assert(list.length>0,'这条人声轨没有可听的片段')
 const refs=[...new Set(list.map(x=>x.a))].map(a=>({...a}))
 await checkAssets(refs)
 assert(refs.every(a=>!a.offline&&!a.changed),'人声音频已变化，请先重连')
 const result:Activity[]=[]
 let prevId='',tr:Transcript|undefined
 for(const [i,{a,from,to}] of list.entries()){
    await job.checkpoint()
    const update=(v:number)=>show((v+i)/list.length,'分析人声停顿 · '+a.name+' · '+(i+1)+' / '+list.length)
    update(0)
    if(prevId!==a.id){
      tr=words?await readJson<Transcript|undefined>(mediaFile(a,'words'),undefined):undefined
      prevId=a.id
    }
    const stamps=tr?.words?.filter(x=>x&&x.s<to&&x.e>from&&x.e>x.s).map(x=>[Math.max(from,x.s-.045),Math.min(to,x.e+.07)] as Interval)
    const timing=stamps?.length?join(stamps,.18):await energy(a,from,to,job,update)
    result.push({asset:a.id,key:audioKey(a),source:stamps?.length?'words':'level',from,to,timing})
 }
 return result
}
export async function updateDialogue(repo:Projects,p:Project,track:string,job:Job,words:boolean){
 const s=active(p),t=s.tracks.find(t=>t.id===track)
 assert(t,'人声通道不存在')
 const dialogue=await analyseDialogue(p,s,t,job,(v,d)=>job.update(v*.95,d),words)
 job.check()
 const spans=speakRanges(p,{...s,tracks:[{...t,dialogue,muted:false}]})
 const duration=spans.reduce((n,[l,h])=>n+h-l,0)/s.fps
 await repo.edit([{op:'track',id:t.id,patch:{dialogue}}],'按人声分句避让',p.revision,'本机',true,p.id,()=>!job.signal.aborted)
 return {message:'共 '+spans.length+' 段触发避让，覆盖约 '+duration.toFixed(1)+' 秒'}
}
