
import {promises as fs} from 'node:fs'
import type {FileHandle} from 'node:fs/promises'
import path from 'node:path'
import {type Track,type Clip,end,assert} from '../core/model'
import {SpatialProcessor} from '../core/spatial'
import {mixOf,speakRanges} from '../core/sound'
import {type RenderPlan,graph} from './graph'
import {hasRack} from '../core/rack'
import {processTask} from './tracking'
import {masterFx,channelFx} from './mixing'
import {ff,progressArgs} from './system'
import {Job} from './jobs'

const config={count:24,chars:19500}
type Bus={track:Track;batches:Clip[][]}
/** Partition by clip, never by presentation time. Even an overlap spanning batches is only decoded once. */
export function audioBuses(plan:RenderPlan,lo:number,hi:number,limits=config){
 const sources=new Map(plan.p.media.filter(a=>a.audio).map(a=>[a.id,a.path.length+144]))
 const buses:Bus[]=[]
 let inputs=0,length=0
 for(const t of [...plan.seq.tracks].reverse()){
    if(t.muted||t.db<=-60||t.type==='text'||plan.stemId&&plan.stemId!==t.id)continue
    const clips=t.clips.filter(c=>!c.muted&&!c.freeze&&c.start<hi&&end(c)>lo&&sources.has(c.asset!)).sort((a,b)=>a.start-b.start)
    if(!clips.length)continue
    const batches:Clip[][]=[]
    let group:Clip[]=[],chars=0
    for(const c of clips){
      const cost=sources.get(c.asset!)!
      if(group.length&&(group.length>=limits.count||cost+chars>limits.chars)){batches.push(group);group=[];chars=0}
      group.push(c);chars+=cost
      length+=cost;inputs++
    }
    if(group.length)batches.push(group)
    buses.push({track:t,batches})
 }
 return {buses,many:buses.some(x=>hasRack(x.track.rack))||inputs>limits.count||length>limits.chars}
}

const rawInput=(file:string,surround=false)=>['-f','f32le','-ar','48000','-ac',surround?'6':'2',...(surround?['-channel_layout','5.1']:[]),'-i',file]
const rawOut=['-c:a','pcm_f32le','-f','f32le','-progress','pipe:2','pipe:1']
const bytes=8 // 2 x 32-bit IEEE float
/** Accumulator stored in the job folder. Memory stays bounded by IO block size.
 * Per-source floats are intentionally not clipped before the final limiter. */
