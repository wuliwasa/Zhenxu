import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Asset,type JobSpec,active,assert,ratioSizes,fpsOptions,usableName} from '../core/model'
import {runAgent} from '../agent/director'
import {durationOf,instructions,noMovie,cleanPrompt} from '../agent/intents'
import {arcTrigger} from '../core/direction'
import {bedSound} from '../agent/layer-plan'
import {cutaway} from '../agent/layer-inserts'
import {Jobs,type Job} from './jobs'
import {Journal} from './journal'
import {Media,probe,extractJPEG} from './media'
import {Projects,allowedMedia,audioExt,ext} from './projects'
import {safeFolder} from './guard'
import {office} from './office'
import {direction} from '../core/direct-review'
import {localPath,isWithin,reportError} from './system'

export type EpisodeInput={
 library?:import('./music').MusicLibrary;autoMusic?:boolean
 name:string;folder:string;files:string[];script?:string;music?:string;out:string;root?:string
 prompt:string;style:'action'|'cinema'|'detail';ratio:''|'9:16'|'16:9';captions:boolean;layers:boolean
 fast:boolean;maxFrames:number;language:string;recordProcess?:boolean;saveFrames?:boolean
}

// The scanner is authoritative. Revalidate on use because a queue may have been
// suspended for days, or a previously regular folder replaced by a junction.
async function verifySource(base:string,raw:string,allowed:string[]){
 const file=localPath(raw)
 assert(isWithin(base,file)&&allowed.includes(ext(file)),'素材不在本集范围内或格式不受支持 · '+path.basename(file))
 const st=await fs.lstat(file).catch(()=>undefined)
 assert(st?.isFile()&&!st.isSymbolicLink()&&st.size>0,'原文件为空、已移动或已变更 · '+path.basename(file))
 const real=await fs.realpath(file)
 assert(isWithin(base,real)&&path.relative(file,real)==='','素材路径已变更，请重新扫描 · '+path.basename(file))
 return file
}
async function readScript(file:string){
 let text:string
 if(['xlsx','docx'].includes(ext(file)))text=await office(file)
 else{
   assert((await fs.stat(file)).size<8*1024*1024,'剧本文件过大，请分集导入')
   const data=await fs.readFile(file)
   if(data[0]===255&&data[1]===254)text=new TextDecoder('utf-16le').decode(data)
   else if(data[0]===254&&data[1]===255)text=new TextDecoder('utf-16be').decode(data)
   else try{text=new TextDecoder('utf-8',{fatal:true}).decode(data)}catch{text=new TextDecoder('gb18030').decode(data)}
 }
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
 assert(text.trim()&&!text.includes('\0'),'剧本为空或编码无法识别 · '+path.basename(file))
 assert(text.length<=100000,'剧本超过十万字，请分集导入')
 return text
}
export async function episodeSources(input:EpisodeInput,job:Job){
 const folder=localPath(input.folder),root=localPath(input.root||folder)
 assert(!path.relative(root,folder)||isWithin(root,folder),'本集目录不在所选范围内')
 assert(input.files.length&&input.files.length<=10000,'请为每集选择 1 到 10000 个媒体文件')
 const brief=input.script?await readScript(await verifySource(folder,input.script,['txt','md','csv','srt','tsv','docx','xlsx'])):undefined
 const files=input.music?[...input.files,input.music]:input.files
 const assets:Asset[]=[],seen=new Set<string>()
 let music:Asset|undefined
 for(const [i,raw] of files.entries()){
   await job.checkpoint()
   const bed=i===input.files.length
   const file=await verifySource(bed?root:folder,raw,bed?audioExt:allowedMedia)
   assert(!seen.has(file.toLowerCase()),'同一素材重复导入 · '+path.basename(file))
   seen.add(file.toLowerCase())
   job.update(.02*i/files.length,'核对素材 '+(i+1)+' / '+files.length+' · '+path.basename(file))
   // Probe without creating thumbnails, proxies and waveform jobs for every
   // episode. These are lazily scheduled by the editor when the user opens it.
   let a:Asset
   try{a=await probe(file,job.signal)}
   catch(e){job.check();throw Error('无法读取 '+path.basename(file)+' · '+reportError(e).slice(-320))}
   const dirs=path.relative(folder,path.dirname(file)).split(path.sep)
   if(bed){
     assert(a.kind==='audio','指定的配乐不是音频文件')
     // Only change the project label. The original filename is never touched.
     if(!/配乐|BGM/i.test(a.name))a.name='BGM · '+a.name
     music=a
   }else if(a.kind==='audio'){
     // The same labels are understood by the manual layer and narration tools.
     // Annotate anonymous stems in dedicated folders, never rename source files.
     if(!/旁白|解说|人声|对白|台词|同期声|原声|配音|录音|音效|拟音/.test(a.name)){
       if(dirs.some(d=>/^(配音|旁白|配音旁白|voices?|narration)$/i.test(d))||/^(voice|narration)(?:[ ._-]|\d)/i.test(a.name))a.name='旁白 · '+a.name
       else if(dirs.some(d=>/^(音效|拟音|sfx|foley)$/i.test(d)))a.name='音效 · '+a.name
     }
   }else if(dirs.some(d=>/^(插镜|补镜|反应镜头|b[ _-]?roll)$/i.test(d)))a.tag='插镜'
   assets.push(a)
 }
 const picture=assets.find(a=>a.kind==='video'&&!cutaway(a))||assets.find(a=>a.kind!=='audio')
 assert(picture,'未发现可用视频或图片')
 return {assets,picture,music,brief}
}
export async function previewSource(a:Asset,job:Job){
 if(!job.preview)return
 const at=Math.min(1,a.duration*.2),fps=a.fps||30
 try{
   const image=await extractJPEG(a,at,480,320,job.signal)
   job.check()
   job.preview?.({phase:'scan',asset:a.id,name:a.name,frame:Math.round(at*fps),fps,sourceTime:at,
     image:'data:image/jpeg;base64,'+image.toString('base64')})
 }catch{job.check()} // A preview failure cannot invalidate an otherwise readable input.
}
export function canvas(first:Asset,ratio:EpisodeInput['ratio']){
 const rate=first.fps
 const fps=rate>=1&&rate<=120?fpsOptions.find(r=>Math.abs(r-rate)<.002)??rate:30
 // Automatic format preserves framing, including square or cinema footage.
 // Bound large originals to a 1080-class working canvas for unattended jobs.
 const scale=Math.min(1,1920/Math.max(first.w,first.h),1080/Math.min(first.w,first.h))
 const size=(n:number)=>Math.max(16,Math.round(n*scale/2)*2)
 const [w,h]=ratioSizes[ratio]||[size(first.w),size(first.h)]
 return {w,h,fps}
}

