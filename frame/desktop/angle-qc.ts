import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Asset,type Clip,type Project,type Sequence,assert,clamp,end,frameAt,mediaBy,tc} from '../core/model'
import {type VoiceSet,type Shot,cameras,voiceSheetValid,clipBound} from '../core/voice-cut'
import {type Job} from './jobs'
import {inputArgs,ingestColor} from './media'
import {atomic,shortHash,ff,log,mediaDir} from './system'

const hz=8,size=32*18
/** Only measure the ungraded input. A constant dark scene is kept unless
 * even its brightest cell is nearly black for a sustained interval. */
async function intensity(a:Asset,at:number,length:number,j:Job,progress:(v:number)=>void){
 const sample=shortHash(JSON.stringify(['cam-luma-v1',a.hash,at,length]))
 const dst=path.join(mediaDir(a.hash),'cues-'+sample+'.bin')
 const count=Math.ceil(length*hz)
 try{
    const n=(await fs.stat(dst)).size
    if(n&&Math.abs(n-count)<3)return await fs.readFile(dst)
 }catch{}
 const values=Buffer.alloc(count+10)
 let pos=0,level=0,n=0
 const filters=['fps='+hz+':start_time=0:round=up',...ingestColor(a),'scale=32:18:flags=area:out_range=pc','format=gray']
 await ff(['-filter_threads','2',...(at>0?['-ss',at.toFixed(7)]:[]),'-t',length.toFixed(7),...inputArgs(a.path,a),'-map','0:V:0','-an','-sn','-dn',
    '-vf',filters.join(','),'-pix_fmt','gray','-c:v','rawvideo','-threads','1','-f','rawvideo','pipe:1'],
    {signal:j.signal,timeout:Math.max(45000,length*2400),nice:true,chunk:data=>{
       for(const v of data){
          if(v>level)level=v
          if(++pos===size){
             assert(n<values.length,'相机亮度采样超出时长，请检查时间码。')
             values[n++]=level;level=pos=0
          }
       }
       progress(Math.min(1,n/count))
    }})
 j.check()
 if(n)await atomic(dst,values.subarray(0,n)).catch(log)
 return values.subarray(0,n)
}
type Luma={start:number;fps:number;values:Buffer}
function assess(r:Shot,m?:Luma){
 if(!m)return
 let first=-1,last=-2,n=0,run=0,dim=0,best=0,good=0
 const a=Math.round((r.from-m.start)*m.fps),b=Math.min(m.values.length,Math.round((r.to-m.start)*m.fps))
 for(let i=a;i<b;i++){
    const v=m.values[i]
    if(v<=6){
       if(first<0)first=i
       run++;last=i;dim++
       best=Math.max(best,run)
    }else run=0
    if(v>42)good++
    n++
 }
 return {n,clear:n>0&&dim===0&&good/n>.92,black:n>=3&&best>=Math.max(3,Math.round(hz*.4)),
  from:clamp(Math.floor(m.start+(first-.6)/m.fps),r.from,r.to),to:clamp(Math.ceil(m.start+(last+1.6)/m.fps),r.from,r.to)}
}
export async function reviewFeeds(p:Project,seq:Sequence,q:VoiceSet,from:number,to:number,plan:Shot[],j:Job,repair:boolean,report:(v:number,d:string)=>void){
 const notes:string[]=[]
 const profiles=new Map<Clip,Luma>()
 const angles=cameras(seq)
 const sources=angles.flatMap(t=>t.clips.filter(c=>!c.hidden&&c.start<to&&end(c)>from).map(c=>({angle:t.cam!,c})))
 const used=new Set(plan.filter(c=>c.reason!=='fixed'&&c.reason!=='remain').map(c=>clipBound(seq,c)))
 const load=async(c:Clip,update:(v:number)=>void)=>{
    if(profiles.has(c))return
    const a=mediaBy(p,c.asset)!
    const t0=Math.max(from,c.start),t1=Math.min(to,end(c))
    const at=frameAt(c,t0,seq.fps),length=Math.min(a.duration-at,(t1-t0)*c.speed/seq.fps)
    if(length<=0)return
    const values=await intensity(a,at,length,j,update)
    profiles.set(c,{start:t0,fps:hz*c.speed/seq.fps,values})
 }
 const visible=sources.filter(x=>used.has(x.c))
 for(const [i,item] of visible.entries()){
    await j.checkpoint()
    await load(item.c,v=>report(.76*(v+i)/visible.length,'抽查节目画面 · 机位 '+item.angle))
 }
 const process=[...angles].sort((a,b)=>Number(b.cam===q.wide)-Number(a.cam===q.wide))
 const cuts:Shot[]=[]
 let alerts=0,fixes=0
 const minimum=Math.max(1,Math.round(q.min*seq.fps))
 for(const [index,item] of plan.entries()){
   if(item.reason==='fixed'||item.reason==='remain'){cuts.push(item);continue}
   const scan=assess(item,profiles.get(clipBound(seq,item)!))
   if(!scan?.black){cuts.push(item);continue}
   alerts++
   await j.checkpoint()
   let lo=scan.from-item.from<minimum?item.from:scan.from
   let hi=item.to-scan.to<minimum?item.to:scan.to
   if(hi-lo<minimum){
     const gap=minimum-hi+lo
     lo-=Math.min(lo-item.from,Math.ceil(gap/2))
     hi=Math.min(item.to,Math.max(hi,lo+minimum));lo=Math.max(item.from,hi-minimum)
     if(lo-item.from<minimum)lo=item.from
     if(item.to-hi<minimum)hi=item.to
   }
   const interval=tc(lo,seq.fps)+' — '+tc(hi,seq.fps)
   let fixed=false
   if(repair)for(const track of process){
      if(track.cam===item.angle)continue
      // By default only a designated wide shot can replace a close-up.
      // Showing an unrelated speaker with the current voice is misleading.
      if(!q.wide||track.cam!==q.wide)continue
      const candidate:Shot={angle:track.cam!,reason:'rescue',from:lo,to:hi,score:0}
      const alt=clipBound(seq,candidate)
      if(!alt)continue
      await load(alt,v=>report(.76+.21*(index+v)/plan.length,'复核备机是否有可用画面'))
      if(!assess(candidate,profiles.get(alt))?.clear)continue
      if(lo>item.from)cuts.push({...item,to:lo})
      cuts.push(candidate)
      if(hi<item.to)cuts.push({...item,from:hi})
      fixes++;fixed=true
      if(alerts<=12)notes.push(interval+' · 机位 '+item.angle+' 持续近黑，已核对并切到机位 '+candidate.angle+'。')
      break
   }
   if(!fixed){
      cuts.push(item)
      if(alerts<=12)notes.push(interval+' · 机位 '+item.angle+' 有持续近黑段，未替换，请复核。')
   }
 }
 voiceSheetValid(seq,q,cuts)
 if(visible.length)notes.unshift('按原片每秒抽查 8 帧，'+(alerts?'发现 '+alerts+' 个持续近黑镜头，复核后替换 '+fixes+' 处。':'未发现持续近黑镜头。'))
 return {cuts,fixes,alerts,notes}
}
