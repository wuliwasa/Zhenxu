import {promises as fs} from 'node:fs'
import path from 'node:path'
import {type Project,type OutputSettings,active,lengthOf,usableName,assert,fpsRate,trueFPS} from '../core/model'
import {type HandoffOptions,audioTracks,exchangeData,linkedClips,primaryCuts,type HandoffCut} from '../core/handoff'
import {srt} from '../core/caption'
import {validate} from '../core/edit'
import {aeScript} from './ae-handoff'
import {buildDraft,checkOriginals} from './jianying'
import {type Job} from './jobs'
import {cfg,ff,run,uniquePath,localPath,makeTemp,discardTemp} from './system'
import {render} from './render'

const options:OutputSettings={format:'mp4',codec:'auto',quality:'master',silent:true,subs:false,qc:false}
const name=(i:number,n:number)=>String(i+1).padStart(Math.max(4,String(n).length),'0')+'.mp4'
async function check(file:string,frames:number,fps:number,video:boolean,job:Job){
 job.check()
 const {stdout}=await run(cfg.probe,['-v','error','-show_entries','stream=codec_type,codec_name,sample_rate,nb_frames,duration,avg_frame_rate,start_time','-of','json',file],{signal:job.signal,timeout:30000})
 const {streams}=JSON.parse(stdout.toString()),x=streams?.[0]
 const ok=video?x?.codec_name==='h264'&&+x.nb_frames===frames&&Math.abs(+(x.start_time||0))<.5/fps:
   x?.codec_type==='audio'&&+x.sample_rate===48000&&Math.abs(+x.duration-frames/fps)<.5/fps+.001
 assert(ok&&streams.length===1,'交接文件时长、画面或音轨复核未通过 · '+path.basename(file))
}
async function shots(p:Project,cuts:HandoffCut[],dir:string,stage:string,job:Job,report:(v:number,msg:string)=>void){
 const s=active(p),n=cuts.length,fps=trueFPS(s.fps),len=lengthOf(s),folder=path.join(dir,'01 分镜')
 await fs.mkdir(folder)
 const rows:string[]=[]
 // Bound command length on Windows. Each pass encodes a continuous range,
 // so handles, transitions and overlays spanning a primary cut survive.
 for(let from=0;from<n;from+=600){
    const group=cuts.slice(from,from+600)
    const start=group[0].start,stop=group.at(-1)!.stop,range:[number,number]=[start,stop]
    const progress=(v:number,msg:string)=>report((start+(stop-start)*v)/len,msg)
    const keys=group.slice(1).map(x=>x.start)
    const part=await render(p,{...options,name:'picture',range},stage,job,(v,m)=>progress(v*.83,m),18,keys)
    job.check()
    const width=Math.max(4,String(n).length)
    if(group.length===1)await fs.rename(part.file,path.join(folder,name(from,n)))
    else{
       progress(.83,'按主画面剪点拆分镜头')
       await ff(['-i',part.file,'-map','0:v:0','-c:v','copy','-an','-f','segment','-segment_frames',keys.map(x=>x-start).join(','),
         '-segment_start_number',String(from+1),'-reset_timestamps','1','-segment_format_options','video_track_timescale='+fpsRate(fps).a,
         '%0'+width+'d.mp4'],{cwd:folder,signal:job.signal,nice:true})
    }
    for(const [j,q] of group.entries()){
       const file=path.join(folder,name(from+j,n))
       progress(.85+.15*j/group.length,'核对分镜帧数 '+(from+j+1)+' / '+n)
       await check(file,q.stop-q.start,fps,true,job)
       rows.push(path.relative(dir,file))
    }
    if(group.length>1)await fs.unlink(part.file)
 }
 assert((await fs.readdir(folder)).length===cuts.length,'分镜数量不符，已取消交付。')
 return rows
}
export async function handoff(p:Project,folder:string,opts:HandoffOptions,job:Job){
 job.check();validate(p)
 const s=active(p),len=lengthOf(s),fps=trueFPS(s.fps),ae=opts.target==='ae'
 const draft=opts.target==='draft'
 assert(ae||draft||opts.target==='jianying','请选择交接软件')
 assert(len>0,'请先在时间线上添加内容')
 if(ae)assert(fps<=99&&len/fps<=10800,'AE 合成最多 99 fps 和 3 小时，请先调整帧率或拆分时间线')
 const linked=draft&&opts.source===true,plan=linked?linkedClips(p):undefined
 const native=opts.nativeEffects===true?plan?.effects:undefined
 if(plan)assert(!plan.info.blocked,plan.info.blocked)
 const tracks=linked?[]:audioTracks(p),cuts=linked?[]:primaryCuts(s),subtitle=srt({...s,fps})
 const dir=localPath(folder)
 if(draft){
   assert((await fs.stat(dir).catch(()=>null))?.isDirectory()&&path.parse(dir).root!==dir,'请选择剪映「设置 → 草稿位置」中的文件夹')
   assert(!await fs.stat(path.join(dir,'draft_content.json')).catch(()=>null),'请选择草稿总目录，不要选某个已有草稿')
 }else await fs.mkdir(dir,{recursive:true})
 const stem=usableName((draft?'帧序 · ':'')+p.name.slice(0,24)+' - '+s.name.slice(0,23)+' v'+p.revision+(ae?' · AE':linked?' · 原片':draft?'':' · 剪映'))
 const dest=await uniquePath(dir,stem),tmp=await makeTemp(dir),out=path.join(tmp,'交接')
 const files:string[]=[],stems:{name:string;file:string}[]=[],picture='01 画面.mp4'
 try{
   await fs.mkdir(out)
   const boundary=tracks.length?.78:.97
   const videoProgress=(v:number,m:string)=>job.update(v*boundary,m)
   if(plan){
     await checkOriginals(plan.items,job)
   }else if(ae){
     const made=await render(p,{...options,name:'01 画面'},out,job,videoProgress)
     await check(made.file,len,fps,true,job)
     files.push(picture)
   }else files.push(...await shots(p,cuts,out,tmp,job,videoProgress))
   for(const [i,t] of tracks.entries()){
     job.check()
     const label=String(i+1).padStart(2,'0')+' '+t.name.slice(0,36)
     const wave=await render(p,{name:label,format:'wav',quality:'master',codec:'auto',subs:false,qc:false,stemId:t.id},path.join(out,'02 音轨'),job,
       (v,msg)=>job.update(boundary+(.98-boundary)*(i+v)/tracks.length,'分轨 '+(i+1)+' / '+tracks.length+' · '+msg))
     await check(wave.file,len,fps,false,job)
     const file=path.relative(out,wave.file)
     files.push(file);stems.push({file:file.split(path.sep).join('/'),name:t.name})
   }
   job.update(.985,'核对字幕与交接文件')
   const write=async(key:string,body:string)=>{job.check();await fs.writeFile(path.join(out,key),body,{encoding:'utf8',flag:'wx'});files.push(key)}
   if(subtitle)await write('03 对白.srt',subtitle)
   if(draft){
     job.update(.99,'排列剪映分镜、音轨与对白')
     const {content,meta}=buildDraft(p,dest,cuts,files.slice(0,cuts.length),stems,plan?.items,native)
     const first=plan?.items.filter(x=>x.track.type==='video').sort((a,b)=>a.clip.start-b.clip.start)[0]
     const input=first?localPath(first.asset.path):path.join(out,files[0])
     const seek=first?.asset.kind==='video'?['-ss',String(first.clip.offset)]:[]
     const cover=path.join(out,'draft_cover.jpg')
     await ff(['-protocol_whitelist','file,pipe',...seek,'-i',input,'-frames:v','1','-vf','scale=480:480:force_original_aspect_ratio=decrease','-q:v','3',cover],{signal:job.signal,timeout:30000})
     assert((await fs.stat(cover).catch(()=>null))?.size,'未能读取草稿封面，请核对首个画面素材')
     files.push('draft_cover.jpg')
     await write('draft_content.json',JSON.stringify(content))
     await write('draft_meta_info.json',JSON.stringify(meta))
   }
   if(ae){
     const data=exchangeData(p,picture,stems,opts.source)
     for(const c of data.original)localPath(c.file)
     await write('导入帧序.jsx',aeScript(data))
     await write('AE 使用说明.txt','\uFEFF'+[
       '在 After Effects 打开或新建项目，依次点「文件 → 脚本 → 运行脚本文件」，选择同目录的「导入帧序.jsx」。完成后在 AE 里另存为 .aep。',
       '请保留整个交接文件夹，移动 .aep 时也要保留素材。脚本新增合成，不会保存或清空当前项目。',
       '01 成片重剪按主画面切点拆层，保留原画面中的调色、特效、转场和名字卡。层的可用画面来自剪好的视频。专有效果不能在 AE 中逐项修改。',
       stems.length?'每条可听音轨为一条等长 WAV。更改总线或动态压限后，请重新核对响度。':'本时间线没有启用的声音。',
       subtitle?'字幕为可编辑文字层。附带的 SRT 另作备用，无需再叠加。请核对中文字体、描边、对齐、样式和换行。':'没有可见的对白字幕。',
       data.original.length?'02 原片重剪引用本机原片绝对路径。分享前请检查路径。保留可见原片的基础变换、入出点与匀速，字幕与标题作普通文字。复杂合成、调色、混合、动作曲线和特殊转场需在目标软件中调整。':'未写入原片路径。项目移动到另一台电脑时，请移交完整文件夹。',
       '工程原版请保留 .zxproj。脚本不会自动安装字体，帧序内置的字体在 AE 中需要另行选择。'
     ].join('\r\n'))
   }
   job.check()
   await fs.rename(out,dest)
   const rows=files.map(k=>path.join(dest,k))
   const message=draft?'已生成「'+path.basename(dest)+'」· 在剪映首页打开，未出现请重启剪映':(ae?'AE 合成脚本':'剪映分镜')+'已导出 · '+cuts.length+' 镜 · '+tracks.length+' 条音轨'+(subtitle?' · 含独立字幕':' · 无对白字幕')
   return {file:draft?path.join(dest,'draft_content.json'):rows[0],files:rows,linked,nativeCount:native?.length||0,
     shots:plan?plan.info.videos+plan.info.images:cuts.length,stems:tracks.length,message}
 }finally{await discardTemp(tmp)}
}
