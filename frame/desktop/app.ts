
import {mountProgramWindow,flipProgram,prepareProgram,outputOptions,closeProgram} from './program-output'
import {writeOrder} from '../agent/recipes'
import {profileText} from '../core/shortcuts'
import {previewPlates,endPlates} from './plate-reader'
import {app,powerSaveBlocker,dialog,BrowserWindow,ipcMain,screen,shell,protocol,session,clipboard,Menu,nativeImage} from 'electron'
import fs,{promises as f} from 'node:fs'
import path from 'node:path'
import {Readable} from 'node:stream'
import {fileURLToPath} from 'node:url'
import {FORMAT,project,track,end,lengthOf,mainTrack,makeClip,findClip,tc,stepSec,uid,now,clamp,active,mediaBy,assert,Asset,Project,JobSpec,Sequence,Task,Prefs,Snapshot,OutputSettings,usableName,MediaInfo} from '../core/model'
import {diffSnapshot} from '../core/transaction'
import {sceneModes,sceneOperations} from '../core/scenes'
import {validate} from '../core/edit'
import {parseSubtitles,speechRows} from '../core/caption'
import {audit} from '../core/quality'
import {savedPresets,updatePreset,queueState,resumeBatch,processQueue} from './batch'
import {signoffInfo,decide} from './signoff'
import {cfg,init,exists,atomic,readJson,log,localPath,stopAll,run,uniquePath,dirSize,reportError,gpu,mediaDir,isWithin} from './system'
import {Media,probe,mediaFile,extractJPEG,listFiles} from './media'
import {Projects,allowedMedia,imageExt,audioExt,ext,checkAssets} from './projects'
import {MusicLibrary} from './music'
import {Job,Jobs} from './jobs'
import {SeriesQueue} from './series'
import {render,frame} from './render'
import {recognizeJob} from './speech'
import {installedPacks,installModel} from './model-packs'
import {editSkill} from '../core/edit-skill'
import {openFrames,takeFrames,importFrames,forgetFrames} from './image-sequence'
import {handoff} from './handoff'
import {draftRoot} from './jianying'
import {clearExchange,importOtio,readOtio,exportOtio} from './interchange'
import {scanRelinks,applyRelinks,compatible,dependent,verifyCollection} from './relink'
import {commitMatch} from './match'
import {measureAlignment} from './align'
import {buildAligned,startingTogether} from '../core/align'
import {analyzeVoices,cameraFiles} from './voice-analysis'
import {programCut,type VoiceSheet} from '../core/voice-cut'
import {analyzeRoto} from './tracking'
import {updateDialogue} from './dialogue'
import {measureRhythm} from './rhythm'
import {archiveRecipe,exportRecipe,focusRecipe,getRecipe,importRecipe,listRecipes,previewRecipe,saveRecipe,useRecipe} from './templates'
import {commitWorld} from './world'
import {glyphs,readWorld,systemFonts} from './world-data'
import {commitArt,visualPresets} from './stage'
import {commitFigure} from './figure'
import {commitComposite} from './compound'
import {applyFraming} from './framing'
import {office} from './office'
import {subjectPick,subjectFrame,stopSubject,trackingTrial,stopTrial,trialProgress} from './subject'
import {commitMesh,meshPreview,stopMeshFrame} from './deform'
import {commitPortrait,previewPortrait,stopPortrait} from './portrait'
import {retime} from './retime'
import {inspect} from './inspect'
import {DeliveryMonitor} from './watch'
import {sampleSignal,releaseSignal} from './signal'
import {verify as verifyPackage} from './distribution'
import {traceLevels} from './modulate'
import {facePaths} from './facepaths'
import {PlayCache} from './play-cache'
import {Proofing} from './proof'
import {External} from './external'
import {sendScope,covers,type SendScope} from './trust'
import {DirectTask} from './direct-task'
import {direction} from '../core/direct-review'
import {fullEdit,type Permission} from '../core/access'
import {checkRequest,visualNotes} from '../core/recut-scope'
import {agentBrief,clientUse,isClient} from '../core/agent-transfer'
import {Journal} from './journal'
import {Recuts} from './recut'
import {available,Chat,unload,computeInfo,releaseIdle} from '../agent/brain'
import {profiles,readConnection,saveProfile} from './credentials'
import {service,canSendImages} from '../core/connections'
import {listModels} from '../agent/services'
import {cancelPSD,scanPSD,importPSD} from './psd'
import {translatedVersion} from '../agent/translation'
import {runAgent,orderPreview} from '../agent/director'
import {indexCatalog,searchCatalog,Thumbnails} from '../agent/catalog'
import {parseGoal} from '../agent/cutter'
import {audioPage,clearAudio} from './preview-pcm'
import {VoiceWriter} from './voice'
import {previewSplit,commitSplit,stopSplit} from './isolation'
import {previewAudio,stopSpectrum,commitSound} from './spectral'
import {extractChannels,channelSample,stopChannelSample} from './channels'
import {cameraTrack,analyzePlane,analyzePath,processTask,trackPoster} from './tracking'
import type {ColorCube} from '../core/looks'
import {flat} from '../core/looks'
import {shortHash} from './system'
import {studyProject,studyPick} from './study'
import {Serial} from './system'
const began=performance.now()
const packaged=app.isPackaged
const testing=process.env.ZX_DESKTOP_TEST==='1'&&!packaged
const root=packaged?path.dirname(process.execPath):path.resolve(process.env.ZX_WORKSPACE||path.join(__dirname,'../../bench/桌面验收'))
const engines=packaged?path.join(process.resourcesPath,'engines'):path.resolve(__dirname,
  testing&&process.env.ZX_TEST_LITE==='1'?'../../release/帧序轻量版/resources/engines':'../../deps')
