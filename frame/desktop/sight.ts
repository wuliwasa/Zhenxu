import {needPack} from './model-packs'
import {frameBias} from '../core/pts'
import os from 'node:os'
import path from 'node:path'
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {assert,type Asset,type Clip,type Sequence} from '../core/model'
import {type FaceSample,type Box} from '../core/sight'
import {type Job} from './jobs'
import {inputArgs,mediaFile,ingestColor} from './media'
import {cfg,ff,children,lines,exists,shortHash,abortError} from './system'

/** Per-job, local-only boxes. No embeddings, photos or analysis sidecars. */
export class Sight{
 private pipe?:ChildProcessWithoutNullStreams
 private stopped=false
 private cache=new Map<string,FaceSample[]>()
 private resolve?:(faces:Box[][])=>void
 private reject?:(err:Error)=>void
 private kill=()=>this.close()
 constructor(private j:Pick<Job,'signal'|'check'>){
   j.signal.addEventListener('abort',this.kill,{once:true})
 }
 close(){
   if(this.stopped)return
   this.stopped=true;this.cache.clear()
   this.j.signal.removeEventListener('abort',this.kill)
   const p=this.pipe
   this.pipe=undefined
   if(p&&!p.killed&&p.exitCode==null)try{p.kill()}catch{}
   this.reject?.(this.j.signal.aborted?abortError():Error('本机人脸位置检测已停止'))
 }
 private worker(){
   needPack('faces')
   if(this.pipe)return this.pipe
   if(this.stopped)throw Error('本机人脸位置检测已停止')
   this.j.check()
   const p=spawn(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8',path.join(cfg.speech,'sight.py')],{windowsHide:true,shell:false,stdio:'pipe'})
   children.add(p);this.pipe=p
   if(p.pid)try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL)}catch{}
   const stop=(e:Error)=>{this.reject?.(e);this.close()}
   let err=''
   p.on('error',stop);p.stdin.on('error',stop)
   p.stderr.on('data',lines(v=>{err=(err+' '+v).slice(-1000)}))
   p.stdout.on('data',lines(str=>{
     try{const data=JSON.parse(str);if(!Array.isArray(data))throw Error('检测结果无效');this.resolve?.(data)}catch(e){stop(e as Error)}
   }))
   p.once('close',()=>{children.delete(p);if(!this.stopped)stop(Error('人脸位置检测中断 '+err))})
   return p
 }
 private predict(w:number,h:number,count:number,bytes:Buffer){
    assert(!this.resolve&&bytes.length===w*h*count*3,'检测输入图像不完整')
    const p=this.worker()
    const header=Buffer.alloc(8)
    header.writeUInt16LE(w);header.writeUInt16LE(h,2);header.writeUInt32LE(count,4)
    return new Promise<Box[][]>((resolve,reject)=>{
       const timer=setTimeout(()=>{this.close()},90000)
       const done=()=>{clearTimeout(timer);this.resolve=undefined;this.reject=undefined}
       this.resolve=data=>{done();if(data.length!==count)reject(Error('检测帧数不一致'));else resolve(data)}
       this.reject=e=>{done();reject(e)}
       p.stdin.cork();p.stdin.write(header);p.stdin.write(bytes);p.stdin.uncork()
    })
 }
 async inspect(s:Sequence,c:Clip,a:Asset,max=120,frequency=3,detail?:{width:number;progress:(n:number)=>void}):Promise<FaceSample[]>{
   this.j.check()
   if(this.stopped)throw Error('检测会话已失效')
   const u=c.crop,mw=a.w*(1-u.l-u.r),mh=a.h*(1-u.t-u.b)
   const factor=Math.min((detail?.width||448)/Math.max(mw,mh),1.6)
   const w=Math.max(16,Math.round(mw*factor)),h=Math.max(16,Math.round(mh*factor))
   const step=Math.max(1,Math.round(s.fps/frequency),Math.ceil(c.len/max)),frames:number[]=[]
   for(let i=0;i<c.len;i+=step){frames.push(i);if(a.kind==='image'||c.freeze)break}
   const tail=a.kind==='video'&&!c.freeze&&frames.at(-1)!<c.len-1
   if(tail)frames.push(c.len-1)
   const id=shortHash(JSON.stringify([a.hash,s.fps,c.len,c.freeze,c.offset,c.speed,c.crop,step,w,h]))
   if(this.cache.has(id))return this.cache.get(id)!
   const samples:FaceSample[]=[]
   const src=await exists(mediaFile(a,'proxy'))?mediaFile(a,'proxy'):a.path
   const batch=Math.max(8,Math.floor(30*1024*1024/(w*h*3)))
   for(let base=0;base<frames.length;){
      this.j.check()
      const offsets=frames.slice(base,tail&&base<frames.length-1?Math.min(frames.length-1,base+batch):base+batch)
      base+=offsets.length
      const at=c.offset+offsets[0]/s.fps*c.speed
      const seek=Math.floor(Math.max(0,at-.25)*4)/4
      const rate=s.fps/(step*c.speed)
      const vf=a.kind==='image'?[]:['settb=AVTB','setpts=PTS-'+Math.round((at-seek)*1e6)+'-'+(frameBias(a)),'fps='+rate.toFixed(9)+':round=up:start_time=0','tpad=stop_mode=clone:stop_duration='+Math.max(1,3/rate).toFixed(6)]
      vf.push(...ingestColor(a,src===a.path))
      if(u.t||u.b||u.r||u.l)vf.push('crop=iw*'+(1-u.l-u.r)+':ih*'+(1-u.t-u.b)+':iw*'+u.l+':ih*'+u.t)
      vf.push('scale='+w+':'+h+':flags=area','format=bgr24')
      const {stdout}=await ff([...(seek?['-ss',seek.toFixed(6)]:[]),...inputArgs(src,src===a.path?a:undefined),'-map','0:V:0','-an','-vf',vf.join(','),'-frames:v',String(offsets.length),'-threads','1','-f','rawvideo','pipe:1'],{signal:this.j.signal,nice:true,max:offsets.length*w*h*3,timeout:120000})
      const results=await this.predict(w,h,offsets.length,stdout)
      detail?.progress(base/frames.length)
      for(const [i,f] of offsets.entries())samples.push({f,boxes:results[i]})
   }
   if(this.cache.size>256)this.cache.delete(this.cache.keys().next().value!)
   this.cache.set(id,samples)
   return samples
 }
}
