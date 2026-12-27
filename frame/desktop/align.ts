import {type Project,active,assert,clamp} from '../core/model'
import {type AlignItem,alignItems,type SourceSet,type AlignResult,type SyncLine} from '../core/align'
import {type Anchor,Envelope,overview,detail,alignment} from '../core/correlation'
import {type Job} from './jobs'
import {checkAssets} from './projects'
import {processTask} from './tracking'
import {inputArgs} from './media'
import {ff,progressArgs,reportError} from './system'
async function pcm(x:AlignItem,start:number,seconds:number,j:Job,push:(b:Buffer)=>void,prog?:(f:number)=>void){
 const offset=x.c.offset+start
 await ff([...(offset>0?['-ss',offset.toFixed(7)]:[]),...inputArgs(x.a.path),'-map','0:a:0','-vn','-t',seconds.toFixed(7),'-ac','1','-af','highpass=f=75,aresample=8000','-ar','8000','-c:a','pcm_s16le','-f','s16le','-progress','pipe:2','pipe:1'],{
  nice:true,signal:j.signal,errLine:prog?progressArgs(prog,seconds):undefined,chunk:push
 })
}
async function energy(x:AlignItem,j:Job,pct:(n:number)=>void){
 const events=new Envelope()
 await pcm(x,0,x.duration,j,buf=>events.append(buf),pct)
 return events.finish()
}
async function small(x:AlignItem,start:number,length:number,j:Job){
 const list:Buffer[]=[]
 await pcm(x,start,length,j,b=>list.push(b))
 const buf=Buffer.concat(list)
 return new Int16Array(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength))
}
async function solve(base:AlignItem,target:AlignItem,a:Float32Array,b:Float32Array,j:Job){
 const rough=await processTask<ReturnType<typeof overview>>({mode:'sync',a,b},j.signal)
 const start=Math.max(0,-rough.delta),stop=Math.min(base.duration-rough.delta,target.duration)
 const length=stop-start
 const anchors:Anchor[]=[]
 if(rough.score>.13&&length>.7){
  const span=Math.min(7,length-.1)
  const points=length>35?[.06,.5,.94]:length>18?[.23,.76]:[.5]
  for(const pos of points){
   j.check()
   const t=Math.max(start,start+(length-span)*pos)
   const ra=Math.max(0,t+rough.delta),rb=t
   const [u,v]=await Promise.all([small(base,ra,span,j),small(target,rb,span,j)])
   const radius=clamp(length*.0018,.1,.6)
   if(u.length<2000||v.length<2000)continue
   const fine=await processTask<ReturnType<typeof detail>>({mode:'syncDetail',a:u,b:v,max:radius},j.signal)
   anchors.push({t:t+span/2,delta:ra-rb+fine.delta,score:fine.score,alternate:fine.alternate,inverted:fine.inverted})
  }
 }
 return alignment(rough,anchors)
}
export async function measureAlignment(p:Project,input:SourceSet,reference:string,j:Job,update=(pct:number,detail:string)=>j.update(pct,detail)):Promise<AlignResult>{
 const items=alignItems(p,input),base=items.find(it=>it.id===reference)
 if(!base)throw Error('请选择参考声音')
 const assets=items.map(x=>({...x.a}))
 await checkAssets(assets)
 assert(assets.every(a=>!a.offline&&!a.changed),'原片已变动，请先重新链接')
 const label=(i:number)=>'读取同期声  '+i+' / '+items.length
 const a=await energy(base,j,k=>update(k/items.length,label(1)))
 const lines:SyncLine[]=[]
 let i=1,good=0
 for(const x of items){
   j.check()
   const row={id:x.id,name:x.c.name,duration:x.duration}
   if(x===base){lines.push({...row,mode:'参考录音',delta:0,score:1,distinct:1,seconds:x.duration,good:true,slope:0,inverted:false,anchors:0});continue}
   try{
     const b=await energy(x,j,k=>update((i+k*.8)/items.length,label(i+1)))
     update((i+.83)/items.length,'校对波形与录制偏差  '+i+' / '+(items.length-1))
     const analysis=await solve(base,x,a,b,j)
     if(analysis.good)good++
     lines.push({...row,...analysis})
   }catch(e){
     j.check()
     lines.push({...row,mode:'未能对齐',delta:0,score:0,distinct:0,seconds:0,good:false,slope:0,inverted:false,anchors:0,error:reportError(e).slice(0,240)})
   }
   i++
 }
 j.check()
 return {input,reference,lines,project:p.id,sequence:p.active,revision:p.revision,message:'波形匹配 '+good+' / '+(items.length-1)+' 路'}
}