function episodeSpec(input:EpisodeInput,{assets,music,brief}:Awaited<ReturnType<typeof episodeSources>>):JobSpec{
 const raw=input.prompt.trim(),text=instructions(raw),clean=cleanPrompt(raw)
 const quiet=direction(clean,input.autoMusic!==false).music==='off'
 const bed=quiet?undefined:music
 const audio=assets.filter(a=>a.kind==='audio'&&!bedSound(a))
 const narration=audio.some(a=>/旁白|配音|解说|录音|人声/.test(a.name))
 const voice=narration&&!/(?:不要|不加|无需|取消|关闭|不用)(?:旁白|配音|解说|录音)|只(?:保留)?原声/.test(clean)||/旁白|配音|解说|录音/.test(text)
 const keep=!/静音|关闭原声|去掉原声|无声版|舍弃原声|原声关闭/.test(text)
 const layers=input.layers&&!/(?:不要|不用|取消|关闭|无需|禁止)(?:做|进行)?(?:分层|叠层)/.test(clean)
 const captions=input.captions&&!/(?:不要|不加|不需要|不用|去掉|无)(?:添加|生成|识别|带|加)?(?:对白)?字幕/.test(clean)
 const arc={action:'漫画短剧',cinema:'剧情推进',detail:'商品展示'}[input.style]
 const recipe={
   action:'动作漫剧，特写、斜切分屏、动作留影、拟音'+(captions?'、强调字幕':'')+'，有匹配的反应镜头时插镜',
   cinema:'克制叙事，适量特写，有匹配的反应镜头时插镜，不要拟音，不要特效',
   detail:'细节特写、分屏、轻微光效、分轨拟音'
 }[input.style]
 // The script is saved to Project.brief only. Never splice material text into
 // a prompt, a command, or an export path.
 const prompt=[
   !arcTrigger.test(clean)&&(!input.fast||captions||assets.every(a=>a.kind!=='video'||!a.audio))&&!voice?'导演剪辑 · '+arc:'',
   brief?'参考本集剧本':'从素材组片',
   layers?'分层精剪，'+recipe:'',
   keep?'保留原声':'',voice?'按旁白配画':'',bed?'使用配乐':'',
   !captions&&/字幕/.test(text)?'不要字幕':'',raw
 ].filter(Boolean).join('，')
 const pics=assets.filter(a=>a.kind!=='audio')
 // Locked music choice first among audio assets, so a voice or an effect
 // cannot become the score when a project contains more than one audio file.
 const ids=[...pics,...(bed?[bed]:[]),...audio].map(a=>a.id)
 const seconds=pics.filter(a=>!layers||!cutaway(a)).reduce((sum,a)=>sum+(a.duration||4),0)
 // A normal story request defaults to 90 s. Do not silently truncate a
 // longer episode to that limit. Explicit durations and narration take priority.
 const target=!voice&&seconds>90&&!durationOf(raw)?seconds:undefined
 return {mode:'story',ids,prompt,target,ratio:input.ratio,captions,language:input.language,
    export:true,repairs:2,faceCheck:true,autoFrame:true,useAI:!input.fast,useCloud:false,
    sendText:false,sendVision:false,budget:4,subtitlePolicy:captions?'burn':'clean'}
}

