import path from 'node:path'
import {Worker} from 'node:worker_threads'
import {spawn} from 'node:child_process'
import {promises as f} from 'node:fs'
import {assert,fpsRate,sizeLabel,type Project,type Asset,active,findClip,mediaBy,uid} from '../core/model'
import {type Program,validStage} from '../core/stage'
import {type Op} from '../core/edit'
import {Job} from './jobs'
import {cfg,log,children,abortError,makeTemp,discardTemp,publish} from './system'
import {safeFolder} from './guard'
import {probe,type Media} from './media'
import type {Projects} from './projects'
import {checkAssets} from './projects'
type StageRequest={id?:string;program:Program;start:number}
const vid='art.mov'
export async function raster(d:Program,dir:string,signal:AbortSignal,update:(f:number)=>void){
 assert(validStage(d),'动态图形参数无效，或单帧元素超过限制')
 if(signal.aborted)throw abortError()
 const {a,b}=fpsRate(d.fps)
 const args=['-hide_banner','-v','error','-nostdin','-n','-f','rawvideo','-pix_fmt','rgba','-s',d.w+'x'+d.h,'-framerate',a+'/'+b,'-i','pipe:0','-an','-threads','4','-c:v','png','-compression_level','3','-pred','sub','-pix_fmt','rgba','-fps_mode','passthrough','-video_track_timescale',String(a),vid]
 await new Promise<void>((resolve,reject)=>{
   const shared=new SharedArrayBuffer(d.w*d.h*4)
   const bytes=Buffer.from(shared)
   const worker=new Worker(path.join(__dirname,'stage-worker.js'),{workerData:{d,shared}})
   const child=spawn(cfg.ff,args,{cwd:dir,shell:false,windowsHide:true,stdio:['pipe','ignore','pipe']})
   children.add(child)
   let error:Error|undefined,stderr='',frames=0,done=false
   const close=()=>{
     if(done)return
     done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel)
     children.delete(child);void worker.terminate().catch(log)
   }
   const fail=(e:Error)=>{
     if(done||error)return
     error=e
     try{if(!child.killed)child.kill()}catch{}
   }
   const cancel=()=>fail(abortError())
   const timer=setTimeout(()=>fail(Error('动效绘制超时，请降低分辨率或粒子密度')),60000)
   signal.addEventListener('abort',cancel,{once:true})
   child.stderr.on('data',x=>stderr=(stderr+x).slice(-1100))
   child.on('error',fail)
   child.stdin.on('error',fail)
   child.on('close',code=>{
     close()
     if(error||code!==0||frames!==d.frames)reject(error||Error('透明动效写入中断 '+stderr))
     else resolve()
   })
   worker.on('error',fail)
   worker.on('exit',code=>{if(!done&&frames<d.frames)fail(Error('动效绘制线程已退出 '+code))})
   worker.on('message',m=>{
     if(done||error)return
     if(m.frame!==frames||m.length!==bytes.byteLength){fail(Error('动效绘制帧不完整'));return}
     timer.refresh()
     child.stdin.write(bytes,err=>{
       if(done||error)return
       if(err){fail(err);return}
       try{
         frames++
         update(frames)
         if(frames>=d.frames){child.stdin.end();return}
         worker.postMessage(frames)
       }catch(e){fail(e as Error)}
     })
   })
   worker.postMessage(0)
 })
 return path.join(dir,vid)
}
export async function buildVisual(projectFile:string,d:Program,signal:AbortSignal,progress:(v:number)=>void,check:()=>void){
 assert(validStage(d),'动效参数有误，请核对画布、关键帧和元素数量')
 const folder=path.join(path.dirname(projectFile),'动效素材')
 await safeFolder(folder,true)
 const disk=await f.statfs(folder)
 const bytes=Math.min(3*1024**3,d.w*d.h*d.frames*.45)+128*1024**2
 assert(disk.bavail*disk.bsize>bytes,'工程盘剩余空间不足，请为透明动效预留约 '+sizeLabel(bytes))
 const dir=await makeTemp(folder)
 const name=(d.name||'动态图形').slice(0,68)
 const file=path.join(folder,'动效 '+uid()+'.mov')
 try{
   const temp=await raster(d,dir,signal,progress)
   check()
   await publish(temp,file)
   try{
     const a=await probe(file,signal)
     assert(a.alpha&&a.w===d.w&&a.h===d.h&&Math.abs(a.duration-d.frames/d.fps)<1/d.fps,'透明通道、动效尺寸或时长复检未通过')
     a.art=structuredClone(d);a.name=name;a.tag='动效';a.notes='透明动态图形 · '+d.layers.length+' 层 · '+d.frames+' 帧'
     check();return a
   }catch(e){await f.unlink(file).catch(log);throw e}
 }finally{await discardTemp(dir)}
}
export function artOps(p:Project,a:Asset,start:number,id?:string):Op[]{
 const s=active(p)
 assert(a.art&&a.alpha,'请选择透明动效素材')
 if(id){
    const hit=findClip(s,id)
    assert(hit?.c&&mediaBy(p,hit.c.asset)?.art&&!hit.c.locked&&!hit.track.locked,'所选片段已变更或锁定')
    const c=hit.c,source=mediaBy(p,c.asset)!
    const full=!c.freeze&&c.offset===0&&Math.abs(c.len-Math.round(source.duration*s.fps/c.speed))<=1
    const changed=source.art!.frames!==a.art.frames||source.art!.fps!==a.art.fps
    if(changed&&!full)throw Error('动效已被裁切、变速或定格，请保持原始动效时长。')
    return [{op:'replace',id:c.id,asset:a.id,offset:c.offset,full:changed&&full}]
 }
 assert(Number.isInteger(start)&&start>=0&&start<1e8,'插入位置无效')
 return [{op:'newTrack',type:'video',name:'动效 · '+a.name},{op:'add',asset:a.id,start,track:'$last',len:Math.max(1,Math.round(a.art.frames*s.fps/a.art.fps)),patch:{muted:true}}]
}
export async function commitArt(repo:Projects,media:Media,p:Project,x:StageRequest,job:Job){
 const epoch=repo.epoch,d=x.program
 assert(validStage(d)&&d.layers.some(l=>!l.hidden),'请至少保留一个可见图层，并检查动效参数')
 const check=()=>{
   job.check()
   assert(repo.epoch===epoch&&repo.p===p,'工程已有新修改，未覆盖时间线，请重新应用动效')
 }
 check()
 const key=JSON.stringify(d)
 const exists=p.media.find(a=>a.art&&!a.changed&&!a.offline&&JSON.stringify(a.art)===key)
 if(exists){
   const copy={...exists};await checkAssets([copy])
   assert(!copy.changed&&!copy.offline,'动效素材离线，请先重新链接')
 }
 const a=exists||await buildVisual(repo.file,d,job.signal,n=>job.update(.95*n/d.frames,'绘制透明动效 · '+n+' / '+d.frames+' 帧'),check)
 try{
   check()
   const ops=artOps(p,a,x.start,x.id)
   if(!exists)ops.unshift({op:'import',media:[a]})
   const result=await repo.edit(ops,x.id?'修改动态图形':'添加动态图形',p.revision,'本机',true,p.id,()=>!job.signal.aborted&&repo.epoch===epoch)
   void media.ensure([a])
   return {message:'动效已写入独立透明轨道，保留 '+d.layers.length+' 层参数',clip:x.id||result.ids.at(-1),asset:a.id}
 }catch(e){if(!exists)await f.unlink(a.path).catch(log);throw e}
}

