import {type Asset,type Project,type Clip,type Sequence,type Lane,type Track,type Mark,mediaBy,active,assert,uid,track,sequence,makeClip,trueFPS,clamp,sorted,frameAt} from './model'
import {matteModes} from './model'
import {validSpatial} from './spatial'
import {validAutomation} from './automation'
import {validRack} from './rack'
import {validMixer} from './sound'
import {sliced} from './envelope'
import {slicePins} from './pin'
import {sliceMask} from './mask'
export type Link={key:string;name:string;url:string;matched?:string;video:boolean;audio:boolean;count:number;until:number}
export type Description={name:string;refs:Link[];notes:string[];fps:number;w:number;h:number;length:number;tracks:number;count:number;markers:number;audio:boolean;native:boolean}
type Cell={adjustment?:boolean;key?:string;start:number;len:number;offset:number;speed:number;name:string;freeze:boolean;enabled:boolean;text?:string;zx:any}
export type Layout={description:Description;rows:{items:Cell[];name:string;type:Lane;enabled:boolean;zx:any}[];marks:Mark[];bg:string}
const tag=(o:any)=>String(o?.OTIO_SCHEMA||'').split('.')[0]
const label=(x:unknown,limit=200)=>typeof x==='string'?x.slice(0,limit):''
const object=(v:any):any=>v&&typeof v==='object'&&!Array.isArray(v)?v:{}
function seconds(x:any):number{
 if(!x)return 0
 const n=+x.value,r=+x.rate
 if(!Number.isFinite(n)||!Number.isFinite(r)||r<=0||Math.abs(n/r)>2e7)throw Error('交换文件中存在无效的时间值')
 return n/r
}
const validRate=(v:any)=>Number.isFinite(v)&&v>=1&&v<=120
const formatPath=(url:string)=>{
 let raw=url
 try{raw=decodeURIComponent(url)}catch{}
 return raw.replace(/^file:\/\/\/?/i,'').replaceAll('\\','/').replace(/^\.\//,'')
}
const filename=(v:string)=>formatPath(v).split('/').at(-1)||''
function linkAssets(r:Link[],p:Project){
 const byPath=new Map<string,Asset>(),byName=new Map<string,Asset[]>(),counts=new Map<string,number>()
 for(const a of p.media)if(!a.changed&&!a.offline){
   byPath.set(formatPath(a.path).toLowerCase(),a)
   const name=filename(a.path).toLowerCase()
   if(!byName.has(name))byName.set(name,[])
   byName.get(name)!.push(a)
 }
 for(const x of r)counts.set(x.name.toLowerCase(),(counts.get(x.name.toLowerCase())||0)+1)
 for(const x of r){
   const name=x.name.toLowerCase(),full=byPath.get(formatPath(x.url).toLowerCase())
   const same=byName.get(name)?.filter(a=>compatible(x,a))
   const a=full&&compatible(x,full)?full:same?.length===1&&counts.get(name)===1?same[0]:undefined
   x.matched=a?.id
 }
}
export const compatible=(r:Link,a:Asset)=>!a.offline&&!a.changed&&(!r.audio||a.audio)&&(!r.video||a.kind!=='audio')&&(a.kind==='image'||a.duration+.025>=r.until)
import {validRegion,validReview} from './review'
function textMarks(data:any,output:Mark[],rate:number,origin=0,limit=Infinity,speed=1){
 if(!Array.isArray(data?.markers))return
 for(const m of data.markers){
  const frame=Math.round((origin+seconds(m.marked_range?.start_time)/speed)*rate)
  if(frame<0||frame>=limit)continue
  const region=m.metadata?.zhenxu?.region,review={pin:m.metadata?.zhenxu?.pin,brightness:m.metadata?.zhenxu?.brightness}
  output.push({id:uid(),text:label(m.name||m.comment||'标记',2000),kind:m.color==='RED'?'warn':m.color==='GREEN'?'ok':'note',resolved:m.metadata?.zhenxu?.resolved===true,
    ...(validRegion(region)?{region,...(review.pin&&validReview(review,region)?{review}:{})}:{}),frame})
 }
}
/** Parse metadata only. References in received files are inert strings, never opened as paths. */
export function parseOTIO(doc:any,p:Project):Layout{
 assert(tag(doc)==='Timeline'&&tag(doc.tracks)==='Stack'&&Array.isArray(doc.tracks.children),'请提供 Timeline 类型的 .otio 文件')
 const meta=object(doc.metadata?.zhenxu),native=meta.version===1
 const r=meta.rate||doc.global_start_time?.rate||doc.tracks.source_range?.duration?.rate
 const fps=validRate(r)?trueFPS(r):active(p).fps
 const size=(v:number,def:number)=>Number.isInteger(v)&&v>=16&&v<=8192&&v%2===0?v:def
 const w=size(meta.width,active(p).w),h=size(meta.height,active(p).h)
 const notes=new Set<string>(),marks:Mark[]=[],refs=new Map<string,Link>(),rows:Layout['rows']=[]
 let max=0,count=0
 if(!validRate(r))notes.add('文件未指定有效工程帧率，沿用当前时间线。')
 if(!native)notes.add('按标准剪点读取。第三方软件的文字、效果和混音可能需要重建。')
 const stack=doc.tracks,offset=seconds(stack.source_range?.start_time),cap=stack.source_range?seconds(stack.source_range.duration):Infinity
 textMarks(stack,marks,fps,-offset,Math.round(cap*fps))
 for(const tr of stack.children){
  if(tag(tr)!=='Track'||!Array.isArray(tr.children))throw Error('含嵌套堆栈，请在原软件将其展开或渲染后再交换')
  const audio=tr.kind==='Audio',items:Cell[]=[],titles:Cell[]=[]
  const begin=seconds(tr.source_range?.start_time)+offset,stop=begin+Math.min(cap,tr.source_range?Math.max(0,seconds(tr.source_range.duration)-offset):Infinity)
  let at=0
  if(tr.effects?.length||stack.effects?.length)notes.add('轨道或合成上的非标准效果未转换。')
  textMarks(tr,marks,fps,-begin,Math.round((stop-begin)*fps))
  for(const entry of tr.children){
   const k=tag(entry)
   if(k==='Transition'){notes.add('转场已按原切点处理，请检查过渡时长。');continue}
   if(!['Gap','Clip'].includes(k))throw Error('含嵌套片段，请先展开时间线')
   const ref=entry.media_references?.[entry.active_media_reference_key||'DEFAULT_MEDIA']||entry.media_reference
   const span=entry.source_range||ref?.available_range
   if(!span?.duration)throw Error('有片段缺少时长，请检查交换文件')
   const len=seconds(span.duration)
   if(len<0)throw Error('有负时长片段，请检查交换文件')
   const first=at;at+=len
   const from=Math.max(first,begin),to=Math.min(at,stop)
   if(k==='Gap'||from>=to)continue
   const start=Math.round((from-begin)*fps),end=Math.round((to-begin)*fps)
   if(end<=start){notes.add('部分片段短于当前帧率的一帧，已忽略。');continue}
   max=Math.max(max,end)
   let speed=1,freeze=false
   for(const fx of (Array.isArray(entry.effects)?entry.effects:[])){
     if(fx.enabled===false)continue
     if(tag(fx)==='FreezeFrame'||fx.time_scalar===0)freeze=true
     else if(tag(fx)==='LinearTimeWarp'){
       if(!Number.isFinite(fx.time_scalar)||fx.time_scalar<.1||fx.time_scalar>8)throw Error('含倒放或特殊变速，请先在原软件中烘焙变速片段')
       speed=fx.time_scalar
     }else notes.add('未知片段效果未转换。')
   }
   if(audio&&freeze)continue
   const delta=from-first,source=seconds(span.start_time)-seconds(ref?.available_range?.start_time)+(freeze?0:delta*speed)
   assert(source>=-.00005&&source<=864000,'片段源入点不在可用范围')
   const zx=native?object(entry.metadata?.zhenxu):{}
   const cell:Cell={start,len:end-start,offset:Math.max(0,source),speed,freeze,enabled:entry.enabled!==false,name:label(entry.name,400)||'片段',zx}
   textMarks(entry,marks,fps,start/fps-(seconds(span.start_time)+(freeze?0:delta*speed))/speed,end,speed)
   if(tag(ref)==='GeneratorReference'&&ref.generator_kind==='ZhenXuAdjustment'&&!audio&&native){
     cell.adjustment=true;cell.offset=0;cell.freeze=false;cell.speed=1;items.push(cell)
   }else if(tag(ref)==='GeneratorReference'&&ref.generator_kind==='Text'&&!audio){
     cell.text=label(ref.parameters?.text,6000);cell.offset=0;cell.freeze=false;cell.speed=1;titles.push(cell)
   }else{
     if(tag(ref)==='GeneratorReference'||tag(ref)==='ImageSequenceReference')throw Error('请先把生成器或图像序列渲染成文件后再导入')
     const url=label(ref?.target_url,32000),name=filename(url)||label(ref?.name,400)||cell.name
     const key=url||'missing '+name
     let r=refs.get(key)
     if(!r){r={key:'r'+refs.size,name,url,video:false,audio:false,count:0,until:0};refs.set(key,r)}
     if(audio)r.audio=true;else r.video=true
     r.count++;r.until=Math.max(r.until,cell.offset+(freeze?0:(cell.len-1)*speed/fps));cell.key=r.key
     items.push(cell)
   }
   if(++count>40000)throw Error('单次交换请控制在四万个片段内')
  }
  const add=(type:Lane,list:Cell[])=>{
    if(list.length)rows.push({items:list,type,enabled:tr.enabled!==false&&stack.enabled!==false,name:label(tr.name)||'交换轨道',zx:native?object(tr.metadata?.zhenxu):{}})
  }
  add(audio?'audio':'video',items);add('text',titles)
 }
 assert(rows.length>0&&rows.length<=128,'交换时间线需要包含 1 至 128 条有效轨道')
 const links=Array.from(refs.values())
 linkAssets(links,p)
 const bg=typeof meta.bg==='string'&&/^#[0-9a-f]{6}$/i.test(meta.bg)?meta.bg:active(p).bg
 const description={refs:links,name:label(doc.name,170)||'导入时间线',notes:[...notes],fps,w,h,length:max,count,tracks:rows.length,markers:marks.length,audio:rows.some(t=>t.type==='audio'),native}
 return {marks,rows,description,bg}
}
import {cutOptics,validOptics} from './optics'
const portable='optics steady bindings roto shutter rig pins x y rotation scale flipX flipY opacity db brightness contrast saturation hue blur fit fadeIn fadeOut inFx outFx audioIn audioOut keys crop mask blend grade effects keyer note color denoise voice reveal cues marks typeTime style'.split(' ')
export function conform(p:Project,layout:Layout,links:Record<string,string>,styles=true,videoSound=false){
 const {description:d}=layout
 const chosen=new Map<string,Asset>(),ids=new Map(p.media.map(a=>[a.id,a]))
 for(const r of d.refs){
   const a=ids.get(links[r.key])
   if(!a||!compatible(r,a))throw Error('请重新关联「'+r.name+'」')
   chosen.set(r.key,a)
 }
 const s=sequence((d.name+' · 交换').slice(0,200),d.w,d.h,d.fps)
 s.bg=layout.bg;s.marks=structuredClone(layout.marks)
 const nativeRows=new Map<Track,any>()
 const video:Track[]=[],audio:Track[]=[],groups=new Map<string,string>()
 for(const row of layout.rows){
   const t=track(row.type,row.name),sound=row.type==='audio'
   if(sound)t.muted=!row.enabled
   else t.hidden=!row.enabled
   if(styles&&row.type==='video'&&Number.isInteger(row.zx.cam)&&row.zx.cam>=0&&row.zx.cam<=12)t.cam=row.zx.cam
   if(styles&&sound&&validSpatial(row.zx.spatial))t.spatial=row.zx.spatial
   if(styles&&sound&&validAutomation(row.zx.automation))t.automation=row.zx.automation
   if(styles&&sound&&Number.isFinite(row.zx.db)){t.db=row.zx.db;if(validMixer(row.zx.mix))t.mix=row.zx.mix;if(validRack(row.zx.rack))t.rack=row.zx.rack}
   for(const item of row.items){
     const a=item.key?chosen.get(item.key):undefined
     const c=makeClip(a,item.start,s.fps,{name:item.name,len:item.len,offset:a?.kind==='image'?0:item.offset,speed:item.speed,freeze:item.freeze,type:t.type,
       muted:sound?!item.enabled:!!a&&(item.freeze||!videoSound),hidden:!sound&&!item.enabled,caption:item.zx.caption===true,...(!a?{text:item.text||''}:{})})
     if(item.adjustment){delete c.text;delete c.style;c.x=.5;c.y=.5;c.adjustment=true;c.muted=true}
     if(styles&&d.native){
       const props=object(item.zx.props)
       for(const key of portable)if(Object.hasOwn(props,key))(c as any)[key]=structuredClone(props[key])
       if(t.type!=='video'){delete c.optics;delete c.pins;delete c.rig;delete c.shutter;delete c.roto;delete c.steady}
       if(c.steady&&c.steady.path?.hash!==a?.sample)delete c.steady
       if(c.grade?.lut&&!Object.hasOwn(p.luts||{},c.grade.lut))delete c.grade.lut
       if(Array.isArray(c.keys))c.keys=c.keys.filter(k=>k.f<c.len)
       if(c.optics&&validOptics(c.optics,Number.MAX_SAFE_INTEGER)&&!validOptics(c.optics,c.len))c.optics=cutOptics(c.optics,0,c.len)
       if(Array.isArray(c.effects))c.effects=c.effects.map(e=>e.keys?.some(k=>k.f>=c.len)?sliced(e,0,c.len):e)
       if(c.pins?.some(k=>k.f>=c.len))c.pins=slicePins(c.pins,0,c.len)
       if(c.mask?.path?.some(k=>k.f>=c.len))c.mask=sliceMask(c.mask,0,c.len)
       for(const k of ['fadeIn','fadeOut','audioIn','audioOut'] as const)if(c[k]!=null)c[k]=Math.min(c.len,c[k]!)
       const group=label(item.zx.group,70)||label(item.zx.link,70)
       if(group){
         if(!groups.has(group))groups.set(group,uid())
         c.group=groups.get(group)
       }
     }
     t.clips.push(c)
   }
   if(sound)audio.push(t);else{video.unshift(t);if(styles&&d.native)nativeRows.set(t,row.zx)}
 }
 s.tracks=[...video,...audio]
 for(const [target,meta] of nativeRows)if(meta.matte&&typeof meta.matte.source==='string'&&Object.hasOwn(matteModes,meta.matte.mode)){
   const candidates=video.filter(t=>nativeRows.get(t)?.sourceId===meta.matte.source)
   if(candidates.length===1&&candidates[0]!==target&&target.type==='video')target.matte={source:candidates[0].id,mode:meta.matte.mode}
 }
 const members=new Map<string,Clip[]>()
 for(const t of s.tracks)for(const c of t.clips)if(c.group){if(!members.has(c.group))members.set(c.group,[]);members.get(c.group)!.push(c)}
 for(const group of members.values())if(group.length===1)delete group[0].group
 return s
}
