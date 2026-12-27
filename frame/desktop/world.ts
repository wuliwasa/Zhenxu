
import path from 'node:path'
import {spawn} from 'node:child_process'
import {promises as f} from 'node:fs'
import {uid,assert,active,mediaBy,findClip,fpsRate,sizeLabel,type Project,type Asset} from '../core/model'
import {type Op} from '../core/edit'
import {type World,type Resources,type WorldResult,checkWorld} from '../core/world'
import {PlateReader} from './plate-reader'
import {filesOf,stampWorld,withOutlines} from './world-data'
import {cfg,log,abortError,makeTemp,discardTemp,publish,children} from './system'
import {safeFolder} from './guard'
import {type Projects} from './projects'
import {probe,type Media} from './media'
import type {Job} from './jobs'

export async function renderWorld(dir:string,d:World,models:Resources,signal:AbortSignal,update:(n:number)=>void,plates?:PlateReader){
 if(signal.aborted)throw abortError()
 const {BrowserWindow,MessageChannelMain}=require('electron') as typeof import('electron')
 const page=path.join(__dirname,'world.html')
 const {a,b}=fpsRate(d.fps)
 const file=path.join(dir,'world.mov')
 const args=['-hide_banner','-loglevel','error','-nostdin','-n','-f','image2pipe','-framerate',a+'/'+b,'-c:v','png','-i','pipe:0','-an','-c:v','copy','-video_track_timescale',String(a),'world.mov']
 const win=new BrowserWindow({show:false,width:64,height:64,skipTaskbar:true,focusable:false,backgroundColor:'#000000',webPreferences:{nodeIntegration:false,sandbox:true,contextIsolation:true,backgroundThrottling:false,devTools:false,webSecurity:true,preload:path.join(__dirname,'world-preload.js')}})
 const wc=win.webContents
 const {port1:port,port2}=new MessageChannelMain()
 try{
   wc.setWindowOpenHandler(()=>({action:'deny'}))
   wc.on('will-navigate',e=>e.preventDefault())
   wc.on('will-attach-webview',e=>e.preventDefault())
   wc.on('preload-error',(_,p,e)=>log('三维合成载入失败',e))
   wc.on('console-message',(e:any)=>{if(e.level==='error')log('三维合成',e.message?.slice(0,600))})
   const result=await new Promise<WorldResult>((resolve,reject)=>{
      const process=spawn(cfg.ff,args,{cwd:dir,windowsHide:true,shell:false,stdio:['pipe','ignore','pipe']})
      children.add(process)
      let error:Error|undefined,stderr='',done=false,index=0,busy=false,metrics:WorldResult|undefined
      const fail=(e:Error)=>{
        if(done||error)return
        error=e
        try{if(!process.killed)process.kill()}catch{}
      }
      const cancel=()=>fail(abortError())
      const timer=setTimeout(()=>fail(Error('三维渲染等待超时，请检查显卡、贴图和模型复杂度')),90000)
      signal.addEventListener('abort',cancel,{once:true})
      process.once('error',fail)
      process.stdin.on('error',fail)
      process.stderr.on('data',line=>{stderr=(stderr+line).slice(-1100)})
      process.once('close',code=>{
         done=true;children.delete(process)
         clearTimeout(timer);signal.removeEventListener('abort',cancel)
         if(error||!metrics||code!==0||index!==d.frames)reject(error||Error('未完整写入三维画面 '+stderr))
         else resolve(metrics)
      })
      wc.once('render-process-gone',()=>fail(Error('三维渲染进程已中断')))
      win.once('closed',()=>fail(Error('三维渲染窗口意外关闭')))
      const send=async(frame:number)=>{
         try{
            const surfaces=await plates?.frame(d,frame)
            if(!error&&!done)port.postMessage(frame?{frame,surfaces}:{world:d,models,frame:0,surfaces})
         }catch(e){fail(e as Error)}
      }
      port.on('message',({data:m})=>{
        if(done||error)return
        try{
           if(m?.error)throw Error(String(m.error).slice(0,450))
           assert(!busy&&index===m.frame&&m.payload instanceof ArrayBuffer&&m.payload.byteLength>32&&m.payload.byteLength<=d.w*d.h*5+1048576,'三维渲染返回的图像不完整')
           const bytes=Buffer.from(m.payload)
           assert(bytes.readUInt32BE(0)===0x89504e47&&bytes.readUInt32BE(16)===d.w&&bytes.readUInt32BE(20)===d.h&&bytes[24]===8&&bytes[25]===6,'请检查显卡输出，未获取完整的 RGBA 画面')
           timer.refresh();busy=true
           process.stdin.write(bytes,err=>{
              if(error||done)return
              if(err){fail(err);return}
              try{
                 busy=false;index++;update(index)
                 if(index===d.frames){metrics=m.result;process.stdin.end()}
                 else void send(index)
              }catch(e){fail(e as Error)}
           })
        }catch(e){fail(e as Error)}
      })
      port.start()
      void win.loadFile(page).then(()=>{
          if(done||error)return
          wc.postMessage('world',null,[port2])
          void send(0)
      }).catch(fail)
   })
   return {file,result}
 }finally{
   port.close()
   if(!win.isDestroyed())win.destroy()
 }
}
export async function buildWorld(projectFile:string,scene:World,library:Resources,signal:AbortSignal,progress:(n:number)=>void,check:()=>void,p?:Project){
 const d=await withOutlines(scene),models=filesOf(d,library)
 assert(d.nodes.some(q=>q.kind!=='empty'&&!q.off),'请至少保留一个可见物体或文字')
 const folder=path.join(path.dirname(projectFile),'三维素材')
 await safeFolder(folder,true)
 const disk=await f.statfs(folder)
 const bytes=Math.min(12*1024**3,d.w*d.h*d.frames*.6)+128*1024**2+[...models.values()].reduce((n,v)=>n+v.byteLength,0)
 assert(disk.bavail*disk.bsize>bytes,'工程盘剩余空间不足，建议为三维合成预留 '+sizeLabel(bytes))
 check()
 const dir=await makeTemp(folder)
 const file=path.join(folder,'三维 '+uid()+'.mov')
 try{
   const images=d.nodes.some(q=>q.plate)
   if(images)assert(p,'三维影像需要当前工程')
   const plates=images&&p?new PlateReader(p,signal):undefined
   const {file:temp,result}=await (async()=>{
      try{
         await plates?.verify(d)
         const result=await renderWorld(dir,d,models,signal,progress,plates)
         await plates?.verify(d)
         return result
      }finally{plates?.close()}
   })()
   check()
   const stamps=await stampWorld(temp,d,models)
   check()
   await publish(temp,file)
   try{
      const a=await probe(file,signal)
      assert(a.alpha&&!a.audio&&a.w===d.w&&a.h===d.h&&Math.abs(a.duration-d.frames/d.fps)<1/d.fps,'透明通道、三维画布或时长复检未通过')
      a.world={world:d,models:stamps}
      a.name=d.name.slice(0,84);a.tag='三维';a.notes='三维合成 · '+d.nodes.length+' 个节点 · '+d.frames+' 帧 · '+d.lights.length+' 盏灯'
      check();return {asset:a,result}
   }catch(e){await f.unlink(file).catch(log);throw e}
 }finally{await discardTemp(dir)}
}
export function worldOps(p:Project,a:Asset,start:number,id?:string):Op[]{
 const s=active(p),d=a.world?.world
 assert(d&&a.alpha,'请使用三维合成素材')
 if(id){
    const hit=findClip(s,id)
    const old=hit&&mediaBy(p,hit.c.asset)?.world?.world
    assert(hit&&old&&!hit.c.locked&&!hit.track.locked,'三维片段已变更或锁定')
    const c=hit.c
    const full=!c.freeze&&c.offset===0&&Math.abs(c.len-Math.round(old.frames*s.fps/old.fps/c.speed))<=1
    const changed=old.fps!==d.fps||old.frames!==d.frames
    assert(!changed||full,'片段已裁切、定格，请保持三维时长或另建图层')
    return [{op:'replace',id:c.id,asset:a.id,offset:c.offset,full:changed}]
 }
 assert(Number.isInteger(start)&&start>=0&&start<1e8,'三维合成插入位置有误')
 return [{op:'newTrack',type:'video',name:'三维 · '+a.name.slice(0,50)},{op:'add',asset:a.id,track:'$last',start,len:Math.max(1,Math.round(d.frames*s.fps/d.fps)),patch:{muted:true}}]
}
export type Studio3DRequest={id?:string;scene:World;start:number;models:[string,Uint8Array][]}
export async function commitWorld(repo:Projects,media:Media,p:Project,x:Studio3DRequest,j:Job){
 const epoch=repo.epoch,d=x.scene
 checkWorld(d)
 const check=()=>{
    j.check()
    assert(repo.p===p&&repo.epoch===epoch,'工程已有新修改，为避免覆盖，请重新应用三维合成')
 }
 check()
 const {asset:a,result}=await buildWorld(repo.file,d,new Map(x.models),j.signal,n=>j.update(.95*n/d.frames,'合成三维画面 · '+n+' / '+d.frames+' 帧'),check,p)
 try{
    check()
    const visible=result.checks.some(q=>q.coverage>0)
    j.say('抽检 '+result.checks.length+' 帧 · '+result.triangles.toLocaleString()+' 三角面 · '+(result.ms/1000).toFixed(2)+' 秒')
    const ops=worldOps(p,a,x.start,x.id)
    ops.unshift({op:'import',media:[a]})
    const transaction=await repo.edit(ops,x.id?'修改三维合成':'添加三维合成',p.revision,'本机',true,p.id,()=>!j.signal.aborted&&repo.epoch===epoch)
    void media.ensure([a])
    return {message:'三维合成已写入时间线 · '+d.nodes.length+' 个节点'+(visible?'':'，抽检时未见主体，请核对相机和关键帧'),clip:x.id||transaction.ids.at(-1),asset:a.id,review:result}
 }catch(e){await f.unlink(a.path).catch(log);throw e}
}
