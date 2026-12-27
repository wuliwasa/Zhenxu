import {promises as f} from 'node:fs'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import {type Asset,type Project,type Sequence,type Track,type Clip,type Mark,active,uid,usableName,end,tc,assert,mediaBy,lengthOf,clamp,stepSec,track,sequence,makeClip,sorted,mainTrack} from '../core/model'
import {srt} from '../core/caption'
import {validate} from '../core/edit'
import {uniquePath,localPath,discardTemp,makeTemp,publish} from './system'
import {Projects,checkAssets} from './projects'
import {Job} from './jobs'
const schema=(name:string,v=1)=>({OTIO_SCHEMA:name+'.'+v})
const time=(value:number,rate:number)=>({...schema('RationalTime'),value,rate})
const range=(first:number,duration:number,rate:number)=>({...schema('TimeRange'),start_time:time(first,rate),duration:time(duration,rate)})
const base=(name:string,enabled=true)=>({name,enabled,color:null,source_range:null,metadata:{},effects:[],markers:[]})
function marker(m:Mark,s:Sequence){
 return {...schema('Marker',2),name:m.text,metadata:{zhenxu:{resolved:!!m.resolved,region:m.region,pin:m.review?.pin,brightness:m.review?.brightness}},color:m.kind==='warn'?'RED':m.kind==='ok'?'GREEN':'CYAN',comment:'',marked_range:range(m.frame,1,s.fps)}
}
const gap=(length:number,rate:number)=>({...schema('Gap'),...base(''),source_range:range(0,length,rate)})
const mode='DEFAULT_MEDIA'
const nameOf=(a:Asset)=>path.basename(a.path)
function mediaRef(a:Asset|undefined,c:Clip,s:Sequence,includePath:boolean){
 const rate=a?.fps||s.fps
 const common={metadata:{},name:a?nameOf(a):c.name,available_image_bounds:null}
 if(c.adjustment)return {...schema('GeneratorReference'),...common,available_range:null,generator_kind:'ZhenXuAdjustment',parameters:{}}
 if(!a)return {...schema('GeneratorReference'),...common,available_range:null,generator_kind:'Text',parameters:{text:c.text||''}}
 const file=includePath?pathToFileURL(a.path).href:encodeURIComponent(nameOf(a))
 return {...schema('ExternalReference'),...common,available_range:a.kind==='image'?null:range(0,a.duration*rate,rate),target_url:file}
}
function clipRef(a:Asset|undefined,c:Clip,s:Sequence,audio:boolean,includePath:boolean){
 const rate=a?.fps||s.fps
 const effect={name:'',metadata:{},enabled:true}
 const effects=c.freeze?[{...schema('FreezeFrame'),...effect,effect_name:'FreezeFrame',time_scalar:0}]:c.speed===1?[]:[{...schema('LinearTimeWarp'),...effect,effect_name:'LinearTimeWarp',time_scalar:c.speed}]
 const {id,asset,type,start,len,offset,speed,text,name,locked,hidden,muted,audioOnly,freeze,group,repair,...props}=c
 // Portable OTIO properties are primary. App-specific editing parameters travel in ordinary metadata only.
 const meta={type,caption:!!c.caption,link:id,props,group}
 return {...schema('Clip',2),...base(c.name,audio?!c.muted:!c.hidden),source_range:range(c.offset*rate,c.len*rate/s.fps,rate),effects,
   media_references:{[mode]:mediaRef(a,c,s,includePath)},active_media_reference_key:mode,metadata:{zhenxu:meta}}
}
function lanes(cells:Clip[]){
 const list:Clip[][]=[]
 for(const c of sorted([...cells])){
   let row=list.findLast(a=>end(a.at(-1)!)<=c.start)
   if(!row){row=[];list.push(row)}
   row.push(c)
 }
 return list
}
export function serializeOTIO(p:Project,includePath=true){
 const s=active(p),all=s.tracks.flatMap(t=>t.clips)
 assert(all.length>0,'请先在时间线上添加片段')
 const meta={version:1,width:s.w,height:s.h,rate:s.fps,bg:s.bg,rev:p.revision}
 const rows:any[]=[],notes:string[]=[]
 const map=new Map(p.media.map(a=>[a.id,a]))
 const add=(t:Track,cells:Clip[],audio:boolean)=>{
   const split=lanes(cells)
   if(split.length>1)notes.push('「'+t.name+'」内有重叠，已拆为 '+split.length+' 层。')
   for(const [i,list] of split.entries()){
     const children:any[]=[]
     let at=0
     for(const c of list){
       if(c.start>at)children.push(gap(c.start-at,s.fps))
       const a=map.get(c.asset!)
       children.push(clipRef(a,c,s,audio,includePath));at=end(c)
     }
     const name=t.name+(audio&&t.type==='video'?' · 同期声':'')+(i?' · '+(i+1):'')
     rows.push({...schema('Track'),...base(name,audio?!t.muted:!t.hidden),children,kind:audio?'Audio':'Video',metadata:{zhenxu:{sourceId:t.id,matte:!audio?t.matte:undefined,cam:!audio?t.cam:undefined,db:t.db,mix:t.mix,spatial:t.spatial,rack:t.rack,automation:t.automation,type:t.type,sync:audio&&t.type==='video'}}})
   }
 }
 for(const t of [...s.tracks].reverse())if(t.type!=='audio')add(t,t.clips,false)
 for(const t of s.tracks)if(t.type!=='text')add(t,t.clips.filter(c=>map.get(c.asset!)?.audio&&!c.freeze),true)
 if(!includePath){
   const labels=new Map<string,string>()
   for(const c of all){
     const a=map.get(c.asset!);if(!a)continue
     const name=nameOf(a).toLocaleLowerCase()
     assert(!labels.has(name)||labels.get(name)===a.path,'存在同名的不同文件，请使用完整路径或先打包工程')
     labels.set(name,a.path)
   }
 }
 const count=(fn:(c:Clip)=>boolean,description:string)=>{const n=all.filter(fn).length;if(n)notes.push(n+' 个片段涉及'+description)}
 count(c=>!!c.adjustment,'调整层，外部软件通常需重建。帧序重新导入时可还原参数。')
 count(c=>c.type==='text','文字生成器，部分软件不显示文字或动画。对白字幕同时单独导出。')
 count(c=>!!(c.bindings?.length||c.roto?.length||c.shutter||c.pins||c.rig||c.grade||c.optics?.length||c.effects?.length||c.keyer||c.mask.shape!=='none'||c.blend||c.blur||c.keys.length||c.brightness!==1||c.contrast!==1||c.saturation!==1||c.hue||c.opacity!==1||c.scale!==1||c.rotation||c.x!==.5||c.y!==.5||c.flipX||c.flipY||c.fit!=='contain'||Object.values(c.crop).some(Boolean)),'帧序专用调色、效果、空间变换或关键帧。已写入自定义元数据，第三方软件一般仅恢复剪点。')
 count(c=>!!(c.fadeIn||c.fadeOut||c.audioIn||c.audioOut||c.db||c.voice||c.denoise),'渐变、转场或声音处理，外部软件中需核对过渡与混音。')
 count(c=>c.freeze||c.speed!==1,'定格或匀速变速。其他软件对时间效果的处理可能不同。')
 count(c=>{const a=map.get(c.asset!);return !!(a?.portrait||a?.warp||a?.figure||a?.compound)},'图形、抠像、曲线变速或复合片段，交换文件引用已生成的本地文件。保留原生工程才能回到源参数。')
 if(s.tracks.some(t=>t.spatial||t.automation||t.rack||t.mix||t.db)||s.masterDb)notes.push('轨道混音、母线与响度参数不属于通用剪点。请同时交付混音或分轨 WAV。')
 if(s.tracks.some(t=>t.matte))notes.push('轨道遮罩保存在自定义元数据中，第三方工具需重建。遮罩来源拆轨或缺失时请手动还原。')
 if(all.some(c=>c.grade?.lut))notes.push('自定义 LUT 的数据仍保存在原生工程中。')
 const otio={...schema('Timeline'),name:s.name,global_start_time:time(0,s.fps),metadata:{zhenxu:meta},
   tracks:{...schema('Stack'),...base('tracks'),children:rows,markers:s.marks.map(m=>marker(m,s))}}
 return {otio,notes}
}
const csv=(v:string|number)=>{
 const text=String(v).replace(/[\n\r\t]/g,' ')
 return '"'+(/^\s*[=+@-]/.test(text)?"'":'')+text.replaceAll('"','""')+'"'
}
export function cutSheet(p:Project){
 const s=active(p)
 const head=['轨道','类型','片段','文件名','时间线入帧','时间线出帧（不含）','入点','出点（不含）','源入点（秒）','源出点（秒）','匀速倍率','定格','文本','备注']
 const rows=s.tracks.flatMap(t=>t.clips.map(c=>{
   const a=mediaBy(p,c.asset)
   return [t.name,c.type,c.name,a?nameOf(a):'',c.start,end(c),tc(c.start,s.fps),tc(end(c),s.fps),a?c.offset:'',a?c.offset+(c.freeze?0:c.len*c.speed/s.fps):'',c.speed,c.freeze?'是':'否',c.text||'',c.note||'']
 }))
 return '\uFEFF'+[head,...rows].map(row=>row.map(csv).join(',')).join('\r\n')
}
export async function exportOtio(p:Project,folder:string,includePath:boolean,job:Job){
 const s=active(p),used=new Set(s.tracks.flatMap(t=>t.clips.map(c=>c.asset))),assets=p.media.filter(a=>used.has(a.id)).map(a=>({...a}))
 await checkAssets(assets)
 assert(assets.every(a=>!a.changed&&!a.offline&&!a.compound?.dirty),'当前时间线含离线、已变化或待更新的素材，请先重连或更新')
 job.check();job.update(.2,'整理时间线与标记')
 const {otio,notes}=serializeOTIO(p,includePath)
 const dir=localPath(folder)
 await f.mkdir(dir,{recursive:true})
 const stem=usableName(p.name.slice(0,30)+' - '+s.name.slice(0,30)+' v'+p.revision)
 const dest=await uniquePath(dir,stem+' · 时间线'),tmp=await makeTemp(dir)
 const names:string[]=[]
 try{
   const save=async(name:string,text:string)=>{job.check();await f.writeFile(path.join(tmp,name),text,'utf8');names.push(name)}
   await save(stem+'.otio',JSON.stringify(otio))
   job.update(.65,'输出剪辑清单与交换说明')
   await save('剪辑清单.csv',cutSheet(p))
   const subs=srt(s);if(subs)await save(stem+'.srt',subs)
   const content=[p.name+'   /   '+s.name+'   /   v'+p.revision,'帧率 '+s.fps+'    '+s.w+' × '+s.h+'    '+lengthOf(s)+' 帧    '+s.marks.length+' 个标记','',
    includePath?'使用本机原片的完整路径，分享前请核对路径中是否包含私人信息。':'仅写入文件名。打开后请在目标软件中重新链接媒体。',
    '此目录包括时间线、清单与可用的对白字幕。媒体文件需单独交接。视频的原声会拆到独立音轨。','以 .zxproj 原生工程和最终导出的成片作为剪辑、声音、字幕与画面的核对依据。','',...notes]
   await save('交换说明.txt','\uFEFF'+content.join('\r\n'))
   job.check()
   await f.rename(tmp,dest)
   const files=names.map(name=>path.join(dest,name))
   return {file:files[0],files,notes,message:'时间线交换文件已导出 · '+names.length+' 份文件'}
 }finally{await discardTemp(tmp)}
}