export async function cutEpisode(input:EpisodeInput,job:Job,onProject:(file:string)=>Promise<void>):Promise<{file:string;outputs:string[];note:string}>{
 await job.checkpoint()
 const dir=localPath(input.out)
 await safeFolder(dir,false)
 job.update(0,'核对本集素材和剧本')
 const sources=await episodeSources(input,job)
 await job.checkpoint()
 const {assets,picture,brief}=sources
 const spec=episodeSpec(input,sources)
 const projects=new Projects(()=>{},false)
 const media=new Media(projects,new Jobs(()=>{}),()=>{})
 let warning=''
 const journal=projects.journal=new Journal(projects,{
   read:()=>({record:input.recordProcess!==false,stills:input.saveFrames!==false}),
   notify:(_,detail)=>{if(detail)warning=detail}
 })
 const stop=()=>journal.cancelPictures()
 job.signal.addEventListener('abort',stop,{once:true})
 try{
   const name=usableName(input.name.trim().slice(0,64))
   const {project:p,file}=await projects.create({name,dir,...canvas(picture,input.ratio)})
   await onProject(file)
   await job.checkpoint()
   await projects.edit([{op:'import',media:assets},...(brief?[{op:'project',patch:{brief}}]:[])],
     '导入本集素材'+(brief?'和剧本':''),p.revision,'本机',true,p.id,()=>!job.signal.aborted)
   await job.checkpoint()
   await previewSource(picture,job)
   const recording=journal.begin(projects.require(),{
     source:'assistant',subject:'帧序 · 批量剪辑',job:job.id,title:name+' · '+spec.prompt,brief:spec.prompt,
     model:input.fast?'本机规则':'Qwen3.5-4B',
     scope:[assets.length+' 份本集素材',brief?'已读取本集剧本':'按素材组片','模型分析、语音识别和渲染均在本机进行']
   })
   const run=async()=>{
     await recording?.flush()
     await job.checkpoint()
     return runAgent(projects,media,spec,{library:input.library,fast:input.fast,maxFrames:input.maxFrames,language:input.language},job)
   }
   const result=await (recording?recording.wrap(run,()=> 'done',job):run())
   await job.checkpoint()
   const outputs=result.files
   assert(outputs.length||noMovie.test(cleanPrompt(spec.prompt)),'本集未生成成片，已保留工程')
   for(const file of outputs){
     const st=await fs.lstat(file)
     assert(st.isFile()&&st.size>0&&isWithin(path.dirname(projects.file),file),'成片校验失败，已保留工程')
   }
   if(recording&&input.saveFrames!==false){
     job.update(.995,'保存本集回看画面')
     await journal.drainPictures()
   }
   await job.checkpoint()
   const clips=active(projects.require()).tracks.flatMap(t=>t.clips)
   const memo=[result.message,warning]
   if(spec.captions&&!clips.some(c=>c.caption))memo.push('未检出可用对白字幕')
   if(sources.music&&spec.ids.includes(sources.music.id)&&!clips.some(c=>c.asset===sources.music!.id))memo.push('未铺设配乐')
   if(!input.fast&&job.state.logs.some(x=>x.includes('本地视觉模型未就绪')))memo.push('视觉模型未就绪，已使用本机规则')
   return {file,outputs,note:memo.filter(Boolean).join(' · ')}
 }finally{
   job.signal.removeEventListener('abort',stop)
   journal.shutdown()
   media.reset()
   await journal.drainPictures()
   await journal.writes.idle()
   await projects.serial.idle()
 }
}
