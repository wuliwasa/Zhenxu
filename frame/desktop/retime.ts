
import {promises as f} from 'node:fs'
import path from 'node:path'
import {soundSeek} from './audio-seek'
import {active,Asset,assert,clamp,findClip,fpsRate,mediaBy,Project,sizeLabel,uid} from '../core/model'
import {type Warp,type WarpOptions,area,makeWarp} from '../core/retime'
import {ff,cfg,makeTemp,discardTemp,publish,uniquePath,progressArgs} from './system'
import {inputArgs,probe,Media,proxy} from './media'
import {checkAssets,Projects} from './projects'
import {processTask} from './tracking'
import {safeFolder} from './guard'
import {motionVideo} from './interpolate'
import {interpolation} from '../core/retime'
import {Job} from './jobs'
type WarpJob=Pick<Job,'signal'|'check'|'update'|'checkpoint'>
const fmt=(n:number)=>n.toFixed(11)
function remap(w:Warp,seek:number,lo:number){
 const c=w.curve,b=area(c),dt=w.span/b
 // Invert the integral on each segment. The stable root avoids cancellation near zero acceleration.
 let exp='1+(ld(0)-'+fmt(b)+')/'+fmt(c.at(-1)![1])
 for(let i=c.length-1;i>0;i--){
  const [x0,y0]=c[i-1],[x1,y1]=c[i],base=area(c,x0),delta='(ld(0)-'+fmt(base)+')'
  const root=fmt(x0)+'+2*'+delta+'/('+fmt(y0)+'+sqrt(max(0,'+fmt(y0*y0)+'+('+fmt(2*(y1-y0)/(x1-x0))+')*'+delta+')))'
  exp='if(lte(ld(0),'+fmt(area(c,x1))+'),'+root+','+exp+')'
 }
 return "setpts='st(0,(PTS*TB-("+fmt(w.first-seek)+"))/"+fmt(dt)+");(if(lt(ld(0),0),ld(0)/"+fmt(c[0][1])+","+exp+")*"+fmt(w.seconds)+"-"+fmt(lo+.000015)+")/TB'"
}
async function videoFiles(a:Asset,w:Warp,dir:string,j:WarpJob){
 const total=Math.round(w.fps*w.seconds),rate=fpsRate(w.fps),fps=rate.a+'/'+rate.b
 // Reverse buffers only one local batch at a time. Avoid unbounded memory growth for long sources.
 const batch=w.reverse?clamp(Math.floor(192*1024*1024/(a.w*a.h*4)),2,240):total
 const list:string[]=[]
 for(let i=0;i<total;i+=batch){
  await j.checkpoint()
  const count=Math.min(batch,total-i),lo=w.reverse?total-i-count:i
  const seconds=lo/w.fps,from=w.first+w.span*area(w.curve,lo/total)/area(w.curve)
  const until=w.first+w.span*area(w.curve,(lo+count)/total)/area(w.curve)
  const seek=Math.max(0,from-Math.max(.4,3/(a.fps||24)))
  const vf=['settb=AVTB',remap(w,seek,seconds),'fps='+fps+':start_time=0:round=up','tpad=stop_mode=clone:stop_duration='+fmt(Math.max(1,count/w.fps)),'trim=end_frame='+count]
  if(w.reverse)vf.push('reverse')
  vf.push('setpts=N')
  const dst='v'+list.length+'.nut'
  const title=(w.reverse?'分段倒放':'计算速度曲线')+' · '
  await ff(['-ss',fmt(seek),'-t',fmt(until-seek+Math.max(1,3/(a.fps||24))),...inputArgs(a.path,a),'-map','0:V:0','-an','-vf',vf.join(','),'-c:v','ffv1','-threads','6','-level','3','-g','1','-slicecrc','1','-fps_mode','passthrough','-progress','pipe:1',dst],
    {cwd:dir,signal:j.signal,nice:true,line:progressArgs(v=>{const pos=i+Math.round(v*count);j.update(.015+.59*pos/total,title+pos+' / '+total+' 帧')},count/w.fps)})
  list.push('file '+dst+'\nduration '+fmt(count/w.fps)+'\n')
 }
 await f.writeFile(path.join(dir,'frames.txt'),list.join(''))
 return ['-f','concat','-safe','1','-protocol_whitelist','file,pipe','-i','frames.txt']
}
export async function prepareWarp(a:Asset,w:Warp,dir:string,j:WarpJob){
 j.check()
 const video=a.kind==='video',frames=Math.round(w.fps*w.seconds)
 const out=path.join(dir,video?'time.mkv':'time.wav')
 const motion=video&&w.method&&w.method!=='hold'
 const stats=motion?await motionVideo(a,w,dir,j):undefined
 if(stats&&'say' in j&&typeof j.say==='function')j.say('已补 '+stats.interpolated+' 帧，保留 '+stats.duplicates+' 帧，保护 '+stats.cuts+' 处场景切换')
 const videoInput=video?motion?['-i','flow.nut']:await videoFiles(a,w,dir,j):[]
 const audioInput:string[]=[]
 if(a.audio){
  const src=path.join(dir,'input.f32'),dest=path.join(dir,'output.f32')
  j.update(video?.61:.02,'对齐原声采样')
  const seek=Math.max(0,Math.floor(w.first)-1),position=soundSeek(a,seek)
  const filter=[...position.initial,'aresample=48000:async=1:first_pts=0','atrim=start_sample='+Math.round((w.first-seek)*48000),'asetpts=N/SR/TB']
  await ff([...position.args,...inputArgs(a.path),'-vn','-map','0:a:0','-af',filter.join(','),'-t',fmt(w.span),'-ar','48000','-ac','2','-c:a','pcm_f32le','-f','f32le',src],{signal:j.signal,nice:true})
  await processTask({mode:'retime',src,dest,warp:w},j.signal,t=>j.update(video?.62+.12*t:.1+.6*t,'同步变速原声 · '+Math.round(100*t)+'%'))
  audioInput.push('-f','f32le','-ar','48000','-ac','2','-i','output.f32')
 }
 const fields:string[]=[]
 if(video){
  const time='N/('+fmt(w.fps)+'*TB)'
  fields.push('-map','0:v:0','-c:v','copy','-bsf:v','setts=pts='+time+':dts='+time+':duration=1/('+fmt(w.fps)+'*TB)')
 }
 if(a.audio)fields.push('-map',(video?'1':'0')+':a:0','-c:a','pcm_s24le')
 await ff([...videoInput,...audioInput,...fields,'-progress','pipe:1',out],{cwd:dir,nice:true,signal:j.signal,line:progressArgs(v=>j.update(.75+.07*v,'封装本地变速副本'),w.seconds)})
 const check=await probe(out,j.signal)
 assert(Math.abs(check.duration-w.seconds)<.005&&check.audio===a.audio,'变速副本的时长或声音不符，未应用')
 if(video){
   const {run}=await import('./system')
   const {stdout}=await run(cfg.probe,['-v','error','-protocol_whitelist','file,pipe','-select_streams','V:0','-count_packets','-show_entries','stream=nb_read_packets','-of','csv=p=0',out],{signal:j.signal})
   assert(Number(stdout.toString().trim())===frames,'副本帧数与原定帧数不符，请调整范围后重试')
 }
 return out
}
export async function retime(projects:Projects,media:Media,p:Project,clip:string,opts:WarpOptions,j:Job){
 const s=active(p),hit=findClip(s,clip)
 if(!hit||hit.c.locked||hit.track.locked)throw Error('请选择未锁定的片段')
 const {source,warp,len}=makeWarp(p,hit.c,s.fps,opts),c=hit.c,epoch=projects.epoch
 const check=async()=>{
  j.check()
  assert(projects.p?.id===p.id&&epoch===projects.epoch&&projects.p?.revision===p.revision,'工程已有修改，本次变速不会覆盖新版本')
  const a={...source};await checkAssets([a]);assert(!a.changed&&!a.offline,'请先重新链接原始素材')
 }
 await check()
 const command=(a:Asset)=>({op:'retime',id:clip,before:c.asset,asset:a.id,offset:a===source?warp.first:0,len,takeRate:opts.takeRate===true,ripple:opts.ripple})
 const title=opts.reset?'恢复原片':(warp.reverse?'倒放':'曲线变速')+(warp.method?' · '+interpolation[warp.method]:'')
 const useSource=opts.reset||!warp.method&&!warp.reverse&&warp.curve.every(t=>t[1]===1)
 const prior=useSource?source:p.media.find(a=>a.warp&&!a.offline&&!a.changed&&JSON.stringify(a.warp)===JSON.stringify(warp))
 if(prior){
  const verify={...prior};await checkAssets([verify])
  if(!verify.offline&&!verify.changed){
    await projects.edit([command(prior)],title,p.revision,'本机',true,p.id,()=>!j.signal.aborted)
    return {message:'已应用 '+title,clip,len}
  }
 }
 if(opts.ripple&&len!==c.len)assert(!hit.track.clips.some(x=>x.start>=c.start+c.len&&x.locked),'后方有锁定片段，请关闭联动或解锁后重试')
 const asset=await buildWarpAsset(projects.file,source,warp,title,j,check)
 try{
   await projects.edit([{op:'import',media:[asset]},command(asset)],title,p.revision,'本机',true,p.id,()=>!j.signal.aborted)
 }catch(e){await f.unlink(asset.path).catch(()=>{});throw e}
 void media.ensure([asset])
 return {message:'已完成'+title+' · '+len+' 帧',clip,len}
}
export async function buildWarpAsset(project:string,source:Asset,warp:Warp,title:string,j:WarpJob,check:()=>Promise<void>){
 const dir=path.join(path.dirname(project),'变速素材')
 await safeFolder(dir)
 const drive=await f.statfs(dir)
 const estimated=Math.max(warp.seconds*warp.fps*source.w*source.h*(warp.method?(warp.reverse?4:2.5):.46),0)+(warp.seconds+warp.span)*780000
 assert(drive.bavail*drive.bsize>estimated+1024**2*128,'磁盘空间不足，建议至少预留 '+sizeLabel(estimated+128*1024**2))
 const tmp=await makeTemp(dir)
 let file:string|undefined,committed=false
 try{
  const temp=await prepareWarp(source,warp,tmp,j)
  await check()
  const final=await uniquePath(dir,path.parse(source.name).name.slice(0,42)+' · '+title,path.extname(temp))
  await publish(temp,final);file=final
  const asset=await probe(file,j.signal)
  asset.warp=warp
  if(asset.kind==='video')await proxy(asset,n=>j.update(.83+.16*n,'准备变速预览 · '+Math.round(n*100)+'%'),j.signal)
  await check()
  committed=true
  return asset
 }finally{
  if(file&&!committed)await f.unlink(file).catch(()=>{})
  await discardTemp(tmp)
 }
}