import {parseOTIO,conform,type Layout} from '../core/interchange'
import {processTask} from './tracking'
let prepared:{token:string;epoch:number;layout:Layout;revision:number;project:string}|undefined
export function clearExchange(){prepared=undefined}
export async function readOtio(repo:Projects,file:string){
 const p=repo.require(),epoch=repo.epoch
 assert(path.extname(file).toLowerCase()==='.otio'&&(await f.stat(localPath(file))).size<48*1024*1024,'请选择低于 48 MB 的 .otio 时间线文件')
 const s=active(p)
 const layout=await processTask<Layout>({mode:'exchange',file,project:{active:p.active,sequences:[{id:s.id,w:s.w,h:s.h,fps:s.fps,bg:s.bg}],media:p.media}})
 assert(repo.epoch===epoch&&repo.p===p,'工程已修改，请重新导入')
 const token=uid()
 prepared={token,epoch,layout,revision:p.revision,project:p.id}
 return {token,description:layout.description,revision:p.revision,file:path.basename(file)}
}
export async function importOtio(repo:Projects,x:{token:string;links:Record<string,string>;videoSound:boolean;styles:boolean}){
 const p=repo.require(),d=prepared
 if(!d||x.token!==d.token||d.epoch!==repo.epoch||p.id!==d.project||p.revision!==d.revision)throw Error('工程已修改，请重新选择交换文件')
 const seq=conform(p,d.layout,x.links,x.styles,!!x.videoSound&&!d.layout.description.audio)
 const used=new Set(seq.tracks.flatMap(t=>t.clips.map(c=>c.asset)))
 const files=p.media.filter(a=>used.has(a.id)).map(a=>({...a}))
 await checkAssets(files)
 assert(files.every(a=>!a.changed&&!a.offline),'有素材已变更，请检查原片')
 try{validate({...p,active:seq.id,sequences:[...p.sequences,seq]})}catch(e){throw Error((e as Error).message+(x.styles?'。可关闭「还原帧序属性」后按标准剪点导入。':''))}
 const result=await repo.edit([{op:'addSequences',sequences:[seq]}],'导入 OpenTimelineIO 时间线',p.revision,'本机',true,p.id)
 if(prepared===d)prepared=undefined
 return {revision:result.revision,sequence:seq.id}
}