class Sum {
 length=0
 constructor(readonly fd:FileHandle){}
 sink(firstSample:number,route?:SpatialProcessor){
   const stride=route?24:bytes
   let cursor=firstSample*stride,carry=Buffer.alloc(0)
   return {push:async(buf:Buffer)=>{
      const data=carry.length?Buffer.concat([carry,buf]):buf
      const ready=data.length-(data.length%bytes)
      carry=Buffer.from(data.subarray(ready))
      if(!ready)return
      let out=data.subarray(0,ready)
      if(route){
        if(out.byteOffset%4!==0)out=Buffer.from(out)
        const six=Buffer.allocUnsafe(ready*3)
        route.process(new Float32Array(out.buffer,out.byteOffset,ready/4),new Float32Array(six.buffer,six.byteOffset,six.length/4))
        out=six
      }
      const size=out.length
      if(cursor<this.length){
         const n=Math.min(size,this.length-cursor)
         const prior=Buffer.alloc(n)
         let read=0
         while(read<n){
           const r=await this.fd.read(prior,read,n-read,cursor+read)
           assert(r.bytesRead>0,'混音暂存区读取中断')
           read+=r.bytesRead
         }
         if(out.byteOffset%4!==0)out=Buffer.from(out)
         const a=new Float32Array(prior.buffer,prior.byteOffset,n/4),b=new Float32Array(out.buffer,out.byteOffset,n/4)
         for(let i=0;i<a.length;i++)b[i]+=a[i]
      }
      for(let wrote=0;wrote<size;){
        const r=await this.fd.write(out,wrote,size-wrote,cursor+wrote)
        assert(r.bytesWritten>0,'混音暂存区写入中断')
        wrote+=r.bytesWritten
      }
      cursor+=size;this.length=Math.max(cursor,this.length)
   },verify:(samples:number)=>assert(!carry.length&&cursor===stride*(firstSample+samples),'混音采样数与时间线不符，请检查音频流')}
 }
}
export async function audioPass(plan:RenderPlan,buses:Bus[],many:boolean,lo:number,hi:number,dir:string,job:Job,show:(ratio:number,detail:string)=>void,trimTo=lo){
 const s=plan.seq,frames=hi-lo,sr=(frame:number)=>Math.round(frame/s.fps*48000)
 const samples=sr(hi)-sr(lo)
 const source={...plan,audio:true,video:false}
 const opts={signal:job.signal,cwd:dir,nice:true}
 const target='continuous.wav'
 const wav=['-c:a','pcm_f32le','-rf64','auto','-progress','pipe:1',target]
 const surround=!!plan.surround,stride=surround?24:bytes
 if(!many&&!surround){
    const args=await graph(source,lo,hi,dir,'audio')
    await ff([...args,...wav],{...opts,line:progressArgs(v=>show(v,'连续混音 · 降噪与总线处理'),frames/s.fps)})
    return target
 }
 const needed=samples*(stride*2+(buses.some(b=>b.batches.length>1||hasRack(b.track.rack))?bytes:0))
 const info=await fs.statfs(dir).catch(()=>null)
 if(info&&info.bavail*info.bsize<needed+24*1024*1024)throw Error('连续混音需要约 '+Math.ceil(needed/1024/1024)+' MB 可用空间，请更换导出目录')
 const pathTo=(file:string)=>path.join(dir,file)
 const ranges=speakRanges(plan.p,s)
 const total=buses.reduce((x,b)=>x+b.batches.length+(hasRack(b.track.rack)?2:b.batches.length>1?1:0),1)
 let step=0
 const master='master.f32',bus='channel.f32',sum=new Sum(await fs.open(pathTo(master),'wx+'))
 const write=async(acc:Sum,start:number,stop:number,args:string[],label:string,track?:Track)=>{
    const sink=acc.sink(sr(start)-sr(lo),surround&&acc===sum?new SpatialProcessor(track?.spatial,s.fps,sr(start)):undefined)
    const update=(v:number)=>show((step+v)/total,label+' · '+(step+1)+' / '+total)
    update(0)
    await ff([...args,...rawOut],{...opts,consume:sink.push,errLine:progressArgs(update,(stop-start)/s.fps)})
    sink.verify(sr(stop)-sr(start));step++
 }
 try{
   for(const {track:t,batches} of buses){
     await job.checkpoint()
     const dry=batches.length>1||hasRack(t.rack)
     const acc=dry?new Sum(await fs.open(pathTo(bus),'wx+')):sum
     try{
       for(const clips of batches){
         await job.checkpoint()
         const part={...source,seq:{...s,tracks:[{...t,clips}]},dry,busOnly:true}
         const start=dry?Math.max(lo,clips[0].start):lo,stop=dry?Math.min(hi,Math.max(...clips.map(end))):hi
         const args=await graph({...part,ranges},start,stop,dir,'bus')
         await write(acc,start,stop,args,t.name+(dry?' · 合成片段':' · 处理音轨'),t)
       }
       if(dry)await acc.fd.truncate(samples*bytes)
     }finally{if(dry)await acc.fd.close()}
     if(dry){
       if(hasRack(t.rack)){
          await job.checkpoint()
          const status=(v:number)=>show((step+v)/total,t.name+' · 音频效果链')
          status(0)
          const inserted=await processTask<{peak:number;samples:number}>({mode:'inserts',file:pathTo(bus),rack:t.rack},job.signal,status)
          assert(inserted.samples===samples,'音频效果链输出时长异常')
          step++
       }
       const script='continuous.ffgraph'
       const effects=channelFx(s,t,mixOf(t),ranges,lo,hi)
       await fs.writeFile(pathTo(script),'[0:a]aformat=sample_fmts=fltp:channel_layouts=stereo,'+[...effects,masterFx(s,samples,true)].join(',')+'[out]')
       await write(sum,lo,hi,[...rawInput(bus),'-/filter_complex',script,'-map','[out]'],t.name+' · 处理整轨',t)
       await fs.unlink(pathTo(bus))
     }
   }
   await sum.fd.truncate(samples*stride)
 }finally{await sum.fd.close()}
 job.check()
 const skipped=sr(trimTo)-sr(lo)
 const final=masterFx(s,samples,false,surround,plan.foldDown)+(skipped>0?',atrim=start_sample='+skipped+',asetpts=N/SR/TB':'')
 await ff([...rawInput(master,surround),'-af',final,...wav],{...opts,line:progressArgs(v=>show((step+v)/total,'连续混音 · 总线限幅'),frames/s.fps)})
 await fs.unlink(pathTo(master))
 return target
}