// Saved user presets contain geometry and numbers only, never media paths.
import {atomic,readJson,Serial} from './system'
const presetsLock=new Serial()
type PresetFile={id:string;value:Program;updated:number}
export function visualPresets(action:string,id?:string,value?:Program){
 return presetsLock.do(async()=>{
   const file=path.join(cfg.data,'动效预设.json')
   const data=await readJson<PresetFile[]>(file,[])
   assert(Array.isArray(data)&&data.every(t=>t&&typeof t.id==='string'&&Number.isFinite(t.updated)&&validStage(t.value)),'预设文件格式异常，未写入。请检查数据目录的动效预设文件。')
   const list=()=>data.map(({id,value:v,updated})=>({id,name:v.name,updated,layers:v.layers.length,w:v.w,h:v.h,duration:v.frames/v.fps}))
   if(action==='list')return list()
   if(action==='read'){
     const item=data.find(x=>x.id===id)
     assert(item,'预设已不存在，请重新打开动效面板')
     return item.value
   }
   if(action==='save'){
      assert(data.length<300,'最多保存 300 个本机动效预设')
      assert(value&&value.name.trim()&&validStage(value)&&JSON.stringify(value).length<1200000,'请核对动效名称和参数，单个预设须小于 120 万字符。')
      data.unshift({id:uid(),value,updated:Date.now()})
   }else{
      const i=data.findIndex(x=>x.id===id)
      assert(action==='remove'&&i>=0,'预设不存在')
      data.splice(i,1)
   }
   await atomic(file,JSON.stringify(data));return list()
 })
}
