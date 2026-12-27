
import {frameBias} from '../core/pts'
import path from 'node:path'
import {availableParallelism,freemem,totalmem} from 'node:os'
import fs,{promises as f} from 'node:fs'
import {Asset,Project,clamp,uid,MediaInfo,Transcript,Word,assert,n} from '../core/model'
import {quickStill,smallPicture} from './pictures'
import {sampleId} from './integrity'
import {allowedMedia,ext,fileKey,imageExt,Projects} from './projects'
import {cfg,run,ff,lines,exists,localPath,log,progressArgs,atomic,gpu,readJson,mediaDir,reportError,dirSize,sleep} from './system'
import {Job,Jobs} from './jobs'
const rate=(v:string)=>{const [a,b]=String(v).split('/').map(Number);return n(a/(b||1))}
export async function probe(file:string,signal?:AbortSignal):Promise<Asset>{
  const fp=localPath(file),st=await f.stat(fp)
  if(!st.isFile()||!allowedMedia.includes(ext(fp))||!st.size)throw Error('不是可用的本地媒体')
  if(/\.(?:png|jpe?g)$/i.test(fp)){
    const photo=await quickStill(fp).catch(()=>undefined)
    if(photo){
       const base={path:fp,size:st.size,stamp:st.mtimeMs}
       return {id:uid(),sample:await sampleId(fp,st.size),hash:fileKey(base),...base,name:path.basename(fp),...photo}
    }
  }
  const {stdout}=await run(cfg.probe,['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration,start_time:format_tags=timecode:stream=index,channels,channel_layout,initial_padding,width,height,codec_type,codec_name,sample_rate,time_base,avg_frame_rate,r_frame_rate,duration,start_time,sample_aspect_ratio,nb_frames,color_range,color_transfer,color_space,color_primaries,pix_fmt:stream_tags=timecode,rotate,alpha_mode,language,title,handler_name:stream_side_data=rotation:stream_disposition=attached_pic,default','-of','json',fp],{signal,timeout:40000})
  const data=JSON.parse(stdout.toString())
  const v=data.streams.find((x:any)=>x.codec_type==='video'&&!x.disposition?.attached_pic)
  const a=data.streams.find((x:any)=>x.codec_type==='audio')
  const audio=data.streams.filter((x:any)=>x.codec_type==='audio').slice(0,256)
  const grid=new Map<number,number>()
  // A second, bounded audio-only read is needed only for coarse clocks
  // that do not advertise their decoded frame length in stream metadata.
  if(/\.(?:mka|mkv|webm)$/i.test(fp)&&audio.some((x:any)=>/^(?:pcm_|flac|alac|aac)/.test(x.codec_name))){
    try{
       const count=Math.min(192,Math.max(8,audio.length*8))
       const {stdout}=await run(cfg.probe,['-v','error','-protocol_whitelist','file,pipe','-select_streams','a','-read_intervals','%+#'+count,'-show_entries','frame=stream_index,nb_samples','-of','json',fp],{signal,timeout:8000,max:1048576})
       const frames=JSON.parse(stdout.toString()).frames
       for(const stream of audio){
          if(!/^(?:pcm_|flac|alac|aac)/.test(stream.codec_name))continue
          const sizes=frames.filter((r:any)=>r.stream_index===stream.index).map((r:any)=>r.nb_samples)
          const width=sizes[1]
          if(sizes.length>=4&&Number.isSafeInteger(width)&&width>=Math.max(64,n(stream.sample_rate)*.003)&&width<=65536&&sizes.slice(0,-1).every((x:number)=>x===width))grid.set(stream.index,width)
       }
    }catch{signal?.throwIfAborted()}
  }
  const streams=audio.map((r:any)=>({
    ...(grid.has(r.index)?{block:grid.get(r.index)}:{}),
    rate:Math.max(0,n(r.sample_rate)),codec:String(r.codec_name||'').slice(0,64),channels:clamp(Math.round(n(r.channels,1)),1,256),
    layout:String(r.channel_layout||'').slice(0,50),name:String(r.tags?.title||(!['SoundHandler','AudioHandler'].includes(r.tags?.handler_name)?r.tags?.handler_name||'':'')).replace(/[\u0000-\u001f]/g,' ').slice(0,96),
    ...(Number.isSafeInteger(r.initial_padding)&&r.initial_padding>0&&r.initial_padding<1e7?{priming:r.initial_padding}:{}),
    default:!!r.disposition?.default,language:String(r.tags?.language==='und'?'':r.tags?.language||'').slice(0,14),
    duration:Math.max(0,n(r.duration)),offset:n(r.start_time,n(data.format?.start_time))-n(data.format?.start_time)
  }))
  if(!v&&!a)throw Error('找不到音视频流')
  const still=imageExt.includes(ext(fp))||(ext(fp)==='gif'&&v?.nb_frames==='1')
  const duration=still?0:n(data.format?.duration,n(v?.duration,n(a?.duration)))
  if(!still&&duration<=0)throw Error('无法读取时长')
  const rot=n(v?.side_data_list?.find((x:any)=>x.rotation!=null)?.rotation,n(v?.tags?.rotate))
  const turn=Math.abs(rot)%180===90
  const w=n(v?.width),h=n(v?.height)
  if(v&&(!w||!h))throw Error('读取画面尺寸失败')
  const base={path:fp,size:st.size,stamp:st.mtimeMs}
  const fps=still||!v?0:rate(v.avg_frame_rate)||rate(v.r_frame_rate)
  return {id:uid(),sample:await sampleId(fp,st.size),hash:fileKey(base),...base,name:path.basename(file),kind:still?'image':v?'video':'audio',
    timecode:String(v?.tags?.timecode||data.format?.tags?.timecode||data.streams.find((k:any)=>k.codec_type==='data'&&k.tags?.timecode)?.tags?.timecode||'').slice(0,16)||undefined,
    tick:v&&rate(v.time_base)||undefined,colorSpace:v?.color_space||'',transfer:v?.color_transfer||'',primaries:v?.color_primaries||'',range:v?.color_range||'',pixelFormat:v?.pix_fmt||'',
    alpha:!!v&&(String(v.tags?.alpha_mode)==='1'||/^(?:yuva|gbrap|rgba|argb|bgra|abgr|ya\d|pal8)/.test(v.pix_fmt||'')),
    hdr:['smpte2084','arib-std-b67'].includes(v?.color_transfer),vfr:!!(v&&!still&&rate(v.r_frame_rate)&&Math.abs(fps-rate(v.r_frame_rate))>fps*.003),
    duration,w:turn?h:w,h:turn?w:h,fps,streams:streams.length?streams:undefined,audio:!!a,codec:v?.codec_name||'',acodec:a?.codec_name||'',rate:n(a?.sample_rate)}
}
export async function listFiles(entries:string[],signal?:AbortSignal){
  const list:string[]=[]
  const seen=new Set<string>()
  async function add(fp:string){
    if(signal?.aborted)throw Error('操作已取消')
    const tag=fp.toLowerCase()
    if(seen.has(tag))return
    seen.add(tag)
    if(list.length>=10000)throw Error('单批导入上限为 10000 个文件，请分批选择')
    const st=await f.lstat(fp).catch(()=>null)
    if(!st||st.isSymbolicLink())return
    if(st.isFile()){if(allowedMedia.includes(ext(fp)))list.push(fp);return}
    if(!st.isDirectory()||path.parse(fp).root===fp)return
    const names=await f.readdir(fp).catch(()=>[] as string[])
    for(const name of names.sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true})))if(!name.startsWith('.'))await add(path.join(fp,name))
  }
  for(const e of entries)await add(localPath(e))
  return list
}
export const mediaFile=(a:Asset,variant:string)=>{
  if(variant==='source')return a.path
  const file:Record<string,string>={proxy:a.kind==='audio'?'monitor.m4a':a.kind==='image'?'still.png':a.alpha?'alpha.webm':'proxy.mp4',thumb:'thumb.jpg',wave:'wave.json',strip:'strip.jpg',words:'speech.json',analysis:'analysis.json',tags:'tags.json'}
  if(!Object.hasOwn(file,variant))throw Error('媒体版本不存在')
  return path.join(mediaDir(a.hash),file[variant])
}
const mustConvert=(a:Asset)=>{
  if(a.hdr||(a.streams?.length||0)>1)return true
  if(a.kind==='image')return !['jpg','jpeg','png','bmp','avif','webp'].includes(ext(a.path))
  if(a.audio&&!['mp3','aac','flac','opus','vorbis','pcm_s16le','pcm_f32le','pcm_s24le'].includes(a.acodec))return true
  if(a.kind==='audio')return !['mp3','aac','wav','flac','ogg','m4a','opus'].includes(ext(a.path))
  return !['h264','vp8','vp9','av1'].includes(a.codec)||!['mp4','webm','m4v','mov'].includes(ext(a.path))
}
export const inputArgs=(file:string,a?:Asset,concurrency=3)=>['-protocol_whitelist','file,pipe','-threads',String(concurrency),...(a?.alpha&&(a.codec==='vp9'||a.codec==='vp8')?['-c:v',a.codec==='vp9'?'libvpx-vp9':'libvpx']:[]),'-i',file]
// Unspecified SDR video follows Chromium's HD matrix. Do not treat RGB stills as YUV.
export function ingestColor(a:Asset,original=true){
  if(!original||a.kind==='audio')return [] as string[]
  if(a.hdr){
    const trc=a.transfer==='arib-std-b67'?'arib-std-b67':'smpte2084'
    const range=a.range==='pc'?'full':'limited'
    return [`zscale=matrixin=2020_ncl:primariesin=2020:transferin=${trc}:rangein=${range}:t=linear:npl=100`,'format=gbrpf32le','zscale=primaries=709','tonemap=tonemap=mobius:desat=2','zscale=transfer=709:matrix=709:range=limited','format=yuv444p10le','setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited']
  }
  if(a.kind==='video'&&!a.colorSpace&&!/rgb|bgr|gbr/.test(a.pixelFormat||''))return ['setparams=colorspace=bt709']
  return []
}
const scaled=(w:number,h:number)=>`scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic,setsar=1`
export async function extractJPEG(a:Asset,time:number,maxW=480,maxH=320,signal?:AbortSignal,file=a.path,png=false,strict=false):Promise<Buffer>{
  const t=clamp(time,0,Math.max(0,a.duration-1/Math.max(1,a.fps||30)))
  const seek=a.kind==='video'?Math.floor(Math.max(0,t-.18)*4)/4:0
  const align=a.kind==='video'?`settb=1/1000000,setpts=PTS-${Math.round((t-seek)*1e6)}-${frameBias(a)},fps=30:round=up:start_time=0,`:''
  const {stdout}=await ff([...(seek>0?['-ss',seek.toFixed(6)]:[]),...inputArgs(file,file===a.path?a:undefined),'-map','0:V:0','-frames:v','1','-an','-vf',align+[...ingestColor(a,file===a.path),scaled(maxW,maxH)].join(','),'-q:v','3','-f','image2pipe','-vcodec',png?'png':'mjpeg','pipe:1'],{timeout:30000,signal,nice:true,max:48*1024*1024})
  if(!stdout.length&&time>0&&!png&&!strict)return await extractJPEG(a,0,maxW,maxH,signal,file,png) as Buffer
  if(!stdout.length)throw Error('没有取到画面')
  return stdout
}
export async function waveform(a:Asset,signal?:AbortSignal){
  const hz=8000, stride=Math.max(100,Math.ceil(a.duration*hz/36000)),peaks:number[]=[]
  let peak=0,sum=0,carry:Buffer=Buffer.alloc(0)
  await ff([...inputArgs(a.path),'-map','0:a:0','-ac','1','-ar',String(hz),'-vn','-f','s16le','pipe:1'],{signal,nice:true,chunk:chunk=>{
    const buf=carry.length?Buffer.concat([carry,chunk]):chunk
    const len=buf.length&~1
    for(let i=0;i<len;i+=2){
      peak=Math.max(peak,Math.abs(buf.readInt16LE(i)))
      if(++sum>=stride){peaks.push(Math.min(255,Math.round(peak/128)));sum=0;peak=0}
    }
    carry=Buffer.from(buf.subarray(len))
  }})
  if(sum)peaks.push(Math.min(255,Math.round(peak/128)))
  return peaks
}
export async function proxy(a:Asset,onProgress:(p:number)=>void,signal?:AbortSignal){
  const dst=mediaFile(a,'proxy')
  await f.mkdir(path.dirname(dst),{recursive:true})
  const tmp=dst+'.'+uid()+path.extname(dst)
  const execute=async(hw:boolean)=>{
    const large=a.w*a.h>2073600
    const lanes=large&&hw?clamp(Math.floor(availableParallelism()/3),3,7):3
    const args=['-filter_threads',String(Math.min(4,lanes)),...inputArgs(a.path,a,lanes)]
    if(a.kind==='video'&&a.alpha){
      const w=Math.min(a.w>=a.h?1280:720,Math.max(2,a.w)),h=Math.min(a.w>=a.h?720:1280,Math.max(2,a.h))
      args.push('-map','0:V:0','-map','0:a:0?','-vf',[...ingestColor(a),scaled(w,h).replace(':flags=bicubic',':flags=bicubic:out_color_matrix=bt709:out_range=tv'),'format=yuva420p'].join(','),'-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-sn','-dn','-g','12','-fps_mode','vfr','-c:v','libvpx-vp9','-threads','5','-deadline','realtime','-cpu-used','6','-auto-alt-ref','0','-lag-in-frames','0','-crf','19','-b:v','0','-pix_fmt','yuva420p','-c:a','libopus','-ac','2','-ar','48000','-b:a','160k')
    }else if(a.kind==='video'){
      const w=Math.min(a.w>=a.h?1280:720,Math.max(2,a.w)),h=Math.min(a.w>=a.h?720:1280,Math.max(2,a.h))
      args.push('-map','0:V:0','-map','0:a:0?','-vf',[...ingestColor(a),scaled(w,h).replace(':flags=bicubic',':flags=bicubic:out_color_matrix=bt709:out_range=tv'),'format=yuv420p'].join(','),'-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-sn','-dn','-g','12','-bf','0','-fps_mode','vfr',
        ...(hw?['-c:v','h264_nvenc','-preset','p2','-rc','vbr','-cq','22','-b:v','0']:['-c:v','libx264','-threads','5','-preset','veryfast','-crf','21']),
        '-c:a','aac','-b:a','160k','-ac','2','-ar','48000','-movflags','+faststart')
    }else if(a.kind==='audio')args.push('-vn','-map','0:a:0','-c:a','aac','-ac','2','-ar','48000','-b:a','192k')
    else args.push('-map','0:V:0','-frames:v','1','-vf','format=rgba')
    await ff([...args,'-progress','pipe:1',tmp],{signal,nice:true,line:progressArgs(onProgress,a.duration||1)})
  }
  try{
    if(a.kind==='video'&&!a.alpha&&await gpu())try{await execute(true)}catch(e){if(signal?.aborted)throw e;await execute(false)}
    else await execute(false)
    if(!((await f.stat(tmp)).size>0))throw Error('代理文件为空')
    await f.rename(tmp,dst)
  }finally{await f.unlink(tmp).catch(()=>{})}
}
export class Media {
  info:Record<string,MediaInfo>={}
  private pending=new Set<string>()
  private tiny:(()=>Promise<void>)[]=[]
  private large:(()=>Promise<void>)[]=[]
  private busy=0
  private heavyBusy=false
  private previews:(()=>Promise<void>)[]=[]
  private creating=new Set<string>()
  private transcoding=0
  private abort=new AbortController()
  private deltas:Record<string,MediaInfo>={}
  private timer?:NodeJS.Timeout
  constructor(private repo:Projects,private tasks:Jobs,private send:(v:Record<string,MediaInfo>)=>void){}
  update(a:Asset,patch:MediaInfo){
    const info=this.info[a.hash]={...this.info[a.hash],...patch}
    this.deltas[a.hash]=info
    if(!this.timer)this.timer=setTimeout(()=>{this.timer=undefined;this.send(this.deltas);this.deltas={}},70)
  }
  async import(paths:string[],job:Job,place=false){
    const p=this.repo.require(),epoch=this.repo.epoch
    const old=new Set(p.media.map(a=>a.path.toLowerCase()))
    const all=await listFiles(paths,job.signal)
    if(!all.length)throw Error('未发现支持的视频、音频或图片文件')
    const files=all.filter(fp=>!old.has(fp.toLowerCase()))
    const loaded:Asset[]=[],bad:string[]=[]
    let done=0,i=0
    await Promise.all(Array.from({length:Math.min(4,files.length)},async()=>{
      while(i<files.length){
        job.check();const k=i++,file=files[k]
        try{loaded[k]=await probe(file,job.signal)}catch(e){bad.push(path.basename(file)+' · '+reportError(e))}
        job.update(++done/Math.max(1,files.length)*.95,`正在读素材 ${done}/${files.length} · ${path.basename(file)}`)
      }
    }))
    job.check()
    assert(this.repo.epoch===epoch,'工程已切换，未提交导入')
    const media=loaded.filter(Boolean)
    if(!media.length&&!old.size)throw Error(bad.slice(0,3).join('\n')||'没有可用素材')
    if(media.length){
      const cur=this.repo.require()
      const ops:any[]=[{op:'import',media}]
      if(place)for(const a of media)ops.push({op:'add',asset:a.id})
      await this.repo.edit(ops,`导入 ${media.length} 份素材`,cur.revision,'本机',true,p.id)
      void this.ensure(media)
    }
    return {ids:media.map(a=>a.id),bad,message:`已导入 ${media.length} 份${bad.length?'，失败 '+bad.length+' 份':''}${all.length!==files.length?'，跳过已有 '+(all.length-files.length)+' 份':''}`}
  }
  reset(){
    this.abort.abort();this.abort=new AbortController();this.pending=new Set();this.creating=new Set();this.previews=[];this.tiny=[];this.large=[];this.info={};this.deltas={}
  }
  async ensure(list:Asset[],force=false){
    const signal=this.abort.signal
    let i=0
    await Promise.all(Array.from({length:Math.min(8,list.length)},async()=>{
      while(i<list.length&&!signal.aborted){
        const a=list[i++]
        if(a.offline||a.changed||this.pending.has(a.hash)||(!force&&this.info[a.hash]))continue
        const key=a.hash,dir=mediaDir(key)
        this.pending.add(key)
        try{
          await f.mkdir(dir,{recursive:true})
          const cached=await f.readdir(dir)
          if(signal.aborted)return
          const has=(v:string)=>cached.includes(path.basename(mediaFile(a,v)))
          const state={thumb:has('thumb'),proxy:has('proxy'),wave:has('wave'),strip:has('strip')?12:0,words:has('words'),analysis:has('analysis'),tags:has('tags')}
          this.update(a,state)
          if(!state.thumb&&a.kind!=='audio')this.tiny.push(async()=>{
            try{
              const img=await smallPicture(a).catch(()=>undefined)||await extractJPEG(a,Math.min(2,a.duration*.14),400,240,signal)
              if(signal.aborted)return
              await atomic(mediaFile(a,'thumb'),img);this.update(a,{thumb:true})
            }catch(e){if(!signal.aborted)this.update(a,{error:'预览图生成失败'})}
          })
          const needed=mustConvert(a)||force||cfg.autoProxy&&a.kind==='video'&&(Math.max(a.w,a.h)>1920||a.fps>60)
          const strip=()=>{
            if(state.strip||a.kind!=='video'||a.duration<2||a.duration>=150||signal.aborted)return
            this.large.push(async()=>{
              if(signal.aborted)return
              const dst=mediaFile(a,'strip'),file=dst+'.'+uid()+'.jpg'
              try{
                const preview=!!this.info[a.hash]?.proxy&&!a.alpha
                const vf=`${ingestColor(a,!preview).map(x=>x+',').join('')}fps=12/${a.duration.toFixed(6)},${scaled(128,72)},pad=128:72:(ow-iw)/2:(oh-ih)/2,tile=12x1`
                await ff([...inputArgs(preview?mediaFile(a,'proxy'):a.path),'-vf',vf,'-an','-frames:v','1','-q:v','5',file],{nice:true,signal,timeout:100000,quiet:true})
                await f.rename(file,dst);if(!signal.aborted)this.update(a,{strip:12})
              }catch{await f.unlink(file).catch(()=>{})}
            })
          }
          if(needed&&!state.proxy){
            if(!this.creating.has(key)){
              this.creating.add(key)
              const tasks=this.creating
              this.previews.push(async()=>{
                if(signal.aborted)return
                this.update(a,{busy:'生成代理',progress:0})
                try{
                  await proxy(a,p=>{if(!signal.aborted)this.update(a,{progress:p})},signal)
                  if(!signal.aborted)this.update(a,{proxy:true,error:undefined})
                }catch(e){if(!signal.aborted)this.update(a,{error:'代理失败 '+reportError(e).slice(-90)})}
                finally{
                  tasks.delete(key)
                  if(!signal.aborted){this.update(a,{busy:undefined,progress:undefined});strip()}
                }
              })
            }
          }else strip()
          if(a.audio&&!state.wave)this.large.push(async()=>{
            try{const data=await waveform(a,signal);await atomic(mediaFile(a,'wave'),JSON.stringify(data));this.update(a,{wave:true})}catch(e){if(!signal.aborted)log('波形',e)}
          })
          this.pump()
        }catch(e){log('媒体缓存',e)}
        finally{if(!signal.aborted)this.pending.delete(key)}
      }
    }))
  }
  pump(){
    while(this.tiny.length&&this.busy<3){
      this.busy++;this.tiny.shift()!().catch(log).finally(()=>{this.busy--;this.pump()})
    }
    // Leave capacity for editing, and avoid decoding original 4K files a
    // second time for the strip when a small preview is already being made.
    if(this.previews.length){
      const limit=cfg.hardware&&availableParallelism()>=16&&totalmem()>22*1024**3&&freemem()>5*1024**3?2:1
      while(this.previews.length&&this.transcoding<limit){
        this.transcoding++
        this.previews.shift()!().catch(log).finally(()=>{this.transcoding--;this.pump()})
      }
    }
    if(!this.heavyBusy&&this.large.length){
      this.heavyBusy=true;this.large.shift()!().catch(log).finally(()=>{this.heavyBusy=false;this.pump()})
    }
  }
  async clearUnused(maxGB=0){
    const dir=path.join(cfg.cache,'媒体'),keep=new Set(this.repo.p?.media.map(a=>a.hash))
    const names=await f.readdir(dir).catch(()=>[] as string[])
    const rows:{target:string;t:number;size:number}[]=[]
    let total=0,freed=0
    for(const name of names){
      if(!/^[0-9a-f]{24}$/.test(name))continue
      const target=mediaDir(name),st=await f.lstat(target).catch(()=>null)
      if(!st?.isDirectory()||st.isSymbolicLink())continue
      const size=await dirSize(target);total+=size
      if(!keep.has(name))rows.push({target,t:st.mtimeMs,size})
    }
    for(const row of rows.sort((a,b)=>a.t-b.t)){
      if(total-freed<=maxGB*1024**3)break
      if(this.repo.p?.media.some(a=>mediaDir(a.hash)===row.target))continue
      const list=await f.readdir(row.target).catch(()=>[] as string[])
      for(const name of list)if(['proxy.mp4','alpha.webm','thumb.jpg','monitor.m4a','still.png','wave.json','strip.jpg','strip.jpg.jpg','analysis.json','display-pts-v1.f64'].includes(name)||/^cues-[0-9a-f]{24}\.bin$/.test(name)||/^(?:shots|camera)-[0-9a-f]{24}\.json$/.test(name)){
        const file=path.join(row.target,name)
        const bytes=(await f.stat(file).catch(()=>({size:0}))).size
        try{await f.unlink(file);freed+=bytes}catch{}
      }
      await f.rmdir(row.target).catch(()=>{})
    }
    return {total:total-freed,freed}
  }
}
