import {spawn,type ChildProcess} from 'node:child_process'
import {type Project,type Asset,assert} from '../core/model'
import type {World} from '../core/world'
import {plateQueries,plateSize,plateSources,validateQueries,type PlateFrame,type PlateQuery} from '../core/plates'
import {frameBias} from '../core/pts'
import {checkAssets} from './projects'
import {cfg,children,abortError} from './system'
import {inputArgs,ingestColor} from './media'

/** One back-pressured video stream per 3D plate, sharing the timeline
 * renderer’s orientation, color transform and presentation timestamp rules. */
class Scan {
 private cp?:ChildProcess
 private next?:AsyncIterator<Buffer>
 private rest?:Buffer
 private last?:PlateFrame
 private nextAt=0
 private startAt=-1
 private rate=0
 private detail=''
 private stopped=false
 private index=0
 private current=-1
 constructor(readonly a:Asset,readonly edge:number){}
 private stop(){
    if(this.cp){
       this.cp.stdout?.destroy()
       if(this.cp.exitCode===null&&!this.cp.killed)this.cp.kill()
    }
    this.cp=undefined;this.next=undefined;this.rest=undefined
 }
 close(){this.stopped=true;this.stop();this.last=undefined}
 private open(q:PlateQuery,w:number,h:number){
    this.stop()
    const a=this.a
    const t=q.at
    const seek=a.kind==='video'?Math.max(0,Math.floor((t-Math.max(.24,2/(a.fps||24)))*4)/4):0
    // Extend before resampling to keep the final source frame available,
    // even when a greatly accelerated card has very few output samples.
    const vf=a.kind==='video'?['settb=AVTB','setpts=PTS-'+Math.round((t-seek)*1e6)+'-'+frameBias(a),'tpad=stop_mode=clone:stop_duration='+Math.max(1,1.1/q.rate).toFixed(6),'fps='+q.rate.toFixed(9)+':round=up:start_time=0']:[]
    vf.push(...ingestColor(a),'scale='+w+':'+h+':flags=bicubic','setsar=1','format=rgba')
    const args=['-nostdin','-v','error','-filter_threads','2',...(seek?['-ss',seek.toFixed(6)]:[]),...inputArgs(a.path,a,2),'-map','0:V:0','-an','-sn','-dn','-vf',vf.join(','),...(a.kind==='image'?['-frames:v','1']:[]),'-fps_mode','passthrough','-threads','1','-f','rawvideo','pipe:1']
    this.detail=''
    const proc=spawn(cfg.ff,args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']})
    this.cp=proc;children.add(proc)
    proc.once('close',()=>children.delete(proc))
    proc.on('error',e=>{if(this.cp===proc)this.detail=e.message})
    proc.stderr.on('data',b=>{if(this.cp===proc)this.detail=(this.detail+b.toString()).slice(-320)})
    this.next=proc.stdout[Symbol.asyncIterator]() as AsyncIterator<Buffer>
    this.index=0;this.startAt=t;this.nextAt=t;this.rate=q.rate
 }
 private async read(size:number,save:boolean){
   if(!this.next)throw abortError()
   let filled=0
   const bytes=save?Buffer.allocUnsafeSlow(size):undefined
   while(filled<size){
      if(this.stopped)throw abortError()
      if(!this.rest?.length){
         const value=await this.next.next()
         if(value.done||!value.value?.length)throw Error('三维影像帧不完整 · '+this.a.name+' '+this.detail)
         this.rest=value.value
      }
      const len=Math.min(size-filled,this.rest.length)
      if(bytes)this.rest.copy(bytes,filled,0,len)
      this.rest=this.rest.subarray(len)
      filled+=len
   }
   this.nextAt=this.startAt+(++this.index)/this.rate
   return bytes
 }
 async sample(q:PlateQuery){
    assert(!this.stopped,'三维读取已关闭')
    if(this.last&&Math.abs(q.at-this.current)<.0000005)return this.last
    const {w,h}=plateSize(this.a,q.edge)
    const jump=(q.at-this.nextAt)*q.rate,skip=Math.round(jump)
    const advance=!!this.next&&Math.abs(q.rate-this.rate)<.0000001&&skip>=0&&skip<=5&&Math.abs(jump-skip)<.00001
    if(!advance)this.open(q,w,h)
    const size=w*h*4
    const alarm=setTimeout(()=>this.close(),30000)
    try{
       for(let k=0;advance&&k<skip;k++)await this.read(size,false)
       const bytes=await this.read(size,true)
       if(!bytes||this.stopped)throw abortError()
       this.current=q.at
       this.last={id:q.id,source:q.source,w,h,bytes}
       if(this.a.kind==='image')this.stop()
       return this.last
    }finally{clearTimeout(alarm)}
 }
}

export class PlateReader{
 private cursors=new Map<string,Scan>()
 private busy=false
 private closed=false
 private known=new Map<string,PlateFrame>()
 private stop=()=>this.close()
 readonly assets:Map<string,Asset>
 constructor(public project:Project,private signal?:AbortSignal){
   this.assets=new Map(project.media.map(a=>[a.id,a]))
   signal?.addEventListener('abort',this.stop,{once:true})
 }
 close(){
   this.closed=true
   this.signal?.removeEventListener('abort',this.stop)
   for(const v of this.cursors.values())v.close()
   this.cursors.clear();this.known.clear()
 }
 async samples(rows:PlateQuery[],changed=false){
   if(this.closed||this.signal?.aborted)throw abortError()
   validateQueries(rows,this.assets)
   assert(!this.busy,'等待前一批三维影像提交')
   this.busy=true
   try{
      for(const [id,v] of this.cursors){
         const x=rows.find(q=>q.id===id)
         if(!x||x.source!==v.a.id||v.edge!==x.edge){
            this.cursors.delete(id);v.close();this.known.delete(id)
         }
      }
      const frames=await Promise.all(rows.map(async q=>{
         let reader=this.cursors.get(q.id)
         if(!reader){
             reader=new Scan(this.assets.get(q.source)!,q.edge)
             this.cursors.set(q.id,reader)
         }
         return reader.sample(q)
      }))
      if(this.closed||this.signal?.aborted)throw abortError()
      const data=changed?frames.filter(q=>this.known.get(q.id)!==q):frames
      this.known=new Map(frames.map(q=>[q.id,q]))
      return {active:rows.map(q=>q.id),data}
   }catch(e){
      this.close()
      throw e
   }finally{this.busy=false}
 }
 async verify(d:World){
    const files=plateSources(d).map(id=>{
       const asset=this.assets.get(id)
       assert(asset,'画屏来源已移除，请更换素材')
       return {...asset}
    })
    await checkAssets(files)
    assert(!files.some(q=>q.offline||q.changed),'三维画屏的来源有变化，请核对原片并重新链接')
 }
 frame(d:World,f:number){
    return this.samples(plateQueries(d,f,this.assets),true)
 }
}

// The preview window allows one frame in flight and coalesces subsequent
// gestures. Do not keep large buffers or source handles alive after closing.
let preview:PlateReader|undefined,session='',idle:NodeJS.Timeout|undefined
export function endPlates(id?:string){
 if(id!==undefined&&session!==id)return
 clearTimeout(idle);preview?.close();preview=undefined;session=''
}
export async function previewPlates(p:Project,x:{project:string;session:string;rows?:PlateQuery[]}){
 assert(x&&typeof x.session==='string'&&/^[a-z0-9_-]{1,80}$/i.test(x.session)&&p.id===x.project,'工程已切换，请重新打开三维合成')
 if(!x.rows)return endPlates(x.session)
 if(!preview||preview.project!==p||session!==x.session){
    endPlates();session=x.session;preview=new PlateReader(p)
 }
 clearTimeout(idle)
 const own=preview
 try{
   const data=await own.samples(x.rows)
   if(own!==preview)throw abortError()
   idle=setTimeout(()=>endPlates(x.session),7000);idle.unref()
   return data
 }catch(e){if(own===preview)endPlates();throw e}
}