init(root,engines)
const music=new MusicLibrary()
app.setPath('userData',path.join(cfg.data,'工作台'))
app.setPath('sessionData',path.join(cfg.data,'工作台'))
app.setAppUserModelId('cn.zhenxu.studio')
app.setName('帧序')
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('disable-domain-reliability')
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required')
app.commandLine.appendSwitch('lang','zh-CN')
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion,MediaSessionService')
protocol.registerSchemesAsPrivileged([{scheme:'zxmedia',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true,corsEnabled:true}}])
const prefFile=path.join(cfg.data,'设置.json')
const normal:Prefs={recordProcess:true,saveFrames:true,inferMode:'auto',autoProxy:true,preview:-1,hardware:true,cacheLimit:25,language:'auto',engine:'local',url:'',model:'',hasKey:false,directory:cfg.projects,cache:cfg.cache,maxFrames:12,autoSave:true}
let prefs:Prefs={...normal},win:BrowserWindow|undefined,canQuit=false,closing=false
let returnedAt=-Infinity,quitting=false
const mediaMap=new Map<string,Asset>(),exportsMap=new Map<string,string>(),browseAllowed=new Set<string>()
// Range requests already queued by Chromium can arrive just after a project
// switch. Remember only the retired keys briefly. Never retain their paths.
const retiredKeys=new Set<Set<string>>()
function retireSources(){
  if(!mediaMap.size)return
  const keys=new Set(mediaMap.keys())
  mediaMap.clear()
  retiredKeys.add(keys)
  setTimeout(()=>retiredKeys.delete(keys),1500).unref()
}
function missingSource(key:string){
  for(const keys of retiredKeys)if(keys.has(key))return response(204)
  return response(404)
}
const send=(e:string,v:any)=>{if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('event',e,v)}
let seriesAwake:number|undefined
const jobs=new Jobs(t=>{
  if(t.kind==='series'){
    if(t.state==='running'&&seriesAwake===undefined)seriesAwake=powerSaveBlocker.start('prevent-app-suspension')
    if(['done','error','cancelled'].includes(t.state)&&seriesAwake!==undefined){powerSaveBlocker.stop(seriesAwake);seriesAwake=undefined}
  }
  if((t.state==='done'||t.kind==='batch')&&t.result){
    if(t.state==='done')external.onTask(t)
    for(const x of [t.result.file,t.result.logfile,t.result.snapshot,t.result.subtitle,...(t.result.files||[]),...(t.result.extras||[]),...(t.result.subtitles||[])])if(x)browseAllowed.add(x)
    if(t.result.file&&['mp4','mov','webm','wav'].includes(ext(t.result.file)))exportsMap.set(t.id,t.result.file)
  }
  send('task',t)
  if(['done','error','cancelled'].includes(t.state))saveJob(t).catch(log)
  if(win&&!win.isDestroyed()&&['agent','export','batch','series'].includes(t.kind))win.setProgressBar(t.state==='running'?Math.max(.01,t.progress):-1)
})
const monitor=new DeliveryMonitor()
const thumbs=new Thumbnails(),proof=new Proofing(),playingCache=new PlayCache(()=>send('playcache',true))
const projects=new Projects((snap,ids,opened,prior)=>{
  invalidateRecuts()
  if(opened){
    projects.journal?.reset()
    playing=false
    if(snap)projects.journal?.scheduleResume()
    monitor.stop();releaseSignal();resetMic();clearAudio();retireSources();stopChannelSample();stopSpectrum();stopSplit();stopSubject();stopTrial();stopPortrait();stopMeshFrame();cancelPSD();forgetFrames();clearExchange();proof.stop();playingCache.invalidate();thumbs.reset();media.reset();exportsMap.clear();browseAllowed.clear()
    for(const [id,job] of jobs.all)if(!['queued','running','paused'].includes(job.state.state)){jobs.all.delete(id);jobMeta.delete(id)}
    forgetSession()
    const epoch=projects.epoch
    void (snap?external.restore():external.stop()).then(v=>{
      if(epoch!==projects.epoch||!v?.on||v!==external.permission)return
      send('connection',v)
      void recordPermission('恢复此工程的外部连接',v).catch(log)
    }).catch(e=>{if(epoch===projects.epoch)send('warning',reportError(e))})
    send('connection',external.permission)
  }else if(snap&&external.hasChanged(snap.project)){
    void external.enable({...external.permission,on:false}).catch(log)
    send('connection',external.permission)
    send('warning','外部授权关联的素材已变更，本次连接已关闭')
  }
  if(snap){
    const fresh=snap.project.media.filter(a=>{const old=mediaMap.get(a.hash);return !old||old.offline!==a.offline||old.changed!==a.changed})
    mediaMap.clear()
    for(const a of snap.project.media)mediaMap.set(a.hash,a)
    if(fresh.length)void media.ensure(fresh)
    browseAllowed.add(snap.file)
  }
  const change=snap&&prior&&active(snap.project).tracks.reduce((n,t)=>n+t.clips.length,0)>200?diffSnapshot(prior,snap):undefined
  if(change)send('state',{change,ids,opened})
  else send('state',{snap,ids,opened})
})
const recuts=new Recuts(projects,jobs,(key,id)=>send('recut-ready',{key,id}))
function copyTask(text:string){
  clipboard.writeText(text)
  if(clipboard.readText().replace(/\r\n/g,'\n')!==text.replace(/\r\n/g,'\n'))throw Error('剪贴板写入失败，请重试')
}
const series=new SeriesQueue(jobs,{library:music,prefs:()=>prefs,send,copy:copyTask,canRun:()=>{
  assert(!projects.p&&!startingStudy,'请在首页进入分集剪辑')
  guardSwitch()
}})
const voice=new VoiceWriter(projects)
let startingStudy=false,playing=false
let micTime=0,micSession='',micPrompt=false
function resetMic(){micTime=0;micSession=''}
const media=new Media(projects,jobs,info=>send('media',info))
const journal=projects.journal=new Journal(projects,{
 read:()=>({record:prefs.recordProcess!==false,stills:prefs.saveFrames!==false}),
 notify:(id,warning)=>{if(warning)send('warning',warning);send('process-changed',{id})},
 idle:()=>!jobs.busy&&!playing&&!closing&&!canQuit
})
const external=new External(projects,jobs,spec=>startAgent(spec),(label,cue)=>{send('external',label);if(cue)send('gesture',cue)},id=>rememberJob(id))
external.onIncluded=id=>{
  send('connection-added',external.permission)
  void recordPermission('本次任务选用配乐',{ids:[id]}).catch(log)
}
external.recuts=recuts
external.onReview=data=>send('editorial-review',data)
function closeRecutBridge(){
  if(external.recutOnly&&!recuts.guarded)void external.stop().catch(log)
}
function invalidateRecuts(){
  recuts.invalidate()
  closeRecutBridge()
}
let consent:SendScope|undefined,consentRevision=0
function forgetSession(){
  consent=undefined;consentRevision++
  send('service-trust',false)
}
async function includeImport(perm:Permission,ids:string[]){
  if(!perm.imports||!perm.on||!ids.length||perm!==external.permission)return
  try{
    if(await external.include(ids,perm)){
      send('connection-added',external.permission)
      void recordPermission('加入手动导入的素材',{ids}).catch(log)
    }
  }catch(e){send('warning','已导入，未能扩展外部授权。'+reportError(e))}
}
const jobMeta=new Map<string,{project:string;spec?:JobSpec;file:string}>()
const jobWrites=new Serial()
async function recordPermission(event:string,details:unknown){
  const entry={time:now(),project:projects.p?.id,revision:projects.p?.revision,event,details}
  await f.appendFile(path.join(cfg.data,'授权记录.jsonl'),JSON.stringify(entry)+'\r\n','utf8')
}
const jobFile=()=>path.join(cfg.data,'任务')
async function saveJob(t:Task){
  const meta=jobMeta.get(t.id)
  if(!meta)return
  const final=['done','cancelled','error'].includes(t.state)
  const dir=path.join(jobFile(),meta.project)
  const file=path.join(dir,t.id+'.json')
  const row=JSON.stringify({...meta,task:t,ended:final})
  return jobWrites.do(()=>atomic(file,row))
}
async function getArchive(){
  const p=projects.require(),dir=path.join(jobFile(),p.id),out:any[]=[]
  const list=(await f.readdir(dir).catch(()=>[] as string[])).filter(x=>/^[a-f0-9]{16}\.json$/.test(x))
  const items=await Promise.all(list.map(async name=>({name,time:(await f.stat(path.join(dir,name)).catch(()=>({mtimeMs:0}))).mtimeMs})))
  for(const {name} of items.sort((a,b)=>b.time-a.time).slice(0,35)){
    const row=await readJson<any>(path.join(dir,name),null)
    if(row?.task&&row.project===p.id){
      if(!row.ended&&!jobs.all.has(row.task.id)){row.task.state='error';row.task.detail='上次中断，已保存的工程和索引可用。可重新提交。'}
      for(const dest of [row.task.result?.file,row.task.result?.logfile,row.task.result?.snapshot,...(row.task.result?.files||[]),...(row.task.result?.extras||[]),...(row.task.result?.subtitles||[])])if(dest&&typeof dest==='string')browseAllowed.add(dest)
      out.push(row)
    }
  }
  return out
}
async function modelStatus(){
  const packs=installedPacks()
  const lite=packaged||testing?await exists(path.join(cfg.tools,'lite.json')):!Object.values(packs).every(Boolean)
  return {lite,packs,modelReady:await available(),asrReady:packs.speech}
}
let installingPack=false
async function applyPrefs(){
  prefs={...normal,...await readJson<Partial<Prefs>>(prefFile,{}),cache:cfg.cache,hasKey:false,...await modelStatus(),version:app.getVersion(),bridge:path.join(root,'zx-agent.exe')}
  prefs.provider=service(prefs.provider).id
  prefs.profiles=profiles(prefs)
  prefs.hasKey=!!prefs.profiles[prefs.provider]?.hasKey
  cfg.autoProxy=prefs.autoProxy;cfg.hardware=prefs.hardware
  cfg.inferMode=prefs.inferMode==='cpu'||prefs.inferMode==='vulkan'?prefs.inferMode:'auto'
}
async function updatePrefs(input:any){
  const v:Prefs={...normal}
  v.preview=[-1,0,360,540,720,1080].includes(input.preview)?input.preview:normal.preview
  v.recordProcess=input.recordProcess!==false;v.saveFrames=input.saveFrames!==false
  v.autoProxy=!!input.autoProxy;v.hardware=!!input.hardware;v.language=String(input.language||'auto').slice(0,8)
  v.inferMode=['vulkan','cpu'].includes(input.inferMode)?input.inferMode:'auto'
  v.engine=['fast','local','remote'].includes(input.engine)?input.engine:'local'
  v.directory=localPath(input.directory||cfg.projects);v.url=String(input.url||'').trim().slice(0,1000).replace(/\/+$/,'')
  v.model=String(input.model||'').slice(0,120).trim()
  v.cacheLimit=clamp(Number(input.cacheLimit)||25,2,500);v.maxFrames=clamp(Math.floor(Number(input.maxFrames)||12),3,32)
  v.provider=service(input.provider).id
  await f.mkdir(v.directory,{recursive:true})
  const key=String(input.key||'').trim()
  if(key||input.forgetKey||v.url!==prefs.url||v.model!==prefs.model||v.provider!==prefs.provider)forgetSession()
  await saveProfile(prefs,v,key,!!input.forgetKey)
  const prev=journal.keepsImages
  await atomic(prefFile,JSON.stringify(v));await applyPrefs()
  if(!journal.keepsImages)journal.cancelPictures()
  else if(!prev)journal.scheduleResume()
  return prefs
}
function connection():Chat{return readConnection(prefs)}
function rememberJob(id:string,spec?:JobSpec){
  const p=projects.require();jobMeta.set(id,{spec,project:p.id,file:projects.file})
  void saveJob(jobs.all.get(id)!.state).catch(log)
  return id
}
let filmView:{ticket:string;reader:AbortController}|undefined
function startAgent(spec:JobSpec){
  const p=projects.require(),rev=p.revision,epoch=projects.epoch
  assert(Array.isArray(spec.ids)&&spec.ids.every(id=>p.media.some(a=>a.id===id)),'请重新选择本次剪辑的素材')
  const opt={library:spec.externalRequest?undefined:music,fast:(!prefs.modelReady||prefs.engine==='fast')&&!spec.useCloud,client:spec.useCloud?connection():undefined,maxFrames:prefs.maxFrames,language:prefs.language}
  const job=jobs.start('agent',spec.prompt.slice(0,52)||'自主剪辑',async j=>{
    assert(projects.epoch===epoch&&projects.require().revision===rev,'等待期间工程已更新，请重新提交')
    const remote=opt.client
    let lastPreview=0
    j.preview=view=>{
      if(projects.epoch!==epoch||projects.p?.id!==p.id||j.signal.aborted||win?.isMinimized())return
      const now=Date.now()
      if(view.phase==='render'&&now-lastPreview<230)return
      if(view.phase==='scan'&&now-lastPreview<130)return
      lastPreview=now
      send('working-view',{...view,project:p.id,job:j.id})
    }
    const recording=journal.begin(p,{
      source:spec.externalRequest?'delegate':remote?'service':'assistant',
      subject:spec.externalRequest?'外部 Agent 委托帧序':remote?'帧序 · 授权选镜':'帧序 · 本机',
      job:j.id,title:spec.prompt||'自主剪辑',brief:spec.prompt,frame:spec.frame,
      model:remote?.model||(spec.useAI===false||opt.fast?'本机规则':'Qwen3.5-4B'),
      scope:remote?['接收方 '+new URL(remote.url).host,'仅限选中 '+spec.ids.length+' 份素材','剪辑要求和片段时长',
        ...(spec.reviewSource?['允许复审选段，合成画面留在本机']:[]),...(spec.sendText?['允许所选素材转写文字']:[]),...(spec.sendVision?['允许发送候选缩略图']:[]),spec.requireService?'没有有效选材建议时停止':'无可用建议时继续使用本机选材']
        :['不调用外部模型服务','语音识别与渲染保留在本机']
    })
    const perform=async()=>{
      if(recording)await recording.flush()
      const result=await runAgent(projects,media,spec,opt,j)
      return {...result,record:recording?.id}
    }
    try{return await (recording?recording.wrap(perform,()=> 'done',j):perform())}
    finally{j.preview=undefined}
  },'heavy')
  return rememberJob(job,spec)
}
function response(status:number){return new Response(null,{status,headers:{'Access-Control-Allow-Origin':'*'}})}
import {fileForFont} from './fonts'
const mimetypes:Record<string,string>={ttf:'font/ttf',otf:'font/otf',mp4:'video/mp4',m4v:'video/mp4',mov:'video/mp4',m4a:'audio/mp4',mp3:'audio/mpeg',wav:'audio/wav',aac:'audio/aac',webm:'video/webm',ogg:'audio/ogg',flac:'audio/flac',opus:'audio/ogg',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',bmp:'image/bmp',avif:'image/avif',json:'application/json'}
async function serve(req:Request):Promise<Response>{
  const url=new URL(req.url)
  if(!['GET','HEAD'].includes(req.method))return response(405)
  const [,key,type]=url.pathname.split('/')
  if(!/^[a-f0-9]{12,64}$/.test(key||''))return response(404)
  let file=''
  if(url.hostname==='fonts'&&url.pathname==='/'+key+'/face'&&key.length===64)file=fileForFont(key)||''
  else if(url.hostname==='asset'){
    const asset=mediaMap.get(key)
    if(!['source','proxy','thumb','wave','strip','words'].includes(type))return response(404)
    if(!asset)return missingSource(key)
    if(asset.offline||asset.changed)return response(404)
    file=mediaFile(asset,type)
  }else if(url.hostname==='music'&&projects.p&&(type==='source'||type==='proxy')){
    const epoch=projects.epoch
    file=await music.preview(key,type==='proxy').catch(()=>'')
    if(projects.epoch!==epoch)return response(404)
  }else if(url.hostname==='recent'&&projects.recents.some(x=>x.key===key))file=path.join(mediaDir(key),'thumb.jpg')
  else if(url.hostname==='series'&&type==='clip')file=await series.fileFor(key)
  else if(url.hostname==='out')file=exportsMap.get(key)||''
  else if(url.hostname==='smooth')file=await playingCache.file(key)
  if(!file)return response(404)
  const st=await f.stat(file).catch(()=>null)
  if(url.hostname==='asset'){
    const current=mediaMap.get(key)
    if(!current)return missingSource(key)
    if(current.changed||current.offline||mediaFile(current,type)!==file)return response(404)
  }
  if(!st?.isFile()||!st.size)return response(404)
  let start=0,end=st.size-1,status=200
  const range=req.headers.get('range')
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m)return response(416)
    if(m[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}
    else if(m[2])start=Math.max(0,st.size-Number(m[2]))
    if(start>end||start>=st.size)return response(416)
    status=206
  }
  const headers:Record<string,string>={'Content-Length':String(end-start+1),'Content-Type':mimetypes[ext(file)]||'application/octet-stream','Accept-Ranges':'bytes','Access-Control-Expose-Headers':'Content-Range, Accept-Ranges','Access-Control-Allow-Origin':'*','Cross-Origin-Resource-Policy':'cross-origin','Cache-Control':type==='thumb'||type==='strip'?'private, max-age=86400':'no-store','X-Content-Type-Options':'nosniff'}
  if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${st.size}`
  if(req.method==='HEAD')return new Response(null,{status,headers})
  const stream=fs.createReadStream(file,{start,end,highWaterMark:256*1024})
  const cancel=()=>stream.destroy()
  req.signal.addEventListener('abort',cancel,{once:true});stream.once('close',()=>req.signal.removeEventListener('abort',cancel))
  if(req.signal.aborted)stream.destroy()
  return new Response(Readable.toWeb(stream,{strategy:{highWaterMark:2}}) as any,{headers,status})
}
let recipeProof:AbortController|undefined
async function choose(kind:string,defaultPath?:string){
  const dir=kind==='dir',open=kind==='project',captions=kind==='captions',brief=kind==='brief'
  const filters=dir?[]:open?[{name:'帧序工程',extensions:['zxproj']}]:captions?[{name:'字幕',extensions:['srt','vtt']}]:brief?[{name:'剧本和分镜文本',extensions:['txt','md','csv','srt','tsv','xlsx','docx']}]:[{name:'媒体',extensions:allowedMedia}]
  const r=await dialog.showOpenDialog(win!,{title:dir?'选择文件夹':open?'打开帧序工程':captions?'导入字幕':brief?'读取剧本文字':'选择素材',defaultPath,properties:dir?['openDirectory','createDirectory']:kind==='files'?['openFile','multiSelections']:['openFile'],filters})
  return r.canceled?[]:r.filePaths
}
function guardSwitch(){if(series.running)throw Error('正在分集剪辑，请先在 AI 剪辑中暂停或停止');if(voice.active||micSession||micPrompt)throw Error('请先关闭配音窗口再切换工程');if(jobs.busy)throw Error('仍有后台任务，完成或取消后再切换工程')}
async function openProject(file:string){
  guardSwitch();return projects.open(file)
}
function startImport(paths:string[],place=false){
  if(!paths.length)return null
  projects.require()
  const epoch=projects.epoch,perm=external.permission
  return rememberJob(jobs.start('import','导入素材',async j=>{
    assert(projects.epoch===epoch,'工程已切换')
    const result=await media.import(paths,j,place)
    await includeImport(perm,result.ids)
    return result
  }))
}
function assetFor(id:string){const a=projects.require().media.find(x=>x.id===id);if(!a)throw Error('未找到素材');return a}
import {monitorURL as dataUri} from './monitor-png'
async function readTextFile(file:string){
  assert((await f.stat(file)).size<8*1024*1024,'文本过长，请分段导入')
  const bytes=await f.readFile(file)
  if(bytes[0]===255&&bytes[1]===254)return bytes.toString('utf16le')
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return new TextDecoder('gb18030').decode(bytes)}
}

async function dispatch(name:string,x:any={}):Promise<any>{
  switch(name){
    case 'series':{
      assert(!projects.p,'请返回首页再管理分集任务')
      if(x.op==='history')return series.history()
      if(x.op==='open'||x.op==='show'){
        const file=await series.locate(x.id,x.index,x.kind)
        if(x.op==='open'){
          assert(x.kind==='project'&&Number.isInteger(x.index),'请选择工程')
          await openProject(file)
        }else if(x.index===undefined){
          // Only open the verified batch folder. Individual files are always revealed.
          const message=await shell.openPath(file);if(message)throw Error(message)
        }else shell.showItemInFolder(file)
        return true
      }
      return series.command(x.op,x)
    }
    case 'music-list':return music.refresh()
    case 'music-count':return music.prepare()
    case 'music-drop':{
      assert(Array.isArray(x.paths)&&x.paths.length>0&&x.paths.length<=10000&&x.paths.every((v:unknown)=>typeof v==='string'),'请拖入本机音频文件或文件夹')
      if(x.auto===true&&!await music.onlyAudioFolders(x.paths))return
      if(x.paths.length===1&&ext(x.paths[0])==='zip')return music.zip(x.paths[0])
      return music.add(x.paths,true)
    }
    case 'music-info':projects.require();return music.duration(x.id)
    case 'music-star':projects.require();return music.star(x.id,x.value===true)
    case 'music-place':{
      const perm=external.permission,before=projects.require()
      const result=await music.place(projects,x)
      if(!before.media.some(a=>a.id===result.asset))await includeImport(perm,[result.asset])
      return result
    }
    case 'music-folder':{
      projects.require()
      const error=await shell.openPath(await music.folder())
      if(error)throw Error(error)
      return
    }
    case 'music-import':{
      if(x.zip===true){
        const pick=await dialog.showOpenDialog(win!,{title:'导入 ZIP 配乐包',properties:['openFile'],filters:[{name:'ZIP 配乐包',extensions:['zip']}]})
        if(pick.canceled||!pick.filePaths.length)return
        return music.zip(pick.filePaths[0])
      }
      const dir=x.dir===true
      const files=await dialog.showOpenDialog(win!,{title:dir?'选择要复制到音乐库的文件夹':'添加音频到本机音乐库',properties:dir?['openDirectory']:['openFile','multiSelections'],filters:dir?[]:[{name:'音频',extensions:audioExt}]})
      if(files.canceled||!files.filePaths.length)return
      return music.add(files.filePaths,dir)
    }
    case 'pcm':{
      const epoch=projects.epoch
      if(!projects.p)return new Float32Array()
      try{return await audioPage(mediaMap.get(x.hash),x.page)}
      catch(e){if(epoch!==projects.epoch||!projects.p)return new Float32Array();throw e}
    }
    case 'initial':return {inSeries:series.running,snapshot:projects.p?projects.snapshot():null,prefs,recents:projects.p?projects.recents:await projects.recentCards(),tasks:jobs.tasks,info:media.info,permission:external.permission,serviceTrust:!!consent,max:win?.isMaximized(),platform:process.platform}
    case 'ready':if(!win)return;log('工作台就绪',Math.round(performance.now()-began)+'ms');if(!testing&&!win.isVisible())win.show();return
    case 'min':return win?.minimize()
    case 'max':if(win?.isMaximized())win.unmaximize();else win?.maximize();return win?.isMaximized()
    case 'quit':return win?.close()
    case 'program-list':return outputOptions()
    case 'program-start':projects.require();return prepareProgram(x)
    case 'program-flip':return flipProgram()
    case 'program-close':return closeProgram()
    case 'save-handbook':{
      const {handbookText}=await import('../core/agent-handbook')
      const body=x.scope==='skill'?editSkill:handbookText(x.scope,x.chapter)
      const name=x.scope==='guide'?'Agent 剪辑指南':x.scope==='chapter'?'使用手册 第'+x.chapter+'章':'完整使用手册'
      const pick=await dialog.showSaveDialog(win!,{title:'保存给 Agent 的说明',filters:[{name:'Markdown',extensions:['md']}],defaultPath:path.join(app.getPath('documents'),x.scope==='skill'?'SKILL.md':'帧序 '+name+'.md')})
      if(pick.canceled||!pick.filePath)return
      assert(path.extname(pick.filePath).toLowerCase()==='.md','请保存为 .md 文件')
      await atomic(pick.filePath,body)
      return path.basename(pick.filePath)
    }
    case 'save-order':{
      const bytes=writeOrder(x)
      const pick=await dialog.showSaveDialog(win!,{title:'导出剪辑方案',filters:[{name:'帧序剪辑方案',extensions:['zxorder']}],defaultPath:path.join(prefs.directory,'剪辑方案.zxorder')})
      if(!pick.filePath||pick.canceled)return
      assert(path.extname(pick.filePath).toLowerCase()==='.zxorder','请保存为 .zxorder 文件')
      await atomic(pick.filePath,bytes)
      return path.basename(pick.filePath)
    }
    case 'save-ink':{
      const bytes=(await import('../core/letter-packet')).writeInk(x)
      const pick=await dialog.showSaveDialog(win!,{title:'导出逐字动效',filters:[{name:'帧序逐字动效',extensions:['zxink']}],defaultPath:path.join(prefs.directory,'逐字动效.zxink')})
      if(!pick.filePath||pick.canceled)return
      assert(path.extname(pick.filePath).toLowerCase()==='.zxink','请保存为 .zxink 文件')
      await atomic(pick.filePath,bytes)
      return path.basename(pick.filePath)
    }
    case 'save-keys':{
      const bytes=profileText(x)
      const pick=await dialog.showSaveDialog(win!,{title:'导出快捷键方案',filters:[{name:'帧序快捷键',extensions:['zxkeys']}],defaultPath:path.join(prefs.directory,'帧序快捷键.zxkeys')})
      if(!pick.filePath||pick.canceled)return
      assert(path.extname(pick.filePath).toLowerCase()==='.zxkeys','请保存为 .zxkeys 文件')
      await atomic(pick.filePath,bytes)
      return path.basename(pick.filePath)
    }
    case 'clipboard':clipboard.writeText(String(x));return
    case 'recents':return projects.recentCards()
    case 'recent-remove':await projects.forgetRecent(x);return projects.recentCards()
    case 'choose':return (await choose('dir',x.path||prefs.directory))[0]
    case 'study':{
      guardSwitch()
      assert(!projects.p&&!startingStudy,'请回到首页再打开示例。')
      startingStudy=true
      try{
        const ticket=projects.epoch
        const trace=x?.trace===true
        const copy=await studyProject(prefs.directory,undefined,trace)
        assert(!projects.p&&projects.epoch===ticket,'示例副本已保存，新打开的工程已保留。')
        await openProject(copy)
        return trace?{pick:studyPick,project:projects.require().id}:true
      }finally{startingStudy=false}
    }
    case 'begin-cut':{
      guardSwitch()
      assert(!projects.p,'请先返回首页')
      const files=await choose('files')
      if(!files.length)return false
      guardSwitch()
      assert(!projects.p,'已打开其他工程')
      await projects.create({name:path.parse(files[0]).name.slice(0,64)||'AI 剪辑',w:1920,h:1080,fps:30,dir:prefs.directory})
      return startImport(files)
    }
    case 'create':{
      guardSwitch()
      await projects.create({...x,dir:x.dir||prefs.directory})
      if(x.direct===true){
        const p=projects.require()
        try{
          const v=await external.enable(fullEdit(p))
          if(projects.p?.id===p.id&&v.on&&v===external.permission){
            send('connection',v)
            await recordPermission('新建工程并授权外部直剪',v).catch(log)
          }
        }catch(e){send('warning','已创建工程。外部连接未开启，请在外部连接重试。'+reportError(e))}
      }
      return true
    }
    case 'open':{
      const file=x.path||(await choose('project',prefs.directory))[0]
      if(file)await openProject(file);return !!file
    }
    case 'reload':guardSwitch();projects.require();await projects.open(projects.file,true);return true
    case 'return-home':{
      const id=x.id,epoch=projects.epoch
      assert(projects.require().id===id,'当前工程已切换')
      if(voice.active||micSession||micPrompt)throw Error('请先完成配音，再返回工程选择。')
      if(jobs.busy)return {busy:true}
      await projects.serial.idle()
      if(epoch!==projects.epoch||projects.require().id!==id)throw Error('当前工程已切换')
      if(jobs.busy)return {busy:true}
      if(x.revision!==projects.require().revision)return {refresh:true}
      guardSwitch()
      await projects.close()
      returnedAt=performance.now()
      await Promise.all([projects.recentSerial.idle(),jobWrites.idle(),journal.writes.idle()])
      return {recents:await projects.recentCards()}
    }
    case 'close':guardSwitch();await projects.close();return projects.recentCards()
    case 'duplicate':{
      const dir=x.dir||(await choose('dir',prefs.directory))[0]
      if(dir)return rememberJob(jobs.start('pack',x.pack?'收集素材与工程':'另存工程',j=>projects.duplicate(String(x.name).trim().slice(0,100),dir,x.pack,j,x.includeRecords===true)))
      return
    }
    case 'history':return projects.restore(x.mode,x.revision)
    case 'edit':{
      assert(x.id===projects.p?.id,'已切换工程，请重新选择片段')
      assert(Array.isArray(x.ops)&&x.ops.every((o:any)=>!['isolate','compare-stems','spectral','channels','relink','import','addSequences','retime','portrait','deform','compound','figure','keepAudio'].includes(o.op)),'不支持的操作')
      return projects.edit(x.ops,x.label,x.revision,'本机',true,x.id)
    }
    case 'color-frame':{
      const p=projects.require(),s=active(p),c=findClip(s,x.clip)?.c,a=mediaBy(p,c?.asset)
      assert(c&&c.type==='video'&&a&&!a.offline&&!a.changed&&Number.isInteger(x.frame),'没有可用的原片画面')
      const t=c.offset+(c.freeze?0:clamp(x.frame-c.start,0,c.len-1)*c.speed/s.fps)
      return dataUri(await extractJPEG(a,t,Math.min(1300,a.w),Math.min(800,a.h),undefined,a.path,true))
    }
    case 'match-color':{
      const p=projects.require(),s=active(p)
      assert(x.id===p.id&&x.revision===p.revision&&x.sequence===s.id&&Array.isArray(x.targets)&&Number.isFinite(x.amount),'工程已更新，请重新选择片段')
      return rememberJob(jobs.start('match',x.auto?'自动白平衡':'镜头色彩匹配',j=>commitMatch(projects,p,x,j),'motion'))
    }
    case 'save-cube':{
      const p=projects.require(),c=findClip(active(p),x.clip)?.c
      assert(c&&c.type==='video','请选择一个画面片段')
      const text=await processTask<string>({mode:'grade',clip:c,luts:c.grade?.lut?{[c.grade.lut]:p.luts?.[c.grade.lut]}:{},n:33})
      const dir=path.join(path.dirname(projects.file),'调色表')
      await f.mkdir(dir,{recursive:true})
      const dest=await uniquePath(dir,'调色 '+c.name.slice(0,48)+' v'+p.revision,'.cube')
      await f.writeFile(dest,text,{flag:'wx'});browseAllowed.add(dest);return dest
    }
    case 'import-cube':{
      const p=projects.require(),s=active(p)
      const hit=findClip(s,x.clip)
      if(!hit||hit.c.type!=='video')throw Error('请选择一个画面片段')
      const v=await dialog.showOpenDialog(win!,{title:'选择本地 3D 调色表',properties:['openFile'],filters:[{name:'3D CUBE',extensions:['cube']}]})
      if(v.canceled||!v.filePaths[0])return
      const file=localPath(v.filePaths[0])
      assert((await f.stat(file)).size<96*1024*1024,'调色表文件过大')
      const data=await processTask<ColorCube>({mode:'cube',file})
      const key=shortHash(data.data)
      return projects.edit([{op:'lut',key,data},{op:'set',id:hit.c.id,patch:{grade:{...flat,...hit.c.grade,lut:key}}}],'导入调色表 '+data.name,p.revision,'本机',true,p.id)
    }
    case 'media-info':return media.info
    case 'drop':{
      if(!projects.p)guardSwitch()
      if(!Array.isArray(x.paths))throw Error('请选择本地文件')
      const file=x.paths.find((a:string)=>ext(a)==='zxproj')
      if(file){await openProject(file);return}
      if(!projects.p){const base=path.parse(x.paths[0]).name;await projects.create({name:base,w:1920,h:1080,fps:30,dir:prefs.directory})}
      return startImport(x.paths,x.place)
    }
    case 'import':return startImport(await choose(x.dir?'dir':'files'),x.place)
    case 'proxy':await media.ensure(x.ids.map(assetFor),true);return
    case 'sync-sound':{
      const p=projects.require()
      assert(p.revision===x.revision&&p.active===x.sequence,'工程已经切换，请重新选择片段')
      return jobs.start('sync','同步录音与机位',async j=>x.together?startingTogether(p,x.input,x.reference):measureAlignment(p,x.input,x.reference,j),'heavy')
    }
    case 'voice-analyze':{
      const p=projects.require()
      assert(p.revision===x.revision&&p.active===x.sequence&&p.id===x.project,'工程已经修改，请重新打开对话导播。')
      return jobs.start('voice-analyze','对话导播',j=>analyzeVoices(p,active(p),x.settings,j),'heavy')
    }
    case 'voice-commit':{
      const t=jobs.all.get(x.job)?.state,p=projects.require()
      if(t?.state!=='done'||t.kind!=='voice-analyze'||!t.result?.cuts)throw Error('请先分析各路发言。')
      const r=t.result as VoiceSheet
      assert(p.revision===r.revision&&p.active===r.sequence&&p.id===r.project,'工程已有修改，请重新分析。')
      await cameraFiles(p,active(p),r.settings)
      const seq=programCut(active(p),r.settings,x.cuts,'对话导播 · '+(p.revision+1))
      return projects.edit([{op:'addSequences',sequences:[seq]}],'按发言切换机位',p.revision,'本机',true,p.id)
    }
    case 'sync-create':{
      const t=jobs.all.get(x.job)?.state,p=projects.require()
      if(t?.state!=='done'||t.kind!=='sync'||!t.result?.lines)throw Error('请先分析同期声')
      const seq=buildAligned(p,t.result,x.options)
      const files=p.media.filter(a=>seq.tracks.some(t=>t.clips.some(c=>c.asset===a.id))).map(a=>({...a}))
      await checkAssets(files)
      assert(files.every(a=>!a.offline&&!a.changed),'原片已变动，请重新分析。')
      return projects.edit([{op:'addSequences',sequences:[seq]}],'建立同期声时间线',p.revision,'本机',true,p.id)
    }
    case 'scan-links':{
      const p=projects.require(),dir=(await choose('dir'))[0]
      if(!dir)return
      assert(projects.p===p,'工程已有变动，请重试')
      return jobs.start('locate','查找原片',j=>scanRelinks(p,dir,j))
    }
    case 'commit-links':{
      const state=jobs.all.get(x.task)?.state
      if(state?.kind!=='locate'||state.state!=='done'||!state.result?.rows||!Array.isArray(x.ids))throw Error('请先查找素材')
      return jobs.start('relink','批量重连原片',j=>applyRelinks(projects,state.result,x.ids,j))
    }
    case 'verify-pack':{
      projects.require()
      const file=projects.file
      return jobs.start('verify','核对打包素材',j=>verifyCollection(file,j))
    }
    case 'relink':{
      const old=assetFor(x.id),p=projects.require(),file=(await choose('file',path.dirname(old.path)))[0]
      if(!file)return
      const a=await probe(file)
      assert(old.kind===a.kind,'媒体类型不同，无法重连')
      const match=compatible(old,a)&&a.size===old.size&&(!old.sample||old.sample===a.sample)
      const bound=dependent(p,old)
      assert(match||!bound,'有关联的图形、合成或变速。请选择同一份原片，或先导入文件并替换所选片段。')
      if(!match||!old.sample){
        const confirm=await dialog.showMessageBox(win!,{type:'question',title:'核实原片',message:match?'此素材尚无校验指纹，确认链接到此文件吗？':'文件内容或参数不同，确认替换所有引用吗？',detail:file,buttons:['取消','确认链接'],defaultId:0,cancelId:0})
        if(confirm.response!==1)return
      }
      return projects.edit([{op:'relink',id:old.id,value:a,same:match}],'重新链接原片',p.revision,'本机',true,p.id)
    }
    case 'captions':{
      const p=projects.require(),s=active(p)
      const file=(await choose('captions'))[0];if(!file)return
      const words=parseSubtitles(await readTextFile(file)),clips=speechRows(s,words,x.at||0)
      return projects.edit([{op:'newTrack',type:'text',name:'导入字幕'},...clips.map(c=>({op:'text',start:c.start,len:c.len,text:c.text,caption:true}))],'导入 '+clips.length+' 条字幕',p.revision,'本机',true,p.id)
    }
    case 'brief':{const file=(await choose('brief'))[0];if(!file)return null;const text=['xlsx','docx'].includes(ext(file))?await office(file):await readTextFile(file);assert(text.length<=100000,'剧本超过十万字，请分集导入');return text}
    case 'frames-read':{
      const file=await dialog.showOpenDialog(win!,{title:'选择编号图片中的任意一张',properties:['openFile'],filters:[{name:'图像序列',extensions:imageExt}]})
      if(file.canceled||!file.filePaths[0])return
      return openFrames(file.filePaths[0])
    }
    case 'frames-import':{
      const p=projects.require()
      assert(p.id===x.id&&p.revision===x.revision,'工程已有修改，请重新选择图片序列')
      const input=takeFrames(x.token)
      return rememberJob(jobs.start('import','导入图片序列',j=>importFrames(projects,p,input,x,j),'heavy'))
    }
    case 'frames-cancel':return forgetFrames()
    case 'otio-read':{
      const file=await dialog.showOpenDialog(win!,{title:'导入 OpenTimelineIO 时间线',properties:['openFile'],filters:[{name:'OpenTimelineIO',extensions:['otio']}]})
      if(file.canceled||!file.filePaths[0])return
      return readOtio(projects,file.filePaths[0])
    }
    case 'otio-forget':return clearExchange()
    case 'otio-import':return importOtio(projects,x)
    case 'jianying-root':return draftRoot()
    case 'handoff-export':{
      const p=projects.require()
      assert(p.id===x.id&&p.revision===x.revision,'工程已有更改，请重新打开交接窗口')
      assert(x.target==='ae'||x.target==='jianying'||x.target==='draft','请选择交接软件')
      if(x.target==='draft')assert(typeof x.folder==='string'&&x.folder.trim(),'请选择剪映草稿位置')
      const out=x.folder||path.join(path.dirname(projects.file),'导出')
      const opts={target:x.target,source:(x.target==='ae'||x.target==='draft')&&x.source===true,
        nativeEffects:x.target==='draft'&&x.source===true&&x.nativeEffects===true}
      const snapshot=structuredClone(p)
      return rememberJob(jobs.start('exchange',x.target==='ae'?'交给 After Effects':x.target==='draft'?'生成剪映草稿':'导出剪映分镜',j=>handoff(snapshot,out,opts,j),'heavy'))
    }
    case 'otio-export':{
      const p=projects.require()
      assert(p.id===x.id&&p.revision===x.revision,'工程已有更改，请重新打开时间线交换')
      const out=x.folder||path.join(path.dirname(projects.file),'导出')
      return rememberJob(jobs.start('exchange','导出交换时间线',j=>exportOtio(p,out,!!x.full,j)))
    }
    case 'voice-activity':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程已变更，请重新选择人声轨道')
      return rememberJob(jobs.start('duck','分析人声停顿',j=>updateDialogue(projects,p,x.track,j,x.words!==false),'motion'))
    }
    case 'trace-level':{
      const p=projects.require(),s=active(p)
      assert(p.id===x.project&&x.revision===p.revision&&x.sequence===s.id,'工程已变更，请重新打开控制层')
      return jobs.start('trace-level','提取声音曲线',async j=>({trace:await traceLevels(p,s,x,j),message:'已提取声音能量'}),'motion')
    }
    case 'rhythm':{
      const p=projects.require(),s=active(p),hit=findClip(s,x.id),a=mediaBy(p,hit?.c.asset)
      if(!hit||!a||x.revision!==p.revision||x.sequence!==s.id)throw Error('工程已变更，请重新选择片段')
      return jobs.start('rhythm','分析声音节奏',async j=>{
        const rhythm=await measureRhythm(a,hit.c,s.fps,j.signal,v=>j.update(v,'请稍候 · '+Math.round(v*100)+'%'))
        return {rhythm,message:'本机节奏分析完成'}
      },'motion')
    }
    case 'template':{
      const p=projects.require()
      if(x.action==='list')return listRecipes()
      if(x.action==='read')return getRecipe(x.id)
      if(x.action==='cancel'){recipeProof?.abort();recipeProof=undefined;return}
      if(x.action==='archive')return archiveRecipe(x.id)
      if(x.action==='import'){
         const r=await dialog.showOpenDialog(win!,{title:'读取帧序模板',properties:['openFile'],filters:[{name:'帧序时间线模板',extensions:['zxtpl']}]})
         if(!r.canceled&&r.filePaths[0])return importRecipe(r.filePaths[0])
         return
      }
      if(x.action==='export'){
         const folder=(await choose('dir',prefs.directory))[0]
         if(folder)return exportRecipe(x.id,folder)
         return
      }
      assert(x.project===p.id&&x.revision===p.revision,'工程已更新，请重新打开模板')
      if(x.action==='save')return saveRecipe(p,x.options)
      if(x.action==='preview'||x.action==='focus'){
          recipeProof?.abort()
          const controller=recipeProof=new AbortController()
          try{
             const d=await getRecipe(x.id)
             if(controller.signal.aborted)return
             if(x.action==='focus')return await focusRecipe(p,d,x.choices,{signal:controller.signal,check:()=>controller.signal.throwIfAborted()})
             return await previewRecipe(p,d,x.choices,x.at,controller.signal)
          }catch(e){if(!controller.signal.aborted)throw e}
          finally{if(recipeProof===controller)recipeProof=undefined}
          return
      }
      if(x.action==='apply'){
         recipeProof?.abort()
         return rememberJob(jobs.start('template','套用时间线模板',j=>useRecipe(projects,media,p,x.id,x.choices,j),'heavy'))
      }
      throw Error('不支持的模板操作')
    }
    case 'world-fonts':return systemFonts()
    case 'letters-frame':{
        const p=structuredClone(projects.require()),s=active(p)
        assert(p.id===x.project&&p.revision===x.revision&&Number.isSafeInteger(x.frame)&&x.frame>=0,'工程已变化，请重新打开动效。')
        const title=x.id&&findClip(s,x.id)
        if(title&&title.c.type==='text')title.c.hidden=true
        if(!lengthOf(s))throw Error('当前时间线暂无背景画面')
        const rgb=await frame(p,x.frame,540)
        return 'data:image/jpeg;base64,'+rgb.toString('base64')
    }
    case 'font-sheet':return (await import('./letter-output')).requestGlyphs(x.cells)
    case 'world-plates':return previewPlates(projects.require(),x)
    case 'world-paths':return glyphs(x)
    case 'world-models':{
       const p=projects.require(),a=mediaBy(p,x.asset)
       assert(p.id===x.project&&a?.world,'三维合成已变化，请重新打开')
       return [...(await readWorld(a)).entries()]
    }
    case 'world':{
       const p=projects.require()
       assert(x.project===p.id&&x.revision===p.revision,'工程已变更，请重新打开三维合成')
       return jobs.start('world',x.id?'修改三维合成':'添加三维合成',j=>commitWorld(projects,media,p,x,j),'heavy')
    }
    case 'art-presets':return visualPresets(x.action,x.id,x.value)
    case 'art':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程已修改，请重新打开动效编辑器')
      return rememberJob(jobs.start('art',x.id?'修改动态图形':'添加动态图形',j=>commitArt(projects,media,p,x,j),'heavy'))
    }
    case 'figure':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程已变更，请重新打开图形面板')
      return commitFigure(projects,p,x)
    }
    case 'compound':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程已变更，请重新选择片段')
      return rememberJob(jobs.start('compound',x.asset?'更新复合片段':'创建复合片段',j=>commitComposite(projects,p,x,j),'heavy'))
    }
    case 'reframe':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程已变更，请重新选择片段')
      return rememberJob(jobs.start('reframe','智能构图',j=>applyFraming(projects,p,x.clip,j,x.mode),'heavy'))
    }
    case 'deform-frame':
      try{return dataUri(await meshPreview(projects.require(),x))}
      catch(e){if(reportError(e)==='操作已取消')return null;throw e}
    case 'deform-frame-stop':return stopMeshFrame()
    case 'deform':{
      const p=projects.require()
      assert(p.id===x.project&&p.revision===x.revision&&(x.mesh||x.reset),'工程已修改，请重新打开网格动画')
      stopMeshFrame()
      return rememberJob(jobs.start('deform',x.reset?'撤下网格变形':'网格动画',j=>commitMesh(projects,media,p,x,j),'heavy'))
    }
    case 'subject-stop':return stopSubject()
    case 'subject-trial-progress':return trialProgress()
    case 'subject-trial-stop':return stopTrial()
    case 'subject-trial':{
       try{return await trackingTrial(projects.require(),x)}
       catch(e){if(reportError(e)==='操作已取消')return null;throw e}
    }
    case 'subject-plate':case 'subject-pick':{
       try{return await (name==='subject-plate'?subjectFrame(projects.require(),x):subjectPick(projects.require(),x))}
       catch(e){if(reportError(e)==='操作已取消')return null;throw e}
    }
    case 'portrait-cancel':return stopPortrait()
    case 'portrait-preview':
    case 'portrait':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程有修改，请重新选择抠像片段')
      if(name==='portrait-preview')return previewPortrait(p,x)
      stopPortrait();stopSubject()
      return rememberJob(jobs.start('portrait',x.reset?'撤下抠像':x.options?.subject?'物体抠像与跟踪':'本地人像抠像',j=>commitPortrait(projects,media,p,x,j),'heavy'))
    }
    case 'retime':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程已变更，请重新打开变速面板')
      return rememberJob(jobs.start('retime',x.options.reset?'恢复原片':x.options.reverse?'倒放与变速':'曲线变速',j=>retime(projects,media,p,x.clip,x.options,j),'heavy'))
    }
    case 'catalog-index':{
      const ids=new Set(Array.isArray(x.ids)?x.ids:[])
      const list=projects.require().media.filter(a=>ids.has(a.id)&&!a.offline&&!a.changed&&(a.kind!=='audio'||x.speech))
      assert(list.length,'请先选取可读的素材，音频需要开启对白识别')
      return rememberJob(jobs.start('index','检索素材',j=>indexCatalog(list,media,j,{language:prefs.language,speech:!!x.speech,vision:!!x.vision}),'heavy'))
    }
    case 'catalog-search':{
      const epoch=projects.epoch,ids=Array.isArray(x.ids)?new Set(x.ids):undefined
      const result=await searchCatalog(projects.require().media.filter(a=>!a.offline&&!a.changed&&(!ids||ids.has(a.id))),x)
      if(epoch===projects.epoch)return result
      return
    }
    case 'source-pts':{
      const a=mediaBy(projects.require(),x.id)
      assert(a,'素材已被移除')
      return (await import('./time-index')).timestamps(a)
    }
    case 'catalog-thumb':{
      const a=assetFor(x.id)
      if(a.offline||a.changed||a.kind==='audio'||!Number.isFinite(x.point))return
      return thumbs.thumb(a,clamp(x.point,0,Math.max(0,a.duration-.001)))
    }
    case 'words':return readJson(mediaFile(assetFor(x.id),'words'),null)
    case 'psd-read':{
      const prior=projects.require()
      const choice=await dialog.showOpenDialog(win!,{title:'导入 PSD / PSB 设计稿',properties:['openFile'],filters:[{name:'RGB 8 位设计稿',extensions:['psd','psb']}]})
      if(choice.canceled||!choice.filePaths[0])return null
      assert(projects.p===prior,'工程已切换')
      return scanPSD(choice.filePaths[0])
    }
    case 'psd-cancel':return cancelPSD(x.token)
    case 'psd':{
      const p=projects.require()
      assert(p.id===x.project&&p.revision===x.revision,'工程已有新版本，请重新载入设计稿')
      return rememberJob(jobs.start('psd','导入分层设计稿',j=>importPSD(projects,p,x.options,j),'heavy'))
    }
    case 'translate':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision,'工程已更新，请重新选择字幕')
      return rememberJob(jobs.start('translate','本地字幕翻译',j=>translatedVersion(projects,p,x,j),'heavy'))
    }
    case 'speech':return rememberJob(jobs.start('speech','离线识别字幕',j=>recognizeJob(projects,media,j,x.ids,x.clips||[],x.language||prefs.language,!!x.add,!!x.force),'heavy'))
    case 'recut-share':{
      const {client,videoIds,...q}=x
      const project=projects.require(),items=checkRequest(project,q)
      assert(!series.running&&isClient(client),'请先选择外部 Agent')
      const temporary=!external.permission.on&&Array.isArray(videoIds)&&videoIds.length>0
      const videos=temporary?visualNotes(project,q.comments):[]
      assert(!temporary||JSON.stringify(videoIds)===JSON.stringify(videos),'视频范围已变化，请重新复制意见。')
      const ids=[...new Set([...videos,...items.flatMap(item=>item.clip.asset?[item.clip.asset]:[]),...(q.source?[q.source]:[])])]
      // A temporary invitation has no general reading/editing capability. Only
      // the recut command bearing this exact ticket may return a proposal.
      const perm=external.permission.on?external.permission:await external.enable({
        on:true,ids,words:true,frames:temporary,edit:true,script:false,export:false,directOnly:true,remember:false,imports:false
      },true)
      let key=''
      try{
        assert(projects.p===project&&perm.on&&external.permission===perm,'授权发生变化，请重试')
        const invitation=recuts.offer(q,perm,()=>external.permission===perm&&perm.on,temporary?videos:undefined)
        key=invitation.key
        copyTask([clientUse(client,prefs.bridge||''),invitation.text].join('\n'))
        return key
      }catch(e){
        if(key)recuts.withdraw(key)
        closeRecutBridge()
        throw e
      }
    }
    case 'recut-withdraw':recuts.withdraw(x.key);closeRecutBridge();return
    case 'recut-plan':return recuts.start(x,prefs)
    case 'recut-preview':return recuts.preview(x.id,x.selected)
    case 'recut-discard':recuts.discard(x.id);closeRecutBridge();return
    case 'recut-adopt':return recuts.adopt(x.id).finally(closeRecutBridge)
    case 'agent-plan':return orderPreview(projects.require(),x)
    case 'agent':{
      if(x.useCloud){
        const p=projects.require(),epoch=projects.epoch
        assert(!x.pace&&!(await import('../agent/pace-command')).paceHint(x.prompt),'参照剪辑全程在本机运行，请取消本次云端分析。')
        const mode=parseGoal(x,active(p)).mode
        assert(['mix','talk','shorts','story'].includes(mode),'局部修改、字幕和审片使用本机处理。请关闭本次云端分析。')
        assert(Array.isArray(x.ids)&&x.ids.length>0&&x.ids.every((id:string)=>p.media.some(a=>a.id===id&&!a.changed&&!a.offline)),'请明确选择模型可读取的素材')
        const conn=connection()
        assert(!x.sendVision||canSendImages(conn.provider,conn.model),'当前模型不接受缩略图，请选择视觉模型或关闭发送画面。')
        const what=['剪辑要求和候选片段的时长',...(x.sendText?['所选素材的转写文字']:[]),...(x.sendVision?['最多 '+prefs.maxFrames+' 张选中素材的缩略图']:[])]
        if(x.reviewSource===true){
          assert(x.sendText===true||x.sendVision===true,'请先选择允许复审的内容')
          what.push('额外复审选段（仅所选原片的相对顺序、时长'+(x.sendText?'、对应转写节选':'')+(x.sendVision?'、累计最多 12 张原片小图':'')+'）')
        }
        const scope=sendScope(p,epoch,conn,x,prefs.maxFrames),rev=consentRevision
        const prior=covers(consent,scope)
        if(!prior){
          const a=await dialog.showMessageBox(win!,{type:'question',title:'本次模型授权',message:'允许将所选内容发送给 '+conn.model+' 吗？',
            detail:'接收方 '+conn.url+'\n'+x.ids.length+' 份素材。发送'+what.join('、')+'。\n每个任务至多 '+scope.budget+' 次请求，按服务方规则计费。不会发送原文件或整条时间线。\n仅在本工程此次打开期间复用，换模型、选材超出范围或增加发送内容将重新确认。',checkboxLabel:'本次打开期间，记住同一模型和选材范围',checkboxChecked:true,buttons:['取消','允许分析'],defaultId:0,cancelId:0})
          if(a.response!==1)return null
          assert(looksCurrent(),'授权期间工程或模型配置发生变化，请重新授权')
          if(a.checkboxChecked){consent=scope;send('service-trust',true)}
        }
        await recordPermission(prior?'复用本次模型授权':'模型分析',{origin:new URL(conn.url).origin,model:conn.model,scope:x.ids,fields:what,budget:scope.budget})
        function looksCurrent(){return projects.epoch===epoch&&projects.p?.revision===p.revision&&rev===consentRevision&&prefs.url===conn.url&&prefs.model===conn.model}
        assert(looksCurrent(),'工程或模型配置发生变化，请重新授权')
      }
      return startAgent(x)
    }
    case 'agent-copy':{
      const p=projects.require(),epoch=projects.epoch
      const valid=()=>projects.epoch===epoch&&p.id===x.project&&projects.p?.revision===x.revision&&projects.p?.active===x.sequence
      assert(valid()&&isClient(x.client),'工程或 Agent 已切换，请重新复制')
      assert(!series.running&&!recuts.guarded&&!external.recutOnly,'请先结束当前批次或局部重剪')
      const existing=external.permission
      assert(JSON.stringify(existing)===JSON.stringify(x.access),'授权范围已变化，请核对后重新复制')
      const fresh=!existing.on
      const ids=new Set<string>(Array.isArray(x.ids)?x.ids:[])
      const selection=fullEdit(p).ids.filter(id=>ids.has(id))
      assert(selection.length===ids.size&&(selection.length||lengthOf(active(p))),'请先导入可用素材，或重连离线的原片')
      // One gesture enables the project workflow. A deliberately narrower grant stays narrow.
      const request=String(x.prompt||'').slice(0,8000)
      const complete=fullEdit(p).ids.length===(fresh?selection:existing.ids).length
      const library=complete&&(fresh||existing.imports&&existing.words&&existing.edit)&&direction(request).music!=='off'?music:undefined
      if(library)await library.prepare()
      assert(valid()&&existing===external.permission&&JSON.stringify(existing)===JSON.stringify(x.access),'素材已变化，请重新复制')
      const access=fresh?await external.enable({...fullEdit(p),ids:selection,remember:false,imports:complete,export:x.movie===true}):existing
      try{
        assert(valid()&&access.on&&access===external.permission,'工程或授权已变化，请再试一次')
        const text=agentBrief({project:p.id,sequence:p.active,client:x.client,bridge:prefs.bridge||'',access,
          prompt:request,library:!!library,movie:x.movie===true,captions:x.captions===true,speech:prefs.asrReady!==false,record:prefs.recordProcess!==false})
        copyTask(text)
        external.task=new DirectTask(request,library,true,access)
      }catch(e){
        if(fresh&&external.permission===access){await external.stop();send('connection',external.permission)}
        throw e
      }
      if(fresh){
        send('connection',access)
        await recordPermission('复制外部直剪任务 · 仅本次',access).catch(log)
      }
      return true
    }
    case 'external':{
      const p=projects.require()
      if(x.project!=null)assert(x.project===p.id&&(!x.on||x.revision===p.revision),'工程已经变化，请重新确认授权范围')
      const perm=await external.enable(x)
      send('connection',perm)
      await recordPermission(perm.on?'开启外部连接':'关闭外部连接',perm).catch(log)
      return perm
    }
    case 'external-clear':{
      assert(!series.running,'请先停止当前批量剪辑，再清除授权')
      forgetSession()
      const perm=await external.clearAll()
      send('connection',perm)
      await recordPermission('已收回所有工程的外部授权',{}).catch(log)
      return perm
    }
    case 'service-clear':forgetSession();return true
    case 'permission-file':{
      const file=path.join(cfg.data,'授权记录.jsonl')
      if(!await exists(file))throw Error('本机尚无授权记录')
      shell.showItemInFolder(file);return
    }
    case 'list-models':return listModels(readConnection(x,true))
    case 'test-model':{
      const conn=readConnection(x),{model,url}=conn
      const origin=new URL(url).origin
      const a=await dialog.showMessageBox(win!,{type:'question',title:'测试模型连接',message:'向 '+origin+' 发送一次文本测试？',
        detail:'使用 '+model+'。只发送固定的 JSON 回答要求。不会发送当前工程、文件路径、素材、对白或剪辑指令。服务方可能按一次短请求计费。',buttons:['取消','发送测试'],defaultId:0,cancelId:0})
      if(a.response!==1)return null
      const {testChat}=await import('../agent/brain')
      await recordPermission('测试模型',{origin,model,fields:['固定测试文本']})
      const result=await testChat(conn)
      return {...result,origin,model}
    }
    case 'settings':return updatePrefs(x)
    case 'verify-install':{
      assert(packaged,'安装文件校验适用于发行目录')
      const pending=jobs.tasks.find(t=>t.kind==='verify-install'&&['running','queued'].includes(t.state))
      return pending?.id||jobs.start('verify-install','校验程序与模型',j=>verifyPackage(root,j.signal,(q,d)=>j.update(q,d)),'installation')
    }
    case 'capabilities':return {compute:computeInfo(),gpu:await gpu(),usage:await dirSize(cfg.cache),...await modelStatus()}
    case 'install-model':{
      assert(!installingPack,'正在安装模型，请稍候')
      installingPack=true
      try{
        const pick=await dialog.showOpenDialog(win!,{title:'选择帧序离线模型包',properties:['openFile'],filters:[{name:'帧序离线模型包',extensions:['zxmodel']}]})
        if(pick.canceled||!pick.filePaths.length)return
        let last=-1
        const result=await installModel(pick.filePaths[0],(n,total,id)=>{
          const pct=Math.floor(n/total*100)
          if(pct!==last){last=pct;send('model-progress',{id,pct})}
        })
        const capabilities=await modelStatus()
        Object.assign(prefs,capabilities)
        send('model-capabilities',capabilities)
        return {...result,...capabilities}
      }finally{installingPack=false}
    }
    case 'clear-cache':{
      const result=await media.clearUnused()
      const freed=await proof.trim()+await playingCache.trim()
      return {...result,freed:result.freed+freed}
    }
    case 'unload':assert(!jobs.tasks.some(t=>['agent','index'].includes(t.kind)&&['running','paused'].includes(t.state)),'有剪辑任务正在使用模型');releaseIdle();return
    case 'task':return jobs.control(x.id,x.action)
    case 'tasks':return jobs.tasks
    case 'archive':return getArchive()
    case 'play-state':if(projects.p&&x?.id===projects.p.id)playing=x.playing===true;return
    case 'process-list':return journal.list()
    case 'process-detail':return journal.detail(x.id)
    case 'process-stage':return journal.show(x.id,x.index)
    case 'process-picture':return journal.picture(x.id,x.index,x.at)
    case 'process-stop':return journal.cancelViewer()
    case 'process-restore':{
      assert(projects.require().id===x.project,'工程已切换，请重新选择')
      assert(!voice.active&&!micSession&&!micPrompt,'请先完成配音')
      return journal.restore(x.id,x.index,x.revision)
    }
    case 'process-refill':return journal.refill(x.id)
    case 'process-forget':{
      assert(x.confirm===true&&projects.require().id===x.project,'请选择要移除的过程记录')
      await journal.forget(x.id)
      return true
    }
    case 'review-info':
    case 'review-decision':{
      const p=projects.require(),file=projects.file,epoch=projects.epoch
      assert(/^[a-f0-9]{16}$/.test(x.task),'无效任务编号')
      const row=await readJson<any>(path.join(jobFile(),p.id,x.task+'.json'),null)
      const t=jobs.all.get(x.task)?.state||row?.task
      const job=jobMeta.get(x.task)||row
      assert(t&&t.id===x.task&&job?.project===p.id&&job?.file.toLowerCase()===file.toLowerCase(),'此任务不属于当前工程')
      if(name==='review-decision'){
        const v=await decide(p,file,t,x,()=>epoch===projects.epoch)
        browseAllowed.add(v.sheet);return v
      }
      const v=await signoffInfo(p,file,t,x.index)
      for(const old of v.decisions)if(typeof old.sheet==='string'&&path.dirname(old.sheet)===path.join(path.dirname(file),'审片')&&ext(old.sheet)==='txt')browseAllowed.add(old.sheet)
      return v
    }
    case 'export-presets':return savedPresets()
    case 'export-preset':return updatePreset(x)
    case 'batch':{
      const p=projects.require(),file=projects.file
      let batch
      if(x.resume){
        assert(/^[a-f0-9]{16}$/.test(x.resume),'队列编号无效')
        const row=await readJson<any>(path.join(jobFile(),p.id,x.resume+'.json'),null)
        const task=jobs.all.get(x.resume)?.state||row?.task
        const meta=jobMeta.get(x.resume)||row
        assert(task&&task.id===x.resume&&meta?.project===p.id&&meta.file.toLowerCase()===file.toLowerCase(),'只能继续当前工程的队列')
        batch=resumeBatch(p,task,x.folder)
      }else batch=queueState(p,x)
      const id=jobs.start('batch','批量导出 '+batch.rows.length+' 项',j=>processQueue(p,batch,j,saveJob),'heavy')
      jobs.all.get(id)!.state.result={batch}
      return rememberJob(id)
    }
    case 'export':{
      const p=projects.require();const dir=x.folder||path.join(path.dirname(projects.file),'导出')
      return rememberJob(jobs.start('export','导出 '+(x.name||active(p).name),j=>render(p,x,dir,j),'heavy'))
    }
    case 'film-screen-stop':{
      if(filmView&&x.ticket===filmView.ticket)filmView.reader.abort()
      return true
    }
    case 'film-screen':{
      const p=projects.require(),s=active(p),epoch=projects.epoch
      assert(p.id===x.project&&s.id===x.sequence&&p.revision===x.revision,'工程已变化，请重新定位')
      assert(typeof x.ticket==='string'&&x.ticket.length<=80,'需要预览编号')
      filmView?.reader.abort()
      const reader=new AbortController()
      filmView={ticket:x.ticket,reader}
      try{
        const screen=await import('./screen')
        const data=await screen.screen(p,s,{...x,pictures:true,limit:1},reader.signal)
        assert(projects.epoch===epoch&&projects.p?.revision===x.revision&&active(projects.require()).id===s.id,'时间线已变化')
        return data
      }finally{if(filmView?.reader===reader)filmView=undefined}
    }
    case 'audit':{
      const p=structuredClone(projects.require());await checkAssets(p.media);return audit(p)
    }
    case 'track-poster':{
      const p=projects.require(),s=active(p),hit=findClip(s,x.clip)
      if(hit?.c.adjustment){
        const below=s.tracks.slice(s.tracks.indexOf(hit.track)+1)
        const dependencies=s.tracks.filter(t=>!below.includes(t)&&below.some(q=>q.matte?.source===t.id)).map(t=>({...t,hidden:true,muted:true}))
        const cut={...s,tracks:[...dependencies,...below]}
        const at=hit.c.start+clamp(Math.round(x.at||0),0,hit.c.len-1)
        return 'data:image/jpeg;base64,'+(await frame(p,at,680,undefined,cut)).toString('base64')
      }
      return trackPoster(p,x.clip,x.at)
    }
    case 'voice-access':{
      const p=projects.require()
      assert(win&&!micPrompt&&!voice.active,'请先完成当前录音')
      micPrompt=true
      try{
        const answer=await dialog.showMessageBox(win!,{type:'question',title:'本次配音授权',message:'允许帧序连接麦克风？',detail:'仅在本次配音窗口中读取麦克风电平。点「开始录制」后写入当前工程旁的 WAV 文件。关闭窗口即断开麦克风。不会发送录音到网络。',buttons:['取消','允许本次使用'],cancelId:0,defaultId:0})
        if(answer.response!==1||projects.p?.id!==p.id)return ''
        await recordPermission('本机配音 · 连接麦克风',{scope:'audio'})
        micSession=uid();micTime=Date.now()+15000
        return micSession
      }finally{micPrompt=false}
    }
    case 'voice-ready':assert(x.session&&x.session===micSession,'录音授权已过期');micTime=0;return true
    case 'voice-off':if(x.session===micSession)resetMic();return
    case 'voice-begin':assert(x.session&&micSession===x.session,'请在配音窗口允许本次录音');return voice.begin(x)
    case 'voice-block':return voice.push(x.token,x.order,x.data)
    case 'voice-end':{
      const result=await voice.finish(x.token)
      if(result)browseAllowed.add(result.file)
      return result
    }
    case 'isolate-listen':return previewSplit(projects.require(),x).catch(e=>{if(/已取消/.test(e.message))return null;throw e})
    case 'isolate-stop':return stopSplit()
    case 'isolate-apply':{
      const p=projects.require()
      assert(p.id===x.project&&p.revision===x.revision&&active(p).id===x.sequence,'工程已变化，请重新选择分离片段')
      stopSplit()
      if(typeof x.original==='boolean'){
         const title=x.original?'切回原声':'使用分轨'
         const saved=await projects.edit([{op:'compare-stems',id:x.id,original:x.original}],title,p.revision,'本机',true,p.id)
         return {ids:saved.ids,message:title}
      }
      return jobs.start('isolate','人声与分轨',j=>commitSplit(projects,p,x.request,j),'normal')
    }
    case 'spectrum':return previewAudio(projects.require(),x)
    case 'spectrum-stop':return stopSpectrum()
    case 'spectrum-apply':{
      const p=projects.require()
      assert(p.id===x.project&&p.revision===x.revision&&active(p).id===x.sequence,'工程已变化，请重新打开修音')
      return jobs.start('spectral',x.restore?'恢复原声':'频谱修音',j=>commitSound(projects,p,x.request,j,!!x.restore),'normal')
    }
    case 'channel-sample':return channelSample(projects.require(),x)
    case 'stop-channel-sample':return stopChannelSample()
    case 'channels':{
      const p=projects.require()
      assert(p.revision===x.revision&&active(p).id===x.sequence,'工程已变化，请重新选择音轨')
      return jobs.start('channels','提取内嵌音轨',j=>extractChannels(projects,p,x.request,j),'normal')
    }
    case 'roto':{
      const p=projects.require(),s=active(p)
      assert(p.revision===x.revision&&s.id===x.sequence,'工程已变化，请重新定位蒙版')
      return jobs.start('roto','跟踪分层蒙版',j=>analyzeRoto(p,s,x.id,x.at,x.layer,x.direction,!!x.flex,j),'motion')
    }
    case 'camera-fit':{
      assert(Array.isArray(x?.pins)&&x.pins.length<=1000&&x.o,'请检查相机标记。')
      return processTask({mode:'camera-fit',pins:x.pins,o:x.o})
    }
    case 'camera-detect':{
      const p=projects.require(),s=active(p)
      assert(p.revision===x.revision&&s.id===x.sequence,'工程已改变，请重新定位镜头。')
      return jobs.start('plane','查找矩形',async j=>(await import('./locate')).locateRect(p,s,x.id,x.at,j),'motion')
    }
    case 'camera-track':{
      const p=projects.require()
      assert(p.revision===x.revision&&active(p).id===x.sequence,'工程已变化，请重新标记平面。')
      return jobs.start('plane','跟踪相机参考平面',j=>cameraTrack(p,x.id,x.at,x.quad,j),'motion')
    }
    case 'plane':{
      const p=projects.require()
      assert(p.revision===x.revision&&active(p).id===x.sequence,'工程已变化，请重新定位角点')
      return jobs.start('plane','四角平面跟踪',j=>analyzePlane(p,x.id,x.bg,x.at,x.quad,j),'motion')
    }
    case 'pace-scan':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision&&x.sequence===active(p).id,'工程已变化，请重新选择参考片。')
      return jobs.start('scenes','测量参考片',async j=>(await import('./pace')).scanChart(p,x.id,j),'motion')
    }
    case 'pace-pick':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision&&x.sequence===active(p).id,'工程已变化，请重新选择素材。')
      return jobs.start('scenes','预选镜头',async j=>(await import('../agent/pace')).chooseShots(p,x.spec,j),'motion')
    }
    case 'pace-refine':return (await import('./pace')).refineChart(projects.require(),x.id,x.sheet)
    case 'pace-get':return (await import('./pace')).getChart(projects.require(),x.id,x.key,x.policy)
    case 'pace-save':{
      const p=projects.require()
      assert(p.id===x.project,'工程已切换，请重新选择节奏表。')
      const sheet=(await import('../core/pace')).readPace(x.sheet)
      const dir=path.join(path.dirname(projects.file),'节奏表')
      await f.mkdir(dir,{recursive:true})
      const dest=await uniquePath(dir,'参考节奏 '+sheet.rows.length+'镜 '+sheet.length+'帧','.zxpace')
      await f.writeFile(dest,JSON.stringify(sheet),{flag:'wx'})
      browseAllowed.add(dest)
      return dest
    }
    case 'pace-open':{
      const r=await dialog.showOpenDialog(win!,{title:'导入节奏表',properties:['openFile'],filters:[{name:'帧序节奏表',extensions:['zxpace']}]})
      if(r.canceled||!r.filePaths[0])return
      const src=localPath(r.filePaths[0])
      assert(ext(src)==='zxpace'&&(await f.stat(src)).size<=2*1024**2,'请选择 2 MB 以内的帧序节奏表。')
      const data=JSON.parse((await f.readFile(src,'utf8')).replace(/^\uFEFF/,''))
      return (await import('../core/pace')).readPace(data)
    }
    case 'scenes':{
      const p=projects.require()
      assert(p.revision===x.revision&&active(p).id===x.sequence,'工程已变化，请重新选择片段。')
      return jobs.start('scenes','镜头检测',async j=>(await import('./scenes')).analyzeScenes(p,x.id,j),'motion')
    }
    case 'commit-scenes':{
      const p=projects.require(),s=active(p),hit=findClip(s,x.clip),a=mediaBy(p,hit?.c.asset)
      assert(p.id===x.id&&p.revision===x.revision&&s.id===x.sequence&&a&&hit&&a.kind==='video'&&!hit.track.locked&&!hit.c.locked,'请重新选择要处理的片段。')
      assert(Object.hasOwn(sceneModes,x.mode)&&Array.isArray(x.rows)&&x.rows.length<=4999,'切点列表已失效。')
      const ops=sceneOperations(hit.c,a,s,x.rows,x.mode,!!x.protect)
      return projects.edit(ops,'镜头检测 · '+sceneModes[x.mode as keyof typeof sceneModes],p.revision,'本机',true,p.id)
    }
    case 'scene-points':return (await import('./scenes')).readSceneJob(projects.require(),x.id,x.key)
    case 'steady':{
      const p=projects.require()
      assert(p.revision===x.revision&&active(p).id===x.sequence,'工程已变化，请重新选择要稳定的片段。')
      return jobs.start('steady','画面防抖',async j=>(await import('./steady')).analyzeSteady(p,x.id,!!x.bg,j),'motion')
    }
    case 'steady-path':{
      const p=projects.require(),s=active(p),c=findClip(s,x.id)?.c,a=mediaBy(p,c?.asset)
      assert(c&&a,'请重新选择要稳定的片段。')
      const {steadyKey,previous}=await import('./steady')
      assert(steadyKey(a,c,s.fps,!!x.bg)===x.key,'片段范围已改变，请重新分析。')
      const result=await previous(a,x.key)
      assert(result,'稳像缓存未找到，请重新分析。')
      return result
    }
    case 'track':{
      const p=projects.require()
      assert(p.revision===x.revision&&active(p).id===x.sequence,'工程已变更，请重选目标')
      return jobs.start('track','运动跟踪',j=>analyzePath(p,x.clip,x.at,x.box,x.hz,j),'motion')
    }
    case 'face-areas':{
      const p=projects.require(),s=active(p),c=findClip(s,x.clip)?.c,a=mediaBy(p,c?.asset)
      assert(c&&a&&p.revision===x.revision&&s.id===x.sequence,'请检查片段和当前工程版本')
      return jobs.start('regions','本机检测人脸区域',j=>facePaths(s,c,a,j,x.hz),'motion')
    }
    case 'render-still':{
      const p=projects.p
      if(!p||x.revision!==p.revision||x.sequence!==p.active)return
      return proof.image(p,x.at)
    }
    case 'cancel-still':return proof.stop()
    case 'cached-pictures':{
      const p=projects.p
      if(!p||p.id!==x.project||x.revision!==p.revision||x.sequence!==p.active)return []
      const data=await playingCache.available(p)
      return projects.p===p?data:[]
    }
    case 'cache-pictures':{
      const p=projects.require()
      assert(x.project===p.id&&x.revision===p.revision&&x.sequence===p.active,'请为当前版本选择缓存范围')
      assert(!jobs.tasks.some(t=>t.kind==='playcache'&&['running','paused','queued'].includes(t.state)),'时间线正在缓存，请在任务中心查看')
      return jobs.start('playcache','缓存画面 · '+active(p).name,j=>playingCache.render(p,{lo:x.lo,hi:x.hi},x.quality,prefs.cacheLimit,j),'heavy')
    }
    case 'render-preview':{
      const p=projects.require()
      assert(x.revision===p.revision&&x.sequence===p.active,'工程已更新，请重新选择范围')
      return jobs.start('proof','合成预览 · '+active(p).name,j=>proof.clip(p,x.lo,x.hi,x.quality,j),'heavy')
    }
    case 'conform':{
      const p=projects.require()
      assert(x&&p.id===x.id&&active(p).id===x.sequence&&p.revision===x.revision,'请重新选择时间线和基准')
      return jobs.start('conform','逐帧验版',async j=>(await import('./conform')).conform(projects,x,j),'render',x)
    }
    case 'inspect':return inspect(projects,x)
    case 'inspect-sample':return sampleSignal(projects.require(),x)
    case 'inspect-release':return releaseSignal(x?.token)
    case 'conform-table':{
      const p=projects.require(),s=active(p),task=jobs.all.get(x.job)?.state
      assert(task?.kind==='conform'&&task.state==='done'&&task.result,'请先完成验版')
      const data=task.result as import('../core/conform').Comparison
      assert(p.id===data.spec.id&&s.id===data.spec.sequence&&p.revision===data.spec.revision,'时间线已更改，请重新验版')
      const dir=path.join(path.dirname(projects.file),'审片')
      await f.mkdir(dir,{recursive:true})
      const dest=await uniquePath(dir,'逐帧差异 v'+p.revision+' F'+data.start+'-'+(data.stop-1),'.csv')
      await f.writeFile(dest,(await import('../core/conform')).table(data,s.w,s.h),{flag:'wx'})
      browseAllowed.add(dest)
      return dest
    }
    case 'save-sheet':{
      const p=projects.require(),dir=path.join(path.dirname(projects.file),'审片')
      assert(x.id===p.id&&(!x.revision||x.revision===p.revision),'工程已变更，请重新打开对照画面')
      const data=Buffer.from(x.bytes)
      assert(data.length<50*1024*1024&&data.readUInt32BE(0)===0x89504e47,'复核图像数据错误')
      await f.mkdir(dir,{recursive:true})
      const dest=await uniquePath(dir,(x.batch?'多帧对照':'同帧对照')+' v'+p.revision+' F'+(Number(x.frame)||0),'.png')
      await f.writeFile(dest,data,{flag:'wx'});browseAllowed.add(dest);return dest
    }
    case 'preview-stop':monitor.stop(x?.key);exportsMap.delete(x?.key);return
    case 'preview-pixel':return monitor.pixel(x.key,x.frame)
    case 'preview-file':{
      const file=x.file
      if(typeof file!=='string'||!browseAllowed.has(file)||!['mp4','mov','webm','wav'].includes(ext(file))||!await exists(file))throw Error('没有找到已导出的媒体文件')
      if(x.key){
        const view=await monitor.open(file,x.key,x.force===true)
        exportsMap.set(x.key,view.path)
        return {url:'zxmedia://out/'+x.key+'/file',proxy:view.proxy,alpha:view.alpha,codec:view.codec}
      }
      const key=uid();exportsMap.set(key,file);return 'zxmedia://out/'+key+'/file'
    }
    case 'reveal':{
      const file=x.asset?assetFor(x.asset).path:x.file
      if(x.asset||browseAllowed.has(file)||file===projects.file||projects.recents.some(r=>r.path===file)){if(await exists(file))shell.showItemInFolder(file);else throw Error('文件不存在')}
      else throw Error('无法定位该文件')
      return
    }
    case 'folder':{
      const folder=({root:cfg.root,base:prefs.directory,project:projects.file?path.dirname(projects.file):prefs.directory,output:projects.file?path.join(path.dirname(projects.file),'导出'):prefs.directory} as Record<string,string>)[x.type]
      assert(typeof folder==='string','文件夹不可用')
      await f.mkdir(folder,{recursive:true})
      const err=await shell.openPath(folder);if(err)throw Error(err)
      return
    }
    default:throw Error('未知操作 '+name)
  }
}
function openWindow(){
  const area=screen.getPrimaryDisplay().workAreaSize
  const width=Math.min(area.width,1620),height=Math.min(area.height,1000)
  const wnd=new BrowserWindow({title:'帧序',width,height,minWidth:Math.min(1080,area.width),minHeight:Math.min(654,area.height),frame:false,show:false,backgroundColor:'#111316',autoHideMenuBar:true,
    icon:path.join(__dirname,'icon.ico'),
    webPreferences:{preload:path.join(__dirname,'preload.js'),nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:!testing,webSecurity:true,spellcheck:false,devTools:!packaged}})
  win=wnd;Menu.setApplicationMenu(null)
  if((area.width<=1560||area.height<=960)&&!testing)wnd.maximize()
  wnd.on('maximize',()=>send('max',true));wnd.on('unmaximize',()=>send('max',false))
  const page=path.join(__dirname,'index.html')
  wnd.webContents.on('will-navigate',e=>e.preventDefault())
  // The audition and any outstanding invitation belong to this renderer.
  wnd.webContents.on('did-start-navigation',(_e,_url,inPlace,main)=>{if(main&&!inPlace)invalidateRecuts()})
  wnd.webContents.on('render-process-gone',()=>invalidateRecuts())
  wnd.webContents.on('will-attach-webview',e=>e.preventDefault())
  mountProgramWindow(wnd,testing,send)
  wnd.webContents.on('render-process-gone',(_,d)=>{playing=false;resetMic();if(voice.active)void voice.finish(undefined,true).catch(log);if(!canQuit&&d.reason!=='clean-exit'){log('恢复界面',d.reason);setTimeout(()=>{if(!wnd.isDestroyed())void wnd.loadFile(page)},500)}})
  wnd.webContents.on('console-message',(event:any,...args:any[])=>{const level=event.level??args[0];if(level==='error'||level===3)log('界面',String(event.message??args[1]).slice(0,600))})
  wnd.webContents.on('before-input-event',(event,k)=>{
    if(k.type==='keyDown'&&k.control&&!k.alt&&!k.shift&&k.code==='KeyW'){
      event.preventDefault()
      if(!k.isAutoRepeat&&projects.p)wnd.close()
      return
    }
    if(k.type==='keyDown'&&k.control&&!k.alt&&['=','-','0'].includes(k.key)&&k.shift){
      event.preventDefault();wnd.webContents.setZoomFactor(k.key==='0'?1:clamp(wnd.webContents.getZoomFactor()+(k.key==='='?.1:-.1),.72,1.6))
    }
  })
  wnd.on('minimize',()=>{if(micSession)send('voice-stop',true)})
  wnd.on('close',e=>{
    if(voice.active||micSession){
      e.preventDefault()
      if(!closing){
        closing=true;send('voice-stop',true)
        const timer=setTimeout(()=>{closing=false;if(!wnd.isDestroyed())send('warning','已停止配音。请确认录音状态后再关闭窗口。')},750)
        timer.unref()
      }
      return
    }
    if(!canQuit&&!quitting){
      // The system close button, Alt+F4 and our frameless close button all
      // pass through the renderer's edit queue before closing a project.
      if(projects.p){
        e.preventDefault()
        if(!closing)send('request-home',projects.p.id)
        return
      }
      if(performance.now()-returnedAt<450){e.preventDefault();return}
    }
    if(!canQuit&&!jobs.busy&&(projects.serial.pending||projects.recentSerial.pending||jobWrites.pending||journal.writes.pending)){
      e.preventDefault()
      if(!closing){
        closing=true
        void projects.serial.idle().then(()=>Promise.all([projects.recentSerial.idle(),jobWrites.idle(),journal.writes.idle()])).finally(()=>{
          closing=false;if(!wnd.isDestroyed())wnd.close()
        })
      }
      return
    }
    if(!canQuit&&jobs.busy&&!testing){
      e.preventDefault();if(closing)return;closing=true
      void dialog.showMessageBox(wnd,{type:'warning',title:'任务尚未完成',message:'关闭后正在处理的任务将取消。',detail:'已保存的工程和原片不会受到影响。',buttons:['继续工作','取消任务并关闭'],cancelId:0,defaultId:0}).then(answer=>{
        closing=false;if(answer.response===1){canQuit=true;app.quit()}else quitting=false
      })
    }
  })
  wnd.once('ready-to-show',()=>{if(!testing){wnd.show();wnd.focus()}})
  void wnd.loadFile(page)
  wnd.on('closed',()=>{win=undefined})
}
function maybeOpen(argv:string[]){
  const f=argv.find(a=>path.isAbsolute(a)&&ext(a)==='zxproj')
  if(f)void openProject(f).catch(e=>send('warning',reportError(e)))
}
async function boot(){
  await Promise.all([applyPrefs(),projects.loadRecents(),external.stop()])
  protocol.handle('zxmedia',r=>serve(r).catch(()=>response(404)))
  const validRequest=(wc:Electron.WebContents|null|undefined,uri:string|undefined)=>!!wc&&!!win&&!win.isDestroyed()&&wc===win.webContents&&micTime>Date.now()&&!!micSession&&!!uri&&uri===wc.mainFrame.url&&uri.startsWith('file:///')
  session.defaultSession.setPermissionRequestHandler((wc,permission,respond,info)=>{
    const kind=(info as Electron.MediaAccessPermissionRequest).mediaTypes
    respond(permission==='media'&&validRequest(wc,info.requestingUrl)&&info.isMainFrame&&kind?.length===1&&kind[0]==='audio')
  })
  session.defaultSession.setPermissionCheckHandler((wc,permission,origin,info)=>permission==='media'&&validRequest(wc,info.requestingUrl)&&info.mediaType==='audio')
  session.defaultSession.on('will-download',e=>e.preventDefault())
  ipcMain.handle('studio',async(event,name,x)=>{
    if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!event.senderFrame.url.startsWith('file:///'))throw Error('请从帧序窗口操作')
    try{return await dispatch(name,x)}catch(e){if(canQuit&&reportError(e)==='操作已取消')return null;if(testing&&!projects.p)console.error('操作已切换',name);throw Error(reportError(e))}
  })
  openWindow()
  maybeOpen(process.argv)
  setTimeout(()=>{void media.clearUnused(prefs.cacheLimit).catch(log)},15000).unref()
}
if(!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',(_,argv)=>{if(win){if(win.isMinimized())win.restore();win.show();win.focus()}maybeOpen(argv)})
  app.whenReady().then(boot).catch(e=>{log('启动失败',e);dialog.showErrorBox('帧序启动失败',reportError(e));app.quit()})
  app.on('before-quit',()=>{quitting=true})
  app.on('window-all-closed',()=>app.quit())
  app.on('will-quit',()=>{canQuit=true;journal.shutdown();endPlates();clearAudio();stopSubject();stopTrial();stopPortrait();stopMeshFrame();stopSpectrum();stopSplit();stopChannelSample();proof.stop();media.reset();unload();stopAll();void external.stop()})
  process.on('unhandledRejection',e=>log('未处理的任务异常',e))
}
