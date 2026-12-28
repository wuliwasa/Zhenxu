import {needPack} from './model-packs'
import {frameBias} from '../core/pts'
import path from 'node:path'
import {soundSeek} from './audio-seek'
import {promises as f} from 'node:fs'
import {spawn} from 'node:child_process'
import {pipeline} from 'node:stream/promises'
import os from 'node:os'
import {isDeepStrictEqual} from 'node:util'
import {type Project,type Clip,type Asset,active,fpsRate,assert,clamp,sizeLabel,findClip,mediaBy} from '../core/model'
import {type Portrait,type PortraitOptions,maskSize,portraitPlan} from '../core/portrait'
import {type WeakSpot,checkedFrames,captionWarnings,subjectScratch,selectionBytes,treatmentTitle,type Treatment,type FrameSeed,sourceAudioBytes,seedTime,validSeed,hasSeed,changeSeed} from '../core/subject'
import {cfg,children,makeTemp,discardTemp,publish,uniquePath,ff,run,lines,abortError,progressArgs,log} from './system'
import {probe,inputArgs,ingestColor,proxy,type Media} from './media'
import {checkAssets,type Projects} from './projects'
import type {Job} from './jobs'
type Work=Pick<Job,'signal'|'check'|'update'>
type Stats={average:number;maximum:number;found:number;frame:number;weak?:WeakSpot[];stage?:'read'|'seed'|'back';position?:number;reference?:number}
const fmt=(v:number)=>v.toFixed(9)
export function sourceArgs(a:Asset,o:Pick<Portrait,'first'|'fps'|'count'>,audio=false){
 const rate=fpsRate(o.fps),fps=rate.a+'/'+rate.b
 const seek=Math.floor(Math.max(0,o.first-.18)*4)/4,pre=o.first-seek
 const duration=o.count/o.fps
 const aligned=audio&&a.audio?a.streams?.map((_,i)=>soundSeek(a,seek,i)).find(x=>x.initial.length):undefined
 const input=[...(aligned?aligned.args:[...(seek?['-ss',fmt(seek)]:[]),'-t',fmt(duration+pre+1)]),...inputArgs(a.path,a)]
 const vf=['settb=AVTB','setpts=PTS-'+Math.round(pre*1e6)+'-'+(frameBias(a)),'fps='+fps+':round=up:start_time=0','tpad=stop_mode=clone:stop_duration='+fmt(Math.max(1,duration)),'trim=end_frame='+o.count,'setpts=N',...ingestColor(a)]
 return {fps,input,vf,pre,duration}
}
// Backpressure spans decoder, inference and encoder. No unbounded in-memory frame array.
async function inferOnce(dir:string,a:Asset,o:Portrait,j:Work){
 j.check()
 const {w,h}=maskSize(a,o)
 const {fps,input,vf}=sourceArgs(a,o)
 const params=JSON.stringify({w,h,count:o.count,margin:o.margin,invert:o.invert,smooth:o.smooth})
 const head=['-hide_banner','-v','error','-nostdin','-nostats']
 const decoder=[...head,...input,'-map','0:V:0','-an','-vf',[...vf,`scale=${w}:${h}:flags=bicubic`,'format=rgb24'].join(','),'-threads','2','-pix_fmt','rgb24','-fps_mode','passthrough','-f','rawvideo','pipe:1']
 const subject=o.subject
 if(subject)await f.writeFile(path.join(dir,'seed.json'),JSON.stringify({...JSON.parse(params),feather:o.feather,mode:subject.mode,keys:checkedFrames(o).map(k=>k.automatic&&k.activeRange?{...k,lo:Math.min(k.f,Math.round((k.activeRange[0]-o.first)*o.fps)),hi:Math.max(k.f+1,Math.round((k.activeRange[1]-o.first)*o.fps))}:k)}),{flag:'wx'})
 const network=['-I','-B','-X','utf8',path.join(cfg.speech,subject?'subject.py':'portrait.py'),subject?'run':params]
 const encoder=[...head,'-f','rawvideo','-pix_fmt','gray','-s',w+'x'+h,'-framerate',fps,'-i','pipe:0','-an','-pix_fmt','gray','-c:v','ffv1','-threads','3','-level','3','-g','1','-fps_mode','passthrough','mask.nut']
 return pump(dir,o,j,decoder,network,encoder)
}
function findGap(o:Portrait,weak:WeakSpot[]){
 const keys=checkedFrames(o)
 if(keys.length>=240)return
 const ranges:{f:number;end:number}[]=[]
 for(const r of weak){
   if(!['cut','lost'].includes(r.reason))continue
   const prev=ranges.at(-1)
   if(prev&&prev.end===r.f)prev.end=r.end
   else ranges.push({f:r.f,end:r.end})
 }
 const good=keys.filter(k=>!k.empty&&!k.strokes.length&&!k.automatic)
 if(!good.length)return
 for(const {f,end} of ranges.sort((a,b)=>(b.end-b.f)-(a.end-a.f))){
    const len=end-f
    if(len<3||keys.some(k=>k.f>=f&&k.f<end)||keys.findLast(k=>k.f<f)?.empty)continue
    const ref=good.reduce((k,v)=>Math.abs(v.f-f)<Math.abs(k.f-f)?v:k)
    if(keys.some(k=>k.empty&&k.f>=Math.min(f,ref.f)&&k.f<=Math.max(end-1,ref.f)))continue
    const frames=[...new Set([.53,.2,.8,.06,.95,0,1].map(t=>f+Math.round(t*(len-1))))]
    return {ref:ref.f,frames,f,end}
 }
}
function costs(weak:WeakSpot[]){
 return weak.reduce((n,r)=>n+(r.end-r.f)*(r.reason==='unstable'||r.reason==='weak'?.5:1),0)
}
async function searchAgain(dir:string,a:Asset,o:Portrait,j:Work,gap:{ref:number;frames:number[]}){
 const {w,h}=maskSize(a,o),{ref,frames}=gap
 const config={w,h,frames,invert:o.invert}
 async function raw(f:number){
   j.check()
   const {input,vf}=sourceArgs(a,{...o,first:seedTime(o,f),count:1})
   const {stdout}=await ff([...input,'-map','0:V:0','-an','-vf',[...vf,'scale='+w+':'+h+':flags=bicubic','format=rgb24'].join(','),'-frames:v','1','-threads','2','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{nice:true,signal:j.signal,max:w*h*3+16,timeout:40000})
   assert(stdout.length===w*h*3,'没有取到找回目标所需的画面')
   return stdout
 }
 const first=await raw(ref)
 const mask=await ff(['-ss',fmt(Math.max(0,(ref-.2)/o.fps)),'-i','mask.nut','-map','0:v:0','-frames:v','1','-threads','1','-f','rawvideo','-pix_fmt','gray','pipe:1'],{nice:true,signal:j.signal,cwd:dir,max:w*h+64,timeout:40000})
 if(mask.stdout.length!==w*h)return
 const inputs=[first,mask.stdout]
 for(let i=0;i<frames.length;i+=2)inputs.push(...await Promise.all(frames.slice(i,i+2).map(f=>raw(f))))
 const result=await run(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8',path.join(cfg.speech,'subject.py'),'recover',JSON.stringify(config)],{input:Buffer.concat(inputs),signal:j.signal,nice:true,timeout:80000,max:64000})
 const k:FrameSeed|null=JSON.parse(result.stdout.toString('utf8'))
 if(!k||!frames.includes(k.f))return
 const {f:frame,...rest}=k
 const key={...rest,time:seedTime(o,frame)}
 if(!validSeed(key)||!hasSeed(key)||!key.automatic)return
 return {frame,key}
}
export async function infer(dir:string,a:Asset,o:Portrait,j:Work){
 needPack('cutout')
 let best=await inferOnce(dir,a,o,j)
 if(!o.subject?.recover||!best.weak?.length)return best
 const rounds=o.subject.recover
 for(let n=1;n<=rounds;n++){
   const gap=findGap(o,best.weak||[])
   if(!gap)break
   const temp=await makeTemp(dir)
   try{
     j.check()
     j.update(.63,'复核缺失区间 · 第 '+n+' 轮查找')
     const fix=await searchAgain(dir,a,o,j,gap)
     if(!fix)break
     const anchors=changeSeed(o.subject!.anchors,o,fix.frame,{...fix.key,activeRange:[o.first+gap.f/o.fps,o.first+gap.end/o.fps]})
     const proposal:Portrait={...o,subject:{...o.subject!,anchors}}
     j.update(.63,'尝试补参考帧 '+fix.frame)
     const region:Portrait={...proposal,first:o.first+gap.f/o.fps,count:gap.end-gap.f,
       subject:{mode:o.subject!.mode,anchors:[fix.key]}}
     const portion=await inferOnce(temp,a,region,{signal:j.signal,check:()=>j.check(),update:(_,message)=>j.update(.63,'第 '+n+' 轮局部复跟 · '+message)})
     j.check()
     const weak=(best.weak||[]).filter(x=>x.end<=gap.f||x.f>=gap.end)
     weak.push(...(portion.weak||[]).map(x=>({...x,f:x.f+gap.f,end:x.end+gap.f})))
     weak.sort((x,y)=>x.f-y.f)
     const after:Stats={frame:o.count,average:(best.average*o.count+portion.average*region.count)/o.count,
       found:best.found+portion.found,maximum:Math.max(best.maximum,portion.maximum),weak}
     j.update(.63,'第 '+n+' 轮检查 · 可见帧 '+best.found+' → '+after.found)
     if(costs(weak)>=costs(best.weak||[])||after.found<=best.found||after.found>o.count||weak.length>200||after.maximum>Math.max(best.maximum*1.8,best.maximum+.2))break
     // Replace packets only inside originally missing regions. A failed or
     // cancelled remux leaves the first pass intact.
     await run(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8',path.join(cfg.speech,'subject.py'),'join',String(gap.f),String(gap.end),String(o.count)],{cwd:temp,signal:j.signal,nice:true,timeout:Math.max(30000,Math.min(1800000,o.count*4))})
     j.check()
     await f.rename(path.join(temp,'joined.nut'),path.join(dir,'mask.nut'))
     o.subject=proposal.subject
     best=after
   }catch(e){
     j.check();log('保留原选区，自动找回未完成',e);break
   }finally{await discardTemp(temp)}
 }
 return best
}
async function pump(dir:string,o:Portrait,j:Work,decoder:string[],network:string[],encoder:string[],effect?:Treatment){
 const subject=o.subject
 let last:Stats={average:0,maximum:0,found:0,frame:0}
 const procs=[decoder,network,encoder].map((args,i)=>spawn(i===1?path.join(cfg.speech,'python.exe'):cfg.ff,args,{cwd:dir,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']}))
 let cause:Error|undefined,timedOut=false
 const stop=()=>{for(const x of procs)if(!x.killed&&x.exitCode==null)try{x.kill()}catch{}}
 const fail=(err:Error)=>{if(!cause)cause=err;stop()}
 const limit=()=>{timedOut=true;stop()}
 const timer=setTimeout(limit,180000)
 const ends=procs.map((p,i)=>new Promise<void>((resolve)=>{
   children.add(p)
   if(p.pid)try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL)}catch{}
   let error=''
   const receive=lines(line=>{
      if(i===1&&line.startsWith('{')){
        try{
          const x=JSON.parse(line)
          if(Number.isSafeInteger(x.frame)){
            last=x;timer.refresh()
            const op=subject?(x.stage==='read'?'准备反向跟踪':x.stage==='back'?'反向跟踪':x.stage==='seed'?'解析参考帧':'传播物体选区'):'本地提取人物'
            if(effect){
              j.update(.63+.19*x.frame/o.count,treatmentTitle(o)+' · '+x.frame+' / '+o.count+' 帧')
              return
            }
            j.update(.02+.61*x.frame/o.count,op+' · '+(x.position!=null?x.position+1:x.frame)+' / '+o.count+' 帧')
            return
          }
        }catch{}
      }
      error=(error+'\n'+line).slice(-1200)
   })
   p.stderr.on('data',receive)
   p.on('error',fail)
   p.on('close',code=>{
      receive();children.delete(p)
      if(code!==0&&!p.killed)fail(Error((['解码',effect?'局部处理':subject?'物体识别':'人像识别',effect?'副本编码':'遮罩编码'][i])+'未完成 '+error.trim()))
      resolve()
   })
 }))
 procs[0].stdin.on('error',()=>{});procs[0].stdin.end()
 procs[2].stdout.resume()
 j.signal.addEventListener('abort',stop,{once:true})
 try{
  await Promise.allSettled([...ends,pipeline(procs[0].stdout,procs[1].stdin),pipeline(procs[1].stdout,procs[2].stdin)])
  if(j.signal.aborted)throw abortError()
  if(timedOut)throw Error('等待抠像处理超时，请缩小范围重试')
  if(cause)throw cause
  assert(last.frame===o.count&&Number.isFinite(last.average),'遮罩生成不完整，请重试')
  return last
 }finally{
  clearTimeout(timer);stop();j.signal.removeEventListener('abort',stop)
 }
}
export function alignedAudio(a:Asset,index:number,pre:number,duration:number,first:number){
 const start=Math.round(pre*48000),stop=start+Math.round(duration*48000)
 const filters=['aresample=48000:first_pts=0','apad=whole_len='+stop,'atrim=start_sample='+start+':end_sample='+stop,'asetpts=N/SR/TB']
 const opts=['-map',index+':a','-c:a','pcm_s24le']
 if(!a.streams?.length)opts.push('-af',filters.join(','))
 for(const [i,s] of (a.streams||[]).entries()){
   const pos=soundSeek(a,Math.round((first-pre)*4)/4,i)
   opts.push('-filter:a:'+i,[...pos.initial,...filters].join(','))
   if(s.name)opts.push('-metadata:s:a:'+i,'title='+s.name)
   if(s.language)opts.push('-metadata:s:a:'+i,'language='+s.language)
   opts.push('-disposition:a:'+i,s.default?'default':'0')
 }
 return opts
}
export async function renderEffect(dir:string,a:Asset,o:Portrait,j:Work,stats:Stats,treatment:Treatment,dims?:{w:number;h:number}){
 const {fps,input,vf,pre,duration}=sourceArgs(a,o,!dims)
 if(dims){
   vf.push('scale='+dims.w+':'+dims.h+':flags=bicubic')
   a={...a,...dims,audio:false}
 }else vf.push('scale=iw:ih:flags=bicubic')
 const head=['-hide_banner','-v','error','-nostdin','-nostats']
 const still=a.kind==='image'
 const file=path.join(dir,still?'selection.png':'selection.mkv')
 const decoder=[...head,...input,'-map','0:V:0','-an','-vf',[...vf,'setsar=1','format=rgba'].join(','),'-threads','2','-pix_fmt','rgba','-fps_mode','passthrough','-f','rawvideo','pipe:1']
 const network=['-I','-B','-X','utf8',path.join(cfg.speech,'treatment.py')]
 const encoder=[...head,'-f','rawvideo','-pix_fmt','rgba','-s',a.w+'x'+a.h,'-framerate',fps,'-i','pipe:0']
 if(still)encoder.push('-map','0:v:0','-frames:v','1','-an','-pix_fmt','rgba','-threads','1','-c:v','png')
 else{
   // Store the exact selection in a second, lossless video stream. Re-opening,
   // retiming, copying and archiving the asset cannot orphan the matte.
   encoder.push('-i','mask.nut')
   if(a.audio)encoder.push(...input)
   encoder.push('-map','0:v:0','-map','1:v:0','-c:v:0','ffv1','-threads:v:0','5','-pix_fmt:v:0','bgra','-level:v:0','3','-g:v:0','1','-slicecrc:v:0','1','-fps_mode:v:0','passthrough','-c:v:1','copy','-disposition:v:0','default','-disposition:v:1','0','-metadata:s:v:1','title=Selection Matte')
   if(a.audio)encoder.push(...alignedAudio(a,2,pre,duration,o.first))
 }
 await f.writeFile(path.join(dir,'effect.json'),JSON.stringify({w:a.w,h:a.h,count:o.count,treatment,weak:stats.weak||[]}),{flag:'wx'})
 const result=await pump(dir,o,j,decoder,network,[...encoder,file],treatment)
 if(result.weak?.length){
   stats.weak=[...(stats.weak||[]),...result.weak].slice(0,200).sort((a,b)=>a.f-b.f)
 }
 if(treatment.op==='repair')stats.reference=result.average
 return {file,stats,short:false}
}
function description(o:Portrait){
 const {matte,weak,reference,...rest}=o
 return rest
}
function selection(o:Portrait){
 const data=description(o)
 if(!data.subject)return
 const {treatment,...other}=data.subject
 return {...data,invert:false,subject:other}
}
export function matchingSelection(a:Asset,o:Portrait){
 return !!a.portrait?.subject&&a.kind==='video'&&!a.offline&&!a.changed&&a.portrait.matte&&o.subject&&isDeepStrictEqual(selection(o),selection(a.portrait))
}
export function matchesOutput(a:Asset,o:Portrait){
 return !!a.portrait&&!a.offline&&!a.changed&&isDeepStrictEqual(description(a.portrait),description(o))
}
async function reuseSelection(dir:string,o:Portrait,j:Work,asset?:Asset):Promise<Stats|undefined>{
 if(!asset||!matchingSelection(asset,o))return
 const old=asset.portrait!
 const copy={...asset}
 await checkAssets([copy])
 if(copy.changed||copy.offline)return
 j.check()
 const fs=fpsRate(o.fps)
 try{
   j.update(.14,'读取原选区 · '+o.count+' 帧')
   await ff([...inputArgs(asset.path,asset),'-map','0:V:1','-an','-vf','settb='+fs.b+'/'+fs.a+',setpts=N'+(old.invert!==o.invert?',negate':''),'-enc_time_base',fs.b+'/'+fs.a,'-pix_fmt','gray','-c:v','ffv1','-threads','3','-level','3','-g','1','-fps_mode','passthrough','mask.nut'],{cwd:dir,nice:true,signal:j.signal})
   j.check()
   j.update(.45,'沿用逐帧选区 · '+o.count+' 帧')
   return {frame:o.count,average:.5,maximum:1,found:o.count,weak:old.weak?.filter(a=>a.reason!=='fill')}
 }catch(e){j.check();log('选区需要重新生成',e)}
}
export async function isolate(dir:string,a:Asset,o:Portrait,j:Work,preview=false,strict=false,existing?:Asset){
 const stats=await reuseSelection(dir,o,j,existing)||await infer(dir,a,o,j)
 const short=o.subject?stats.maximum<.00002:stats.maximum<.004||stats.average>.999||stats.found<.33*o.count
 if(o.subject&&short)throw Error('参考帧没有找到目标，请补点、调整选框或画笔后重试')
 if(strict&&short)throw Error(a.name+' · 未稳定检出人物。已保留原版本，请在合成工作区查看人像抠像预览，或绘制蒙版。')
 const t=o.subject?.treatment
 if(t&&t.op!=='isolate'&&!preview)return await renderEffect(dir,a,o,j,stats,t)
 const {input,vf,pre,duration}=sourceArgs(a,o,!preview)
 const w=preview?Math.max(1,Math.round(a.w*Math.min(1,880/a.w,640/a.h))):a.w
 const h=preview?Math.max(1,Math.round(a.h*Math.min(1,880/a.w,640/a.h))):a.h
 const box=`scale=${w}:${h}:flags=bicubic,setsar=1`
 const alpha=[...(!o.subject&&o.feather>0?['gblur=sigma='+fmt(o.feather)+':steps=2']:[]),box,'format=gray']
 const filters=[
   '[0:V:0]'+[...vf,box,'format=rgba','split[v][orig]'].join(','),
   '[orig]alphaextract[old]',
   '[1:v:0]'+alpha.join(',')+'[mat]',
   '[old][mat]blend=all_mode=multiply:shortest=1[alpha]',
   '[v][alpha]alphamerge=shortest=1[out]'
 ]
 const still=preview||a.kind==='image'
 const file=path.join(dir,still?'cut.png':'cut.mkv')
 const args=[...input,'-i','mask.nut','-filter_complex_threads','3','-filter_complex',filters.join(';'),'-map','[out]']
 if(still)args.push('-frames:v','1','-an','-pix_fmt','rgba','-threads','1','-c:v','png')
 else{
  args.push('-c:v:0','ffv1','-threads:v:0','5','-pix_fmt:v:0','bgra','-level:v:0','3','-g:v:0','1','-slicecrc:v:0','1','-fps_mode:v:0','passthrough')
  if(o.subject)args.push('-map','1:v:0','-c:v:1','copy','-disposition:v:0','default','-disposition:v:1','0','-metadata:s:v:1','title=Selection Matte')
  if(a.audio)args.push(...alignedAudio(a,0,pre,duration,o.first))
 }
 await ff([...args,'-progress','pipe:1',file],{cwd:dir,nice:true,signal:j.signal,line:progressArgs(v=>j.update(.63+.19*v,'保留原尺寸与透明通道'),duration)})
 return {file,stats,short}
}
export function portraitSize(a:Asset,o:Portrait){
 if(o.subject)return selectionBytes(a,o)
 const {w,h}=maskSize(a,o)
 return Math.ceil(o.count*(a.w*a.h*1.8+w*h*.36)+sourceAudioBytes(a,o)+subjectScratch(o,w,h))
}
export async function makePortrait(project:string,source:Asset,o:Portrait,j:Work,check:()=>Promise<void>,strict=false,existing?:Asset){
 const dir=path.join(path.dirname(project),o.subject?'物体抠像':'人像素材')
 await f.mkdir(dir,{recursive:true})
 const disk=await f.statfs(dir)
 const estimate=portraitSize(source,o)+128*1024**2
 assert(disk.bavail*disk.bsize>estimate,'留给抠像的空间不足。请缩小范围或至少预留 '+sizeLabel(estimate))
 const tmp=await makeTemp(dir)
 let dst:string|undefined,done=false
 try{
   const {file,short,stats}=await isolate(tmp,source,o,j,false,strict,existing)
   await check()
   const title=treatmentTitle(o).replace(' · ','')
   const final=await uniquePath(dir,path.parse(source.name).name.slice(0,44)+' · '+title,path.extname(file))
   await publish(file,final);dst=final
   const asset=await probe(dst,j.signal)
   assert(asset.alpha&&asset.kind===source.kind&&source.audio===asset.audio&&asset.w===source.w&&asset.h===source.h,'抠像副本缺少原尺寸、透明通道或原声')
   if(asset.kind==='video'){
     if(source.streams?.length)assert(asset.streams?.length===source.streams.length&&source.streams.every((x,i)=>asset.streams?.[i]?.channels===x.channels),'内嵌音轨数量或声道布局发生变化，请先单独提取音轨')
     const {stdout}=await run(cfg.probe,['-v','error','-select_streams','V:0','-count_packets','-show_entries','stream=nb_read_packets','-of','csv=p=0',file===dst?file:dst],{signal:j.signal})
     assert(+stdout.toString().trim()===o.count&&Math.abs(asset.duration-o.count/o.fps)<.006,'抠像副本帧数或声音时长有误，保留原片')
     await proxy(asset,n=>j.update(.83+.16*n,'准备透明预览 · '+Math.round(n*100)+'%'),j.signal)
   }
   asset.portrait=o.subject&&asset.kind==='video'?{...o,matte:true}:o
   if(o.subject?.anchors.some(k=>k.automatic))asset.notes='有自动找回的参考帧，请复核目标。'
   if(o.subject&&stats.weak?.length){
     asset.portrait={...asset.portrait,weak:stats.weak}
     asset.notes=captionWarnings(o,stats.weak)
   }
   if(o.subject?.treatment?.op==='repair'&&stats.reference!=null){
     asset.portrait={...asset.portrait,reference:stats.reference}
   }
   if(short)asset.notes='部分画面未稳定检出人像，请检查边缘和主体。'
   await check()
   done=true
   return asset
 }finally{
   if(dst&&!done)await f.unlink(dst).catch(log)
   await discardTemp(tmp)
 }
}
type Params={clip:string;options:PortraitOptions;position?:number;reset?:boolean}
export function planAt(p:Project,x:Params){
 const s=active(p),hit=findClip(s,x.clip)
 assert(hit&&!hit.c.locked&&!hit.track.locked,'先选择未锁定的画面片段')
 const {source,options}=portraitPlan(p,hit.c,s.fps,x.options)
 return {c:hit.c,source,options}
}
let lastPreview:AbortController|undefined
export function stopPortrait(){lastPreview?.abort();lastPreview=undefined}
export async function previewPortrait(p:Project,x:Params){
 stopPortrait()
 const {c,source,options}=planAt(p,x)
 const abort=lastPreview=new AbortController()
 const j={signal:abort.signal,check:()=>{if(abort.signal.aborted)throw abortError()},update:()=>{}}
 const dir=await makeTemp()
 try{
   const at=options.first+(c.freeze?0:clamp(Number(x.position)||0,0,c.len-1)*c.speed/active(p).fps)
   const {file,short,stats}=await isolate(dir,source,{...options,count:1,first:at},j,true)
   return {url:'data:image/png;base64,'+(await f.readFile(file)).toString('base64'),short,area:stats.average,estimate:portraitSize(source,options)}
 }finally{if(lastPreview===abort)lastPreview=undefined;await discardTemp(dir)}
}
export async function commitPortrait(projects:Projects,media:Media,p:Project,x:Params,j:Job){
 const {source,options,c}=planAt(p,x)
 const epoch=projects.epoch
 const check=async()=>{
   j.check()
   assert(projects.p?.id===p.id&&epoch===projects.epoch&&projects.p.revision===p.revision,'剪辑已变化，未覆盖当前时间线')
   const copy={...source};await checkAssets([copy]);assert(!copy.changed&&!copy.offline,'抠像需要可用的原片')
 }
 await check()
 const known=x.reset?source:p.media.find(a=>matchesOutput(a,options))
 if(x.reset)assert(mediaBy(p,c.asset)?.portrait,'当前片段没有抠像副本')
 const a=known||await makePortrait(projects.file,source,options,j,check,false,p.media.find(a=>matchingSelection(a,options)))
 const title=x.reset?'撤下抠像':treatmentTitle(options)
 try{
   if(known){
     const copy={...known};await checkAssets([copy]);assert(!copy.changed&&!copy.offline,'请先重连当前副本')
   }
   const op={op:'portrait',id:c.id,asset:a.id,before:c.asset,offset:x.reset?options.first:0}
   await projects.edit(known?[op]:[{op:'import',media:[a]},op],title,p.revision,'本机',true,p.id,()=>!j.signal.aborted)
 }catch(e){if(!known)await f.unlink(a.path).catch(log);throw e}
 void media.ensure([a])
 return {clip:c.id,subject:!!options.subject,weak:a.portrait?.weak,message:title+' · '+(x.reset?'已恢复原片':a.notes||'已保留可编辑原片')}
}
