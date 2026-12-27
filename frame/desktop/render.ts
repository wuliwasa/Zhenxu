
import path from 'node:path'
import fs,{promises as f} from 'node:fs'
import {Project,Sequence,OutputSettings,Report,QC,active,now,fpsRate,lengthOf,end,uid,usableName,clamp,assert,tc} from '../core/model'
import {srt} from '../core/caption'
import {bakeSequence} from '../core/rig'
import {validate} from '../core/edit'
import {audit} from '../core/quality'
import {hasOptics} from '../core/optics'
import {graph,Range,RenderPlan,chunks,num} from './graph'
import {checkAssets} from './projects'
import {Job} from './jobs'
import {cfg,ff,run,gpu,atomic,uniquePath,makeTemp,discardTemp,progressArgs,localPath,exists,publish,log} from './system'
import {deepAvailable,deepNote} from '../core/depth'
import {pixPNG} from './depth'
import {PictureScan} from './scan'
import {inputArgs} from './media'
import {measure} from './mixing'
import {labels51,fieldFilter} from '../core/spatial'
import {audioBuses,audioPass} from './audio-pass'
import {audible} from '../core/sound'
import {preRoll} from '../core/rack'
const ENC=(hw:boolean,opts:OutputSettings)=>{
  const q=opts.quality==='review'?25:opts.quality==='master'?15:19
  if(opts.codec==='prores'||opts.codec==='prores4444')return ['-c:v','prores_ks','-threads','6','-profile:v',opts.codec==='prores'?'3':'4',...(opts.codec==='prores4444'?['-alpha_bits','16']:[])]
  const cap=opts.bitrate
  const vbr=Number.isFinite(cap)&&cap&&cap>=200&&cap<=400000?Math.round(cap):0
  const key=['-g',String(Number.isInteger(opts.gop)&&opts.gop!>0&&opts.gop!<=600?opts.gop:60)]
  const rate=vbr?['-b:v',vbr+'k','-maxrate',Math.round(vbr*1.4)+'k','-bufsize',vbr*2+'k']:[]
  if(opts.format==='webm')return ['-c:v','libvpx-vp9','-threads','6','-row-mt','1','-speed','5',...key,...(vbr?rate:['-crf',String(q+9),'-b:v','0'])]
  const profile=opts.deep&&opts.codec==='hevc'?['-profile:v','main10']:[]
  if(hw)return ['-c:v',opts.codec==='hevc'?'hevc_nvenc':'h264_nvenc',...profile,'-preset',q<19?'p6':'p4','-rc','vbr',...(vbr?rate:['-cq',String(q),'-b:v','0']),'-bf','0',...key]
  return ['-c:v',opts.codec==='hevc'?'libx265':'libx264',...profile,'-threads','6','-preset',q<19?'medium':'veryfast',...(vbr?rate:['-crf',String(q)]),'-bf','0',...key]
}
export function visibleSize(s:Sequence,short=0){
  if(!short)return {w:s.w,h:s.h}
  const k=short/Math.min(s.w,s.h)
  return {w:Math.round(s.w*k/2)*2,h:Math.round(s.h*k/2)*2}
}
export async function frame(p:Project,at:number,short=540,signal?:AbortSignal,seq=active(p),png=false,alpha=false,subs=true,deep=false){
  const i=clamp(Math.round(at),0,Math.max(0,lengthOf(seq)-1))
  const dir=await makeTemp()
  try{
    const {w,h}=visibleSize(seq,short)
    const input=await graph({p,seq:bakeSequence(p,seq,i,i+1),w,h,subs,video:true,audio:false,alpha,deep,fullChroma:png},i,i+1,dir,'still')
    const {stdout}=await ff([...input,...(png?['-pix_fmt',pixPNG(alpha,deep)]:[]),'-frames:v','1','-an','-threads','2','-f','image2pipe','-vcodec',png?'png':'mjpeg','-q:v','2','pipe:1'],{signal,cwd:dir,timeout:60000,max:Math.max(100*1024*1024,w*h*(deep?9:5))})
    if(!stdout.length)throw Error('无法渲染当前帧')
    return stdout
  }finally{await discardTemp(dir)}
}
export async function verifyFile(file:string,s:Sequence,rep:Report,signal:AbortSignal,progress:(value:number)=>void,start:number,stop:number,full:boolean,video=true,deep=false,alpha=false){
  const {stdout}=await run(cfg.probe,['-v','error','-show_entries','stream=codec_type,codec_name,width,height,pix_fmt,profile,color_space,color_primaries,color_transfer,nb_frames,duration,avg_frame_rate:format=duration','-of','json',file],{signal,timeout:30000})
  const {format,streams}=JSON.parse(stdout.toString())
  const v=streams.find((s:any)=>s.codec_type==='video'),a=streams.find((s:any)=>s.codec_type==='audio')
  if((video&&!v)||(!video&&!a))throw Error('重新打开导出文件时缺少目标媒体流')
  if(video&&deep){
    const type=String(v.pix_fmt)
    assert(/p(?:10|12|16)le$/.test(type),'复检发现编码器没有保留高位深，已中止交付。请改用 ProRes 输出。')
    if(alpha)assert(type.startsWith('yuva'),'复检发现透明通道丢失')
    if(v.codec_name==='hevc')assert(v.profile==='Main 10','没有生成 HEVC Main 10 码流')
    rep.checks.push(`高位深复检 · ${v.codec_name} ${v.profile||''} · ${type} · ${v.color_space||'未标记'}`)
  }
  const secs=(stop-start)/s.fps
  rep.duration=Number(format.duration);rep.frames=Number(v?.nb_frames)||undefined
  assert(!rep.frames||rep.frames===stop-start,'导出帧数与时间线不一致，请检查原片')
  if(!Number.isFinite(rep.duration)||Math.abs(rep.duration!-secs)>(video?.1001:.05)+1/s.fps)throw Error('导出文件长度与时间线不一致')
  rep.checks.push('已重新打开成片并核对编码、帧数或时长')
  if(!full)return
  let mute:number|undefined,maxVolume='',decoded=0
  const level:{lufs?:number;peak?:number;lra?:number}={}
  const result:QC[]=[]
  function point(sec:string|number){return Math.max(start,Math.round(Number(sec)*s.fps)+start)}
  function inspect(line:string){
    measure(line,level)
    const b=/silence_start:\s*([\d.]+)/.exec(line)
    if(b)mute=point(b[1])
    const e=/silence_end:\s*([\d.]+)/.exec(line)
    if(e&&mute!=null){result.push({kind:'info',f:mute,end:point(e[1]),name:'长静音',detail:'连续两秒以上未检出有效信号'});mute=undefined}
    const peak=/max_volume: ([\d.-]+) dB/.exec(line);if(peak)maxVolume=peak[1]
  }
  const progressLine=progressArgs(progress,secs)
  const scan=new PictureScan(s,start)
  const args=['-v','info','-xerror',...inputArgs(file),'-progress','pipe:2']
  if(v)args.push('-map','0:v:0','-vf','scale=96:54:flags=fast_bilinear,format=gray','-fps_mode','passthrough','-c:v','rawvideo','-threads:v','1','-f','rawvideo','pipe:1')
  if(a)args.push('-map','0:a:0','-af','silencedetect=noise=-48dB:d=2,ebur128=peak=true:framelog=verbose,volumedetect','-f','null','-')
  await ff(args,{signal,nice:true,errLine:l=>{inspect(l);progressLine(l)},chunk:scan.write})
  if(v){
    result.push(...scan.finish());decoded=scan.count
    if(decoded!==stop-start)throw Error(`成片实际解码 ${decoded} 帧，时间线为 ${stop-start} 帧`)
    rep.frames=decoded;rep.checks.push('整片解码及黑场、白场与突变检测')
  }
  rep.measurement={audio:!!a,...level,maxDb:maxVolume?Number(maxVolume):undefined}
  if(a)rep.checks.push('音频静音检测'+(maxVolume?'，峰值 '+maxVolume+' dBFS':''))
  if(level.lufs!=null)rep.checks.push(`综合响度 ${level.lufs} LUFS · 范围 ${level.lra??'—'} LU · 真峰值 ${level.peak??'—'} dBTP`)
  if(level.peak!=null&&level.peak>0)result.push({kind:'warn',f:start,name:'真峰值较高',detail:'检测到 '+level.peak+' dBTP，建议降低总音量或使用响度规范化'})
  if(!a&&v)rep.checks.push('此片没有启用音频')
  rep.issues.push(...result.sort((a,b)=>a.f-b.f))
}
async function normalizeAudio(input:string,dest:string,target:number,samples:number,video:boolean,audioEncode:string[],flags:string[],signal:AbortSignal,report:Report){
  const filter=`loudnorm=I=${target}:LRA=11:TP=-1.5`
  const {stderr}=await ff(['-v','info',...inputArgs(input),'-vn','-af',filter+':print_format=json','-f','null','-'],{nice:true,signal})
  const match=stderr.match(/\{[\s\n]*"input_i"[^}]*\}/)
  if(!match)throw Error('未取得响度分析结果，无法完成规范化')
  const info=JSON.parse(match[0])
  const values=['input_i','input_tp','input_lra','input_thresh','target_offset'].map(x=>Number(info[x]))
  let fx='anull'
  if(values.every(Number.isFinite)&&values[0]>=-70){
    const [i,tp,lra,threshold,delta]=values
    fx=filter+`:measured_I=${i}:measured_TP=${tp}:measured_LRA=${lra}:measured_thresh=${threshold}:offset=${delta}:linear=true`
    report.checks.push('双遍响度规范化 · 处理前 '+i+' LUFS，目标 '+target+' LUFS')
  }else report.checks.push('声音过短或全程静音，跳过响度规范化')
  await ff([...inputArgs(input),...(video?['-map','0:v:0','-c:v','copy']:[]),'-map','0:a:0','-af',fx+',aresample=48000,apad=whole_len='+samples+',atrim=end_sample='+samples,...audioEncode,...flags,...(!video?['-rf64','auto']:[]),dest],{nice:true,signal})
}
function verifyPng(data:Buffer,alpha:boolean){
 assert(data.length>=26&&data.toString('ascii',12,16)==='IHDR'&&data[24]===16&&data[25]===(alpha?6:2),'PNG 的位深或透明通道与导出要求不符')
}
type Rendered={file:string;message:string;report:Report;files?:string[];subtitle?:string;logfile?:string}
export async function render(p0:Project,opts:OutputSettings,folder:string,job:Job,onProgress?:(fraction:number,detail:string)=>void,chunkLimit=18,keyframes:readonly number[]=[]):Promise<Rendered>{
  const p=structuredClone(p0);validate(p)
  const s=active(p),len=lengthOf(s)
  const startTime=Date.now()
  const [lo,hi]=opts.range||[0,len]
  assert(Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=0&&lo<hi&&hi<=len,'请检查时间线的导出范围')
  const pro=opts.format==='mov'&&(opts.codec==='prores'||opts.codec==='prores4444'),alpha=!!opts.alpha&&(opts.codec==='prores4444'&&pro||opts.format==='png'||opts.format==='frames')
  assert(pro||!['prores','prores4444'].includes(opts.codec),'请选用 MOV 封装 ProRes')
  assert(['mp4','mov','webm','wav','srt','png','frames'].includes(opts.format),'无效的导出格式')
  const dir=localPath(folder);await f.mkdir(dir,{recursive:true})
  const name=usableName(opts.name||p.name+' - '+s.name+' v'+p.revision)
  if(opts.stems){
    const tracks=s.tracks.filter(t=>!t.muted&&t.db>-60&&audible(p,t)&&t.clips.some(c=>!c.muted&&c.start<hi&&end(c)>lo&&p.media.some(a=>a.audio&&a.id===c.asset)))
    if(!tracks.length)throw Error('导出范围内没有可用的音轨')
    const files:string[]=[]
    const out=await uniquePath(dir,name+' 分轨')
    await f.mkdir(out)
    const report=audit(p,s,lo,hi)
    for(const [i,t] of tracks.entries()){
      await job.checkpoint()
      const part=await render(p,{...opts,stemId:t.id,stems:false,format:'wav',codec:'auto',alpha:false,name:String(i+1).padStart(2,'0')+' '+t.name,normalize:undefined,sidecar:false},out,job,(v,d)=>onProgress?onProgress((i+v)/tracks.length,t.name+' · '+d):job.update((i+v)/tracks.length,t.name+' · '+d))
      files.push(part.file)
      report.checks.push(t.name+' · '+(part.report.checks.find(x=>x.includes('综合响度'))||'已生成分轨音频'))
    }
    return {file:files[0],files,report,message:'已导出 '+files.length+' 条 WAV 分轨，起点与时长一致'}
  }
  const dest=await uniquePath(dir,name,'.'+opts.format)
  const caption=srt(s,lo,hi)
  if(opts.format==='srt'){
    if(!caption)throw Error('当前范围没有启用的字幕，请先添加字幕')
    await f.writeFile(dest,caption,{encoding:'utf8',flag:'wx'})
    return {file:dest,message:'字幕已保存',report:audit(p,s,lo,hi)}
  }
  await checkAssets(p.media)
  const report=audit(p,s,lo,hi)
  const blocked=report.issues.filter(x=>x.kind==='block')
  if(blocked.length)throw Error(blocked.map(x=>x.detail).slice(0,3).join('\n'))
  const deep=!!opts.deep&&deepAvailable(opts.format,opts.codec)
  if(deep){
    report.checks.push('10 位 YUV 4:4:4 合成 · SDR Rec.709 · 高精度调色')
    const note=deepNote(s,lo,hi)
    if(note)report.checks.push(note)
  }
  if(opts.format==='png'){
    const data=await frame(p,lo,0,job.signal,s,true,alpha,opts.subs,deep)
    if(deep){
      verifyPng(data,alpha);report.checks.push('16 位 PNG 通道验证通过')
      report.encoder=alpha?'PNG RGBA 16':'PNG RGB 16'
    }
    await f.writeFile(dest,data,{flag:'wx'})
    return {file:dest,report,message:'原尺寸画面已保存'}
  }
  const video=opts.format!=='wav',web=opts.format==='webm'
  const {w,h}=visibleSize(s,opts.height)
  assert(w>=16&&h>=16&&w<=8192&&h<=8192,'导出尺寸超出范围')
  const surround=opts.surround===true&&!opts.silent&&!opts.stemId&&opts.format!=='frames'
  const foldDown=!!opts.foldDown&&!surround&&!opts.silent&&!opts.stemId&&opts.format!=='frames'
  const spatial=surround||foldDown
  const mux=!!opts.mux&&['mov','mp4'].includes(opts.format)&&!opts.silent
  const progressOut=onProgress||((frac,detail)=>job.update(frac,detail))
  const update=(v:number,d:string)=>progressOut(!mux?v:v<=.9?v*.7:.94+(v-.9)*.6,d)
  const view=video?bakeSequence(p,s,lo,hi):s
  const plan:RenderPlan={p,seq:view,w,h,video,audio:false,subs:opts.subs,stemId:opts.stemId,alpha,deep,fullChroma:pro||opts.format==='frames'}
  const soundPlan={...plan,seq:s,video:false,audio:true,surround:spatial,foldDown}
  const rackFrames=Math.max(0,...s.tracks.filter(t=>!t.muted&&(!opts.stemId||t.id===opts.stemId)).map(t=>Math.ceil((preRoll(t.rack)+(spatial&&fieldFilter(t.spatial) ? .24 : 0))*s.fps)))
  const startAudio=Math.max(0,lo-rackFrames)
  const sound=audioBuses(soundPlan,startAudio,hi)
  const buses=sound.buses.filter(({track:t,batches})=>batches.some(batch=>batch.some(c=>end(c)+Math.ceil((preRoll(t.rack)+(spatial&&fieldFilter(t.spatial) ? .24 : 0))*s.fps)>lo)))
  const many=sound.many||!!rackFrames||spatial
  const audio=buses.length>0&&!(video&&opts.silent)
  if(surround&&!audio)throw Error('所选范围没有启用的声音，无法交付 5.1 总混')
  if(!audio&&!video)throw Error('所选范围没有启用的声音')
  const pieces:Range[]=video?chunks(view,lo,hi,chunkLimit,deep):[[lo,hi]],multi=pieces.length>1
  if(mux)assert(audio&&buses.length<=31,'内嵌音轨需要 1 至 31 条启用的声音轨。更多轨道请用 WAV 分轨。')
  const litAdjustment=video&&view.tracks.some(t=>!t.hidden&&t.clips.some(c=>!c.hidden&&c.adjustment&&hasOptics(c)&&c.start<hi&&end(c)>lo))
  const separate=audio&&(multi||view!==s||many||litAdjustment)
  plan.audio=audio&&!separate
  const temp=await makeTemp(dir)
  if(opts.format==='frames'){
    try{
      const last=await uniquePath(dir,name+' PNG 序列')
      const staged=path.join(temp,'frames')
      await f.mkdir(staged)
      for(const [i,[a,b]] of pieces.entries()){
        job.check()
        const args=await graph({...plan,audio:false},a,b,temp,'f'+i)
        const progress=progressArgs(x=>update(.97*(a-lo+x*(b-a))/(hi-lo),'导出 PNG 序列 · 第 '+(a-lo+Math.min(b-a,Math.round(x*(b-a))))+' / '+(hi-lo)+' 帧'),(b-a)/s.fps)
        await ff([...args,'-an','-pix_fmt',pixPNG(alpha,deep),'-c:v','png','-compression_level','3','-threads','4','-fps_mode','passthrough','-start_number',String(a-lo+1),'-progress','pipe:1',path.join('frames','F%08d.png')],{cwd:temp,signal:job.signal,nice:true,line:progress})
      }
      job.check()
      const names=await f.readdir(staged)
      assert(names.length===hi-lo,'图像序列帧数与选区不符')
      if(deep){
        for(const file of new Set([names[0],names.at(-1)!])){
          const fd=await f.open(path.join(staged,file),'r')
          try{const {buffer}=await fd.read(Buffer.alloc(32),0,32,0);verifyPng(buffer,alpha)}finally{await fd.close()}
        }
        report.checks.push('首尾帧 16 位 PNG 通道验证通过')
      }
      report.frames=names.length;report.encoder=(alpha?'PNG RGBA':'PNG RGB')+(deep?' 16':'');report.duration=names.length/s.fps
      report.checks.push('图像数量与导出帧数一致')
      await f.rename(staged,last)
      report.output=last
      return {file:path.join(last,'F00000001.png'),report,message:'已导出 '+names.length+' 张 PNG，序列从 1 开始编号'}
    }finally{await discardTemp(temp)}
  }
  const part=path.join(temp,'output.'+opts.format)
  const loud=audio&&opts.normalize&&[-14,-16,-18,-23].includes(opts.normalize)?opts.normalize:0
  const intermediate=loud?path.join(temp,'measuring'+(video?web?'.mkv':'.mov':'.wav')):part
  try{
    let hardware=video&&!web&&!pro&&opts.codec!=='cpu'&&await gpu()
    const {a:ts}=fpsRate(s.fps)
    const containerFlags=web||!video?[]:['-movflags','+faststart','-video_track_timescale',String(ts),...(opts.codec==='hevc'?['-tag:v','hvc1']:[])]
    const ab=surround?'512k':[64,96,128,160,192,224,256,320].includes(opts.audioRate||0)?(opts.audioRate+'k'):(opts.quality==='master'?'320k':'192k')
    const audioEncode=!audio?[]:!video||pro?['-c:a','pcm_s24le']:web?['-c:a','libopus','-b:a',ab]:['-c:a','aac','-b:a',ab,'-ar','48000']
    const mixRatio=separate?(video?many?.13:.05:.74):0
    const mix=separate?await audioPass(soundPlan,buses,many,startAudio,hi,temp,job,(v,msg)=>update(v*mixRatio,msg),lo):''
    if(mix&&foldDown)report.checks.push('5.1 折叠至立体声 · 中置和后方 −3 dB，低频声道不叠入')
    if(mix)report.checks.push('连续处理声音 · '+buses.length+' 条音轨，不随画面分段重启效果')
    const go=async()=>{
      const files:string[]=[]
      for(const [i,[a,b]] of pieces.entries()){
        job.check()
        const basename=multi?'part'+i+(video?web?'.mkv':'.mov':'.wav'):path.basename(intermediate)
        files.push(basename)
        const progress=(val:number)=>{
          update(mixRatio+((a-lo)+(b-a)*val)/(hi-lo)*((multi?.84:.9)-mixRatio),`${hardware?'显卡':'处理器'}渲染 ${i+1}/${pieces.length}  ·  ${tc(a+Math.round(val*(b-a)),s.fps)}`)
          if(video&&val>0)job.preview?.({phase:'render',name:s.name,frame:clamp(a+Math.round(val*(b-a))-1,a,b-1),fps:s.fps,sequence:s.id})
        }
        progress(0)
        const args=!video&&mix?['-i',mix,'-map','0:a:0']:await graph(plan,a,b,temp,'part'+i)
        if(video&&mix&&!multi){
           const index=args.filter(x=>x==='-i').length
           args.splice(args.indexOf('-filter_complex_threads'),0,'-i',mix)
           args.push('-map',index+':a:0')
        }
        if(video)args.push(...ENC(hardware,opts),'-pix_fmt',pro?(alpha?'yuva444p10le':opts.codec==='prores'?'yuv422p10le':'yuv444p10le'):deep?hardware?'p010le':'yuv420p10le':'yuv420p','-fps_mode','passthrough','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709')
        if(video&&keyframes.length){
          const times=keyframes.filter(f=>f>a&&f<b).map(f=>((f-a)/s.fps).toFixed(8))
          if(times.length)args.push('-force_key_frames',times.join(','),'-forced-idr','1')
        }
        if(audio&&!multi)args.push(...(loud?['-c:a','pcm_s24le']:audioEncode),...(!video?['-rf64','auto']:[]))
        if(multi){if(video&&!web)args.push('-video_track_timescale',String(ts))}
        else args.push(...containerFlags)
        await ff([...args,'-progress','pipe:1',basename],{signal:job.signal,cwd:temp,nice:true,line:progressArgs(progress,(b-a)/s.fps)})
      }
      if(multi){
        update(.85,'正在合并渲染片段')
        await f.writeFile(path.join(temp,'join.txt'),files.map((x,i)=>'file '+x+'\nduration '+num((pieces[i][1]-pieces[i][0])/s.fps)).join('\n')+'\n')
        await ff(['-f','concat','-safe','1','-i','join.txt',...(mix?['-i',mix,'-map','0:v:0','-map','1:a:0']:[]),'-c:v','copy',...(loud?['-c:a','pcm_s24le']:audioEncode),...containerFlags,intermediate],{signal:job.signal,cwd:temp,nice:true})
      }
    }
    try{await go()}
    catch(e){
      if(!hardware||job.signal.aborted||/Unsupported channel layout|[\[]aac @|libopus|[\[]pcm_[a-z0-9]+ @|No space left|Invalid stream specifier/i.test(String(e)))throw e
      log('硬件导出异常，回退 CPU',e);hardware=false;job.say('显卡编码未完成，已切换 CPU 重试')
      await go()
    }
    report.encoder=video?ENC(hardware,opts)[1]:'pcm_s24le'
    if(loud){
      update(.9,'复测整片响度并规范化至 '+loud+' LUFS')
      await normalizeAudio(intermediate,part,loud,Math.round(hi/s.fps*48000)-Math.round(lo/s.fps*48000),video,audioEncode,containerFlags,job.signal,report)
    }
    if(mux){
      const name='stereo.'+opts.format
      await f.rename(part,path.join(temp,name))
      const inputs=['-i',name],mapping=['-map','0:v:0','-map','0:a:0','-c:v','copy','-c:a:0','copy','-disposition:a:0','default','-metadata:s:a:0','handler_name=总混','-metadata:s:a:0','title=总混']
      const tracks=[...buses].reverse().map(b=>b.track)
      for(const [i,t] of tracks.entries()){
        await job.checkpoint()
        const stem=await render(p,{quality:opts.quality,format:'wav',codec:'auto',subs:false,qc:false,range:[lo,hi],stemId:t.id,name:'track-'+(i+1)},temp,job,(v,d)=>progressOut(.63+.24*(i+v)/tracks.length,'内嵌音轨 '+(i+1)+'/'+tracks.length+' · '+t.name))
        const title=(t.name||'音轨'+(i+1)).replace(/[\n\r\x00]/g,' ').slice(0,110),n=i+1
        inputs.push('-i',path.basename(stem.file))
        mapping.push('-map',n+':a:0','-c:a:'+n,opts.format==='mov'?'pcm_s24le':'aac',...(opts.format==='mp4'?['-b:a:'+n,ab]:[]),
          '-disposition:a:'+n,'0','-metadata:s:a:'+n,'handler_name='+title,'-metadata:s:a:'+n,'title='+title)
      }
      progressOut(.88,'封装总混和独立音轨')
      await ff([...inputs,...mapping,...containerFlags,path.basename(part)],{cwd:temp,nice:true,signal:job.signal})
      const {stdout}=await run(cfg.probe,['-v','error','-select_streams','a','-show_entries','stream=channels,sample_rate,duration:stream_disposition=default','-of','json',part],{signal:job.signal,timeout:30000})
      const streams=JSON.parse(stdout.toString()).streams
      assert(streams?.length===tracks.length+1&&streams.every((a:any,i:number)=>a.channels===(surround&&i===0?6:2)&&Number(a.sample_rate)===48000&&a.disposition.default===(i?0:1)&&Math.abs(Number(a.duration)-(hi-lo)/s.fps)<.054),'多音轨输出数量、默认轨道、采样率或时长不一致')
      if(opts.qc)await ff(['-xerror',...inputArgs(part),'-map','0:a','-vn','-f','null','-'],{nice:true,signal:job.signal})
      report.checks.push((surround?'默认 5.1 总混 + ':'默认立体声总混 + ')+tracks.length+' 条独立音轨 · '+(opts.format==='mov'?'PCM 24 位':'AAC')+(opts.qc?' · 逐轨解码通过':''))
    }
    if(surround){
      const {stdout}=await run(cfg.probe,['-v','error','-select_streams','a:0','-show_entries','stream=channel_layout,channels,sample_rate','-of','json',part],{signal:job.signal,timeout:30000})
      const stream=JSON.parse(stdout.toString()).streams?.[0]
      assert(stream&&stream.channels===6&&+stream.sample_rate===48000&&stream.channel_layout==='5.1','交付的 5.1 总混声道或采样率不正确')
      report.checks.push('5.1 总混 · 48 kHz · '+labels51+' · 已核实声道布局')
      if(!buses.some(x=>x.track.spatial&&x.track.spatial.mode!=='front'))report.issues.push({kind:'warn',f:lo,name:'环绕声未分配',detail:'当前总混仅将素材分配到前方左右声道。请在混音工作区设置空间定位。'})
    }
    update(.9,'正在重新读取成片')
    await verifyFile(part,s,report,job.signal,f=>update(.9+.095*f,'复核成片与声音'),lo,hi,opts.qc,video,deep,alpha)
    job.check()
    if(video&&opts.silent)report.checks.push('按要求导出无声视频')
    if(video&&!pro&&opts.bitrate)report.checks.push('目标码率 '+opts.bitrate+' kbps · 实际文件平均 '+Math.round((await f.stat(part)).size*8/Math.max(.01,report.duration||0)/1000)+' kbps（含全部流）')
    if(pro)report.checks.push(opts.codec==='prores'?'ProRes 422 HQ':'ProRes 4444'+(alpha?' · 透明通道':''))
    report.output=dest;report.elapsed=(Date.now()-startTime)/1000
    await publish(part,dest)
    const meta=path.parse(dest);let subtitle='',logfile=''
    try{
      if(caption&&opts.sidecar){subtitle=await uniquePath(dir,opts.subs?'独立字幕 - '+meta.name:meta.name,'.srt');await f.writeFile(subtitle,caption,{encoding:'utf8',flag:'wx'})}
      if(opts.qc){
        logfile=await uniquePath(dir,meta.name+' 审片','.txt')
        const lines=[p.name+'  /  '+s.name+'  /  v'+p.revision,'文件 '+meta.base,`${report.encoder}    ${report.frames||0} 帧    ${report.duration} 秒`,...report.checks,'',...report.issues.map(x=>tc(x.f,s.fps)+'  '+x.name+'  '+x.detail)]
        if(!report.issues.length)lines.push('本次技术检查未发现异常，内容与节奏请结合原片复核。')
        await f.writeFile(logfile,'\uFEFF'+lines.join('\r\n'),{encoding:'utf8',flag:'wx'})
      }
    }catch(e){log('附属文件生成失败',e);report.issues.push({kind:'warn',f:lo,name:'附属文件',detail:'成片已保存，但写入字幕或审片记录失败。'})}
    return {file:dest,subtitle,logfile,report,message:'已导出 '+meta.base}
  }finally{await discardTemp(temp)}
}
