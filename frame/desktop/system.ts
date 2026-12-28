
import fs from 'node:fs'
import {promises as f} from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawn, ChildProcess} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {uid,usableName} from '../core/model'
export const cfg={root:'',tools:'',media:'',ff:'',probe:'',speech:'',infer:'',vision:'',data:'',cache:'',projects:'',tmp:'',inferMode:'auto' as 'auto'|'vulkan'|'cpu',hardware:true,autoProxy:true,gpuOK:undefined as undefined|boolean}
export function init(root:string,tools:string){
  const media=fs.existsSync(path.join(tools,'ffmpeg.exe'))?tools:path.join(tools,'media',fs.readdirSync(path.join(tools,'media')).find(x=>x.startsWith('ffmpeg-'))||'','bin')
  Object.assign(cfg,{root,tools,media,ff:path.join(media,'ffmpeg.exe'),probe:path.join(media,'ffprobe.exe'),speech:path.join(tools,'speech'),
    infer:path.join(tools,'infer'),vision:path.join(tools,'vision'),data:path.join(root,'数据'),cache:path.join(root,'缓存'),projects:path.join(root,'工程'),tmp:path.join(root,'缓存','临时')})
  for (const dir of [cfg.data,cfg.cache,cfg.projects,cfg.tmp])fs.mkdirSync(dir,{recursive:true})
  process.env.ZX_MODEL_HOME=path.join(cfg.data,'模型')
}
export const shortHash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,24)
export const mediaDir=(key:string)=>{if(!/^[a-f0-9]{12,64}$/.test(key))throw Error('无效素材标识');return path.join(cfg.cache,'媒体',key)}
export const exists=(s:string)=>f.access(s).then(()=>true,()=>false)
export const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))
export const abortError=()=>new Error('操作已取消')
export function log(...parts:any[]){
  const line=parts.map(x=>x instanceof Error?x.stack:String(x)).join(' ').slice(0,4000)
  if(cfg.data)fs.appendFile(path.join(cfg.data,'运行日志.txt'),new Date().toISOString()+' '+line+'\n',()=>{})
}
export function reportError(e:unknown){return String((e as any)?.message||e||'操作未完成').replace(/^Error invoking remote method '[^']+': (Error: )?/,'').slice(-1700)}
export function localPath(file:string){
  if(typeof file!=='string'||file.includes('\0')||!path.isAbsolute(file)||!(/^[A-Za-z]:[\\/]/.test(file))||file.slice(2).includes(':'))throw Error('请选择本地磁盘上的文件')
  return path.normalize(file)
}
export const isWithin=(parent:string,file:string)=>{const rel=path.relative(parent,file);return rel!==''&&!rel.startsWith('..')&&!path.isAbsolute(rel)}
export async function atomic(file:string,data:string|Buffer,check?:()=>Promise<void>){
  const dir=path.dirname(file);await f.mkdir(dir,{recursive:true})
  const tmp=path.join(dir,'.zx-'+randomUUID()+'.tmp')
  try{
    const fd=await f.open(tmp,'wx')
    try{await fd.writeFile(data);await fd.sync()}finally{await fd.close()}
    for(let i=0;;i++){
      if(check)await check()
      try{await f.rename(tmp,file);break}catch(e){if(i>=5)throw e;await sleep(35*(1+i))}
    }
  }finally{await f.unlink(tmp).catch(()=>{})}
}
export async function readJson<T>(file:string,fallback:T):Promise<T>{try{return JSON.parse(await f.readFile(file,'utf8'))}catch{return fallback}}
export async function uniquePath(dir:string,name:string,extension=''){
  const base=usableName(name)
  for(let i=0;i<10000;i++){
    const file=path.join(dir,base+(i?' ('+(i+1)+')':'')+extension)
    if(!await exists(file))return file
  }
  throw Error('同名文件过多，请指定不同名称')
}
export async function publish(src:string,dest:string){
  // Never replace an existing delivery, even when a parallel job selected the same name.
  try{await f.link(src,dest)}catch(e:any){if(e.code==='EEXIST')throw Error('文件已存在，请使用新名称');await f.copyFile(src,dest,fs.constants.COPYFILE_EXCL)}
  await f.unlink(src).catch(()=>{})
}
export async function makeTemp(parent=cfg.tmp){
  await f.mkdir(parent,{recursive:true});return f.mkdtemp(path.join(parent,'.zx-job-'))
}
export async function discardTemp(p:string){
  if(!/^\.zx-job-[\w-]{6}$/.test(path.basename(p)))throw Error('无效临时路径')
  await f.rm(p,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(log)
}
import {type Writable} from 'node:stream'
type Supply=(dest:Writable,signal:AbortSignal)=>Promise<void>
// Private, non-serializable file descriptor. No path, argv token or project
// string can turn into a producer. Each retry creates a new stream.
class MediaPipe{constructor(public readonly send:Supply){}}
export const pipeInput=(send:Supply)=>new MediaPipe(send) as unknown as string
type ExecOptions={supply?:Supply;sink?:Writable;outputSize?:number;timeout?:number;signal?:AbortSignal;cwd?:string;max?:number;line?:(v:string)=>void;errLine?:(v:string)=>void;chunk?:(v:Buffer)=>void;consume?:(data:Buffer)=>Promise<void>;nice?:boolean;env?:NodeJS.ProcessEnv;input?:string|Buffer;quiet?:boolean}
export const children=new Set<ChildProcess>()
export function stopAll(){for(const cp of children)try{cp.kill()}catch{}}
export function lines(callback:(s:string)=>void){
  const decoder=new TextDecoder()
  let partial=''
  return (d?:Buffer)=>{
    partial+=decoder.decode(d,{stream:!!d})
    const arr=partial.split(/[\r\n]+/)
    partial=d?arr.pop()||'':''
    for(const x of arr)if(x)callback(x)
  }
}
export function run(bin:string,args:string[],o:ExecOptions={}):Promise<{stdout:Buffer;stderr:string}>{
  return new Promise((resolve,reject)=>{
    if(o.signal?.aborted){reject(abortError());return}
    const inputs:Supply[]=[]
    const argv=args.map(key=>{
      if(typeof key==='string')return key
      const fd=key as unknown
      if(!(fd instanceof MediaPipe)||bin!==cfg.ff)throw Error('子任务参数无效')
      return 'pipe:'+(2+inputs.push(fd.send))
    })
    const source=new AbortController()
    // On Windows, pass a duplicate of the downstream video handle directly
    // to the producer. No JavaScript callbacks or copies per 64 KiB of pixels.
    // Release only the parent's copy. Leaving it open would prevent EOF.
    const direct=process.platform==='win32'&&process.env.ZX_BUFFER_PIPE!=='1'&&!!o.sink
    const cp=spawn(bin,argv,{windowsHide:true,stdio:['pipe',direct?o.sink!:'pipe','pipe',...inputs.map(()=>'pipe' as const)],cwd:o.cwd,env:o.env||process.env,shell:false})
    if(direct)o.sink!.destroy()
    children.add(cp)
    let reason='',total=0,stderr='',err:Error|undefined
    const out:Buffer[]=[]
    const kill=()=>{if(!source.signal.aborted)source.abort();if(!cp.killed)cp.kill()}
    const timer=setTimeout(()=>{reason='任务耗时过长，已停止';kill()},o.timeout??6*3600_000)
    o.signal?.addEventListener('abort',kill,{once:true})
    const incoming:Promise<void>[]=[]
    const failed=(error:unknown)=>{
      if(!source.signal.aborted){err=error instanceof Error?error:Error(String(error));kill()}
    }
    const supply=(send:Supply,slot:number)=>{
      const dest=cp.stdio[slot] as Writable
      if(!dest){failed(Error('无法创建渲染管道'));return}
      dest.on('error',()=>{})
      incoming.push(Promise.resolve().then(()=>send(dest,source.signal)).catch(failed).finally(()=>{if(!dest.destroyed&&!dest.writableEnded)dest.end()}))
    }
    if(o.supply)supply(o.supply,0)
    else {cp.stdin!.on('error',()=>{});cp.stdin!.end(o.input)}
    inputs.forEach((item,i)=>supply(item,i+3))
    if(incoming.length)cp.once('exit',code=>{if(code!==0)source.abort()})
    if(o.nice&&cp.pid){try{os.setPriority(cp.pid,os.constants.priority.PRIORITY_BELOW_NORMAL)}catch{}}
    const onLine=o.line&&lines(o.line)
    const onErr=lines(v=>{stderr=(stderr+'\n'+v).slice(-12000);o.errLine?.(v)})
    // Async consumer with back-pressure. Never buffer an entire long mix in memory.
    // A decoder can finish writing before its process exits. In a cascade,
    // its consumer may close normally as soon as it reads the final frame.
    // Acknowledge the writes and verify the byte count independently of close order.
    const draining=o.sink&&!direct?(async()=>{
      const sink=o.sink!,max=o.outputSize
      for await(const buf of cp.stdout!){
        if(source.signal.aborted)throw abortError()
        if(sink.destroyed)throw Error('下游渲染管道已提前关闭')
        total+=buf.length
        if(max!=null&&total>max)throw Error('渲染管道返回多余的画面')
        await new Promise<void>((ok,fail)=>sink.write(buf,(e?:Error|null)=>e?fail(e):ok()))
      }
      if(max!=null&&total!==max)throw Error('渲染管道画面不完整，收到 '+total+' / '+max+' 字节')
    })().catch(failed):o.consume?(async()=>{
      try{for await(const d of cp.stdout!)await o.consume!(d)}
      catch(error){err=error as Error;kill()}
    })():null
    if(!draining&&!direct)cp.stdout!.on('data',(d:Buffer)=>{
      try{
        if(onLine)onLine(d)
        if(o.chunk)o.chunk(d)
        else if(!onLine){total+=d.length;if(total>(o.max||32*1024*1024)){reason='子任务数据超过限制';kill()}else out.push(d)}
      }catch(e){err=e as Error;kill()}
    })
    cp.stderr!.on('data',(d:Buffer)=>{try{onErr(d)}catch(e){err=e as Error;kill()}})
    cp.on('error',e=>{err=e})
    cp.on('close',async code=>{
      if(code!==0)source.abort()
      if(draining)await draining
      if(incoming.length)await Promise.all(incoming)
      try{onLine?.();onErr()}catch(e){err=e as Error}
      clearTimeout(timer);children.delete(cp);o.signal?.removeEventListener('abort',kill)
      if(o.signal?.aborted){reject(abortError());return}
      if(err||reason||code!==0){
        const info=stderr.replace(/^DEVICE [^\r\n]*$/gm,'').trim().slice(-1600)
        const msg=reason||(err&&info&&/premature close|epipe|econnreset/i.test(err.message)?info:err?.message)||info||path.basename(bin)+' 返回 '+code
        if(process.env.ZX_LIGHT_LOG)console.error(path.basename(bin),code,err,info)
        if(!o.quiet)log('子任务',path.basename(bin),msg)
        reject(Error(msg));return
      }
      resolve({stdout:Buffer.concat(out),stderr})
    })
  })
}
export function ff(args:string[],o:ExecOptions={}){
  return run(cfg.ff,['-hide_banner','-nostdin','-loglevel','error','-nostats','-y',...args],o)
}
export function progressArgs(fn:(v:number)=>void,duration:number){
  return (v:string)=>{if(v.startsWith('out_time_us=')){const us=Number(v.split('=')[1]);if(Number.isFinite(us))fn(Math.min(1,Math.max(0,us/1e6/duration)))}}
}
let testing:Promise<boolean>|undefined
export async function gpu(){
  if(!cfg.hardware)return false
  if(cfg.gpuOK!=null)return cfg.gpuOK
  if(!testing)testing=ff(['-f','lavfi','-i','color=black:s=320x192:d=0.1','-frames:v','1','-c:v','h264_nvenc','-f','null','-'],{timeout:12000,quiet:true}).then(()=>true,()=>false).then(ok=>cfg.gpuOK=ok)
  return testing
}
export class Serial {
  private tail=Promise.resolve()
  pending=0
  idle(){return this.tail}
  do<T>(action:()=>Promise<T>){
    this.pending++
    const item=this.tail.then(action,action)
    const done=()=>{this.pending--}
    this.tail=item.then(done,done)
    return item
  }
}
export const dirSize=async(dir:string)=>{
  let bytes=0
  for(const ent of await f.readdir(dir,{withFileTypes:true}).catch(()=>[])){
    const item=path.join(dir,ent.name)
    if(ent.isSymbolicLink())continue
    if(ent.isDirectory())bytes+=await dirSize(item)
    else bytes+=(await f.stat(item).catch(()=>({size:0}))).size
  }
  return bytes
}
