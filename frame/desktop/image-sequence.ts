import path from 'node:path'
import {promises as f} from 'node:fs'
import {type Project,type Asset,type FrameSource,active,assert,uid,clamp,fpsRate,trueFPS,sizeLabel} from '../core/model'
import {imageExt,Projects} from './projects'
import {cfg,ff,run,makeTemp,discardTemp,publish,uniquePath,progressArgs,localPath} from './system'
import {probe,proxy} from './media'
import {Job} from './jobs'
type FrameEntry={name:string;number:number}
type Entry={token:string;dir:string;prefix:string;suffix:string;digits:number;files:FrameEntry[];head:Asset;first:number;last:number;missing:number;selected:number}
type ReadOptions={token:string;fps:number;start:number;stop:number;policy:'strict'|'hold'|'skip';place:boolean}
const split=(name:string)=>/^(.*?)([0-9]{1,10})([^0-9]*\.[A-Za-z0-9]+)$/.exec(name)
const pattern=(prefix:string,digits:number,suffix:string)=>prefix+'#'.repeat(digits)+suffix
export async function scanFrames(file:string):Promise<Entry>{
 const fp=localPath(file),dir=path.dirname(fp),m=split(path.basename(fp))
 if(!m||!imageExt.includes(path.extname(file).slice(1).toLowerCase()))throw Error('请选择编号图片，例如 镜头A_0001.png')
 const [,prefix,index,suffix]=m,selected=Number(index),digits=index.length
 const files:FrameEntry[]=[]
 const names=await f.readdir(dir,{withFileTypes:true})
 for(const ent of names){
   if(!ent.isFile()||ent.isSymbolicLink())continue
   const match=split(ent.name)
   if(!match||match[1]!==prefix||match[3].toLowerCase()!==suffix.toLowerCase())continue
   if(match[2].length!==digits&&(index[0]==='0'||match[2].startsWith('0')))continue
   files.push({name:ent.name,number:Number(match[2])})
 }
 files.sort((a,b)=>a.number-b.number)
 if(files.length<2)throw Error('同目录中没有找到其他同组编号的图片')
 const first=files[0].number,last=files.at(-1)!.number
 assert(files.length<=200000&&last-first<500000,'序列编号跨度过大，请按镜头分放到单独目录')
 assert(files.every((x,i)=>!i||x.number!==files[i-1].number),'图片编号有重复，请先区分同名序列')
 const head=await probe(path.join(dir,files[0].name))
 assert(head.kind==='image','请选择静态图片')
 return {token:uid(),dir,prefix,suffix,digits,files,head,first,last,missing:last-first+1-files.length,selected}
}
export function describeFrames(d:Entry){
 const {head,token,first,last,files,missing,selected,digits}=d
 const gaps:number[][]=[]
 for(let i=1;i<files.length;i++){
    const a=files[i-1].number+1,b=files[i].number-1
    if(a<=b)gaps.push([a,b])
 }
 return {name:pattern(d.prefix,digits,d.suffix),digits,token,first,last,selected,gaps,missing,count:files.length,w:head.w,h:head.h,pixelFormat:head.pixelFormat,alpha:head.alpha}
}
export async function importFrames(repo:Projects,p:Project,d:Entry,x:ReadOptions,j:Job){
 const {start,stop,policy}=x,epoch=repo.epoch
 assert(d.token===x.token&&Number.isSafeInteger(start)&&Number.isSafeInteger(stop)&&start>=d.first&&stop<=d.last&&start<=stop,'请检查图片编号范围')
 assert(Number.isFinite(x.fps)&&x.fps>=1&&x.fps<=120&&['strict','hold','skip'].includes(policy),'帧率或缺帧处理设置无效')
 const fps=trueFPS(x.fps),rate=fpsRate(fps),opts=rate.a+'/'+rate.b
 const items=d.files.filter(x=>x.number>=start&&x.number<=stop)
 const missing=stop-start+1-items.length
 assert(items.length>0&&!(missing&&policy==='strict'),'发现缺帧，请调整编号或选择缺帧处理方式')
 assert(policy!=='hold'||items[0].number===start,'起始帧缺失，无法使用上一帧保持，请调整起始编号')
 const count=policy==='skip'?items.length:stop-start+1
 assert(count>=2&&count<=200000,'请选择 2 到 200000 帧')
 const dir=path.join(path.dirname(repo.file),'序列素材')
 await f.mkdir(dir,{recursive:true})
 const disk=await f.statfs(dir),a=d.head
 const bytes=a.w*a.h*count*(a.alpha?4:3)
 const high=/10|12|14|16|48|64|f32|f16/.test(a.pixelFormat||'')
 const need=(high?2:1)*bytes*.65+134217728
 assert(disk.bavail*disk.bsize>need,'请为序列素材至少预留 '+sizeLabel(need))
 const tmp=await makeTemp(dir)
 let file='',committed=false
 try{
   j.say('核对图片编号、尺寸和通道 · '+count+' 帧')
   const lines=['ffconcat version 1.0']
   for(let i=0;i<items.length;i++){
     const current=items[i],next=items[i+1]?.number??stop+1
     const entry=path.join(d.dir,current.name).replaceAll('\\','/').replaceAll("'","'\\''")
     const n=policy==='hold'?next-current.number:1
     for(let k=0;k<n;k++)lines.push("file '"+entry+"'")
   }
   await f.writeFile(path.join(tmp,'list.ffconcat'),lines.join('\n')+'\n','utf8')
   const temp=path.join(tmp,'image.mkv')
   const pix=high?(a.alpha?'gbrap16le':'gbrp16le'):(a.alpha?'bgra':'bgr0')
   const progress=progressArgs(v=>j.update(.04+.62*v,'封装图像序列 · '+Math.round(v*count)+' / '+count+' 帧'),count/fps)
   let seen=0
   await ff(['-loglevel','info','-xerror','-f','concat','-safe','0','-protocol_whitelist','file,pipe','-i','list.ffconcat','-map','0:v:0','-an','-filter_threads','4',
     '-vf','showinfo=checksum=0,settb='+rate.b+'/'+rate.a+',setpts=N','-r',opts,'-fps_mode','cfr','-c:v','ffv1','-threads','6','-level','3','-slicecrc','1','-g','1','-pix_fmt',pix,'-progress','pipe:1',temp],
     {cwd:tmp,signal:j.signal,nice:true,line:progress,errLine:line=>{
       if(!line.includes('showinfo'))return
       const m=/fmt:(\S+).*?\bs:(\d+)x(\d+)\b/.exec(line)
       if(!m)return
       seen++
       const alpha=/^(?:yuva|gbrap|rgba|argb|bgra|abgr|ya\d|pal8)/.test(m[1])
       if(+m[2]!==a.w||+m[3]!==a.h||alpha!==!!a.alpha)throw Error('第 '+seen+' 张图片与首帧的尺寸或通道不同，请先统一图片格式')
     }})
   const {stdout}=await run(cfg.probe,['-v','error','-protocol_whitelist','file,pipe','-select_streams','v:0','-count_packets','-show_entries','stream=nb_read_packets','-of','csv=p=0',temp],{signal:j.signal})
   assert(+stdout.toString().trim()===count,'实际帧数与编号数量不符，未导入。请确认所有文件均为静态图片')
   const name=path.parse(items[0].name).name.slice(0,60)+' 至 '+items.at(-1)!.number
   const final=await uniquePath(dir,name,'.mkv')
   await publish(temp,final);file=final
   const asset=await probe(final,j.signal)
   assert(asset.alpha===a.alpha&&Math.abs(asset.duration-count/fps)<.005,'合成素材的通道或时长与原图不符，已放弃导入')
   asset.sequenceInfo={pattern:pattern(d.prefix,d.digits,d.suffix),first:start,last:stop,missing,policy,count,fps}
   asset.name=name;asset.tag='图像序列'
   await proxy(asset,v=>j.update(.67+.31*v,'准备本机预览 · '+Math.round(v*100)+'%'),j.signal)
   j.check()
   assert(repo.epoch===epoch&&repo.p?.id===p.id,'已切换工程，未导入')
   const ops:any[]=[{op:'import',media:[asset]}]
   if(x.place)ops.push({op:'add',asset:asset.id})
   await repo.edit(ops,'导入图像序列',p.revision,'本机',true,p.id,()=>!j.signal.aborted)
   committed=true
   return {ids:[asset.id],message:'已导入 '+count+' 帧图像序列'+(missing?' · '+(policy==='skip'?'跳过':'延续')+missing+' 帧':'')}
 }finally{
   if(file&&!committed)await f.unlink(file).catch(()=>{})
   await discardTemp(tmp)
 }
}
let pending:Entry|undefined
export async function openFrames(file:string){pending=await scanFrames(file);return describeFrames(pending)}
export function takeFrames(token:string){
 const d=pending
 if(!d||token!==d.token)throw Error('请重新选择序列图像')
 pending=undefined;return d
}
export function forgetFrames(){pending=undefined}
