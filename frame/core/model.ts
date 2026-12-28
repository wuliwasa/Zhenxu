
/** 帧序工程协议。视频在时间线上使用整数帧 [start,start+len)，源偏移用秒。 */
export const FORMAT = 'zhenxu.project' as const
export const VERSION = 1
export type Kind = 'video'|'image'|'audio'
export type Lane = 'video'|'audio'|'text'
export type FramePosition={f:number;x:number;y:number}
export type Shape = 'none'|'ellipse'|'rect'|'poly'
export type FrameSource={pattern:string;first:number;last:number;missing:number;policy:'strict'|'hold'|'skip';count:number;fps:number}
export interface Asset {
  packedSHA?:string
  selects?:import('./source-cut').Take[]
  separated?:import('./isolation').StemResult
  restored?:import('./spectral').SpectralInfo
  world?:import('./world').ThreeRecord
  art?:import('./stage').Program
  streams?:import('./channels').AudioStream[];stem?:import('./channels').StemInfo
  layer?:import('./psd').LayerAsset;sample?:string;sequenceInfo?:FrameSource
  deform?:import('./deform').Deform
  portrait?:import('./portrait').Portrait;figure?:import('./figure').Figure;compound?:import('./compound').Composite;alpha?:boolean;warp?:import('./retime').Warp
  id:string; path:string; name:string; kind:Kind; duration:number; w:number; h:number; fps:number
  audio:boolean; acodec:string; codec:string; rate:number; size:number; stamp:number; hash:string
  timecode?:string;tick?:number; colorSpace?:string; transfer?:string; primaries?:string; range?:string; pixelFormat?:string; vfr?:boolean; hdr?:boolean
  reference?:boolean; tag?:string; starred?:boolean; offline?:boolean; changed?:boolean; notes?:string
}
export type Style = import('./typography').TypeFeatures & {font:string; size:number; fill:string; outline:string; stroke:number; bg:string; box:number; bold:boolean; align:'left'|'center'|'right'}
export type Ease=[number,number]|'hold'
import {props,handlesAt,slicedChannels,value as arcValue,type Axis,type Channels} from './curve-math'
export type Key = {ease?:Ease;arcs?:Channels;anchors?:Axis[];f:number; x:number; y:number; scale:number; rotation:number; db:number; opacity:number}
export type Crop = {l:number;t:number;r:number;b:number}
export type Mask = {path?:FramePosition[];points?:[number,number][];feather?:number;shape:Shape;x:number;y:number;w:number;h:number;inverse:boolean}
type TypeClip=import('./typography').TypeClip
export interface Clip extends Omit<Key,'f'|'ease'|'arcs'|'anchors'>,TypeClip {
  optics?:import('./optics').Optic[]
  steady?:import('./steady').Steady
  bindings?:import('./control').Binding[];roto?:import('./roto').Roto[];shutter?:import('./shutter').Shutter;rig?:import('./rig').LayerRig;pins?:import('./pin').Pin[];adjustment?:boolean;blend?:import('./looks').Blend;grade?:import('./looks').Grade;effects?:import('./looks').Effect[];keyer?:import('./looks').Keyer
  id:string; asset?:string; start:number; len:number; offset:number; speed:number
  name:string; type:Lane;reveal?:number; text?:string; style?:Style; caption?:boolean
  fit:'contain'|'cover'|'stretch'; flipX:boolean; flipY:boolean; muted:boolean; hidden:boolean
  brightness:number; contrast:number; saturation:number; hue:number; blur:number
  joinTo?:string;seam?:import('./seam').Seam
  wipeIn?:import('./reveal').Wipe;wipeOut?:import('./reveal').Wipe
  muteForOriginal?:boolean;audioIn?:number;audioOut?:number;fadeIn:number; fadeOut:number; inFx:import('./motion').Transition|'none'; outFx:import('./motion').Transition|'none'
  keys:Key[]; crop:Crop; mask:Mask; audioOnly?:boolean
  freeze?:boolean;repair?:'gap'|'flash'; group?:string; locked?:boolean; note?:string; color?:string; denoise?:boolean; voice?:boolean
}
export const matteModes={alpha:'Alpha 遮罩',alphaInv:'反向 Alpha',luma:'亮度遮罩',lumaInv:'反向亮度'}
export type MatteMode=keyof typeof matteModes
export type TrackMatte={source:string;mode:MatteMode}
export interface Track {spatial?:import('./spatial').Spatial;rack?:import('./rack').Rack;dialogue?:import('./sound').Activity[];automation?:import('./automation').Curves;matte?:TrackMatte;cam?:number;mix?:import('./sound').Mixer;id:string;name:string;type:Lane;clips:Clip[];muted:boolean;hidden:boolean;locked:boolean;db:number}
export interface Mark {review?:import('./review').Review;id:string; frame:number; text:string; kind:'note'|'warn'|'ok'; region?:[number,number,number,number];source?:{asset:string;t:number}; resolved?:boolean}
export interface Sequence {
  id:string; name:string; w:number; h:number; fps:number; bg:string; tracks:Track[]; marks:Mark[]
  in?:number;out?:number; masterDb:number
}
export interface Project {
  format:typeof FORMAT;schema:number;id:string;name:string;created:string;modified:string
  revision:number;label:string;by:string;media:Asset[];sequences:Sequence[];active:string
  luts?:Record<string,import('./looks').ColorCube>
  brief?:string;board?:import('./board').BoardOverride[]
}
export type HistoryRow = {revision:number;label:string;by:string;time:string}
export type Snapshot = {project: Project; file:string;undo:boolean;redo:boolean;history:HistoryRow[]}
export type CatalogHit={id:string;type:'words'|'shot'|'black';s:number;e:number;point:number;text:string;score?:number;motion?:number;similar?:boolean}
export type CatalogQuery={query?:string;mode?:string;sort?:string;offset?:number;limit?:number}
export type CatalogPage={total:number;ready:number;words:number;tagged:number;items:CatalogHit[]}
export type MediaInfo = {tags?:boolean;thumb?:boolean;proxy?:boolean;strip?:number;wave?:boolean;words?:boolean;analysis?:boolean;error?:string;busy?:string;progress?:number}
export type Word = {s:number;e:number;t:string;confidence?:number}
export type Transcript = {language:string;lines:Word[];words:Word[]}
export type QC = {panel?:'subject'|'deform';kind:'block'|'warn'|'info';f:number;end?:number;name:string;detail:string;clip?:string;fix?:string}
export type Report = {moviePlan?:import('./delivery').PackagePlan;attachments?:import('./delivery').Attached[];measurement?:{audio:boolean;lufs?:number;peak?:number;lra?:number;maxDb?:number};delivery?:import('./signoff').Deliverable;revision:number; sequence:string; title:string; date:string; issues:QC[]; checks:string[]; output?:string;frames?:number;duration?:number; encoder?:string;elapsed?:number;notes?:string[]; log?:string}
export type Task = {id:string;kind:string;title:string;detail:string;progress:number;state:'queued'|'running'|'done'|'cancelled'|'error'|'paused';when:number;updated:number;result?:any;logs:string[];pausable?:boolean;checking?:import('./conform').CompareSpec}
export type OutputSettings = {foldDown?:boolean;surround?:boolean;deep?:boolean;mux?:boolean;bitrate?:number;audioRate?:number;gop?:number;silent?:boolean;name?:string;folder?:string;format:'mp4'|'mov'|'wav'|'srt'|'webm'|'png'|'frames';alpha?:boolean;height?:number;range?:[number,number];quality:'review'|'high'|'master';codec:'auto'|'h264'|'hevc'|'cpu'|'prores'|'prores4444';subs:boolean;qc:boolean; sidecar?:boolean;stems?:boolean;stemId?:string;normalize?:number}
export type JobSpec = import('./delivery').DeliveryInput & {pace?:import('./pace').PaceSpec;externalRequest?:boolean;faceCheck?:boolean;autoFrame?:boolean;normalize?:number;prompt:string;mode:'story'|'talk'|'mix'|'shorts'|'edit'|'subtitles'|'audit'|'repair'|'auto';ids:string[]; selected?:string[]; target?:number; count?:number; ratio?:string; captions?:boolean; tighter?:boolean; useAI?:boolean;sendText?:boolean;sendVision?:boolean;useCloud?:boolean;reviewSource?:boolean;readingOnly?:boolean;requireService?:boolean; export?:boolean; language?:string; frame?:number; range?:[number,number]; budget?:number; repairs?:number}
export type Prefs = {lite?:boolean;packs?:import('./model-packs').PackState;provider?:string;profiles?:import('./connections').Profiles;recordProcess?:boolean;saveFrames?:boolean;inferMode?:'auto'|'vulkan'|'cpu';autoProxy:boolean;preview:number;hardware:boolean;cacheLimit:number;language:string;engine:'local'|'fast'|'remote';url:string;model:string;hasKey:boolean;directory:string;cache:string;maxFrames:number;autoSave:boolean; recent?:unknown;gpu?:string;modelReady?:boolean;asrReady?:boolean;version?:string;bridge?:string}
export type Recent={path:string;title:string;time:string;w:number;h:number;fps:number;len:number;count:number;key?:string}
export const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v))
export const n=(v:unknown,fallback=0)=>Number.isFinite(Number(v))?Number(v):fallback
export const uid=()=>globalThis.crypto.randomUUID().replaceAll('-','').slice(0,16)
export const now=()=>new Date().toISOString()
export const fpsText=(fps:number)=>Math.round(fps*1000)/1000+''
export function fpsRate(fps:number){
  for(const a of [24000,30000,48000,60000,120000]) if(Math.abs(fps-a/1001)<0.001)return {a,b:1001}
  return Number.isInteger(fps)?{a:fps,b:1}:{a:Math.round(fps*10000),b:10000}
}
export const trueFPS=(fps:number)=>{const {a,b}=fpsRate(fps);return a/b}
export const fpsOptions=[24000/1001,24,25,30000/1001,30,50,60000/1001,60]
export function sizeLabel(b:number) {
  if(b<1024)return b+' B'
  const x=clamp(Math.floor(Math.log(b)/Math.log(1024)),1,4)
  return (b/Math.pow(1024,x)).toFixed(1)+' '+['B','KB','MB','GB','TB'][x]
}
export const pad=(v:number,len=2)=>String(Math.floor(Math.abs(v))).padStart(len,'0')
export function clockTime(seconds:number,full=false){
  const t=Math.max(0,Math.floor(seconds))
  return ((full||t>=3600)?pad(t/3600)+':':'')+pad(t%3600/60)+':'+pad(t%60)
}
export function tc(frame:number,fps:number){const rate=Math.round(fps),f=Math.max(0,Math.round(frame));return clockTime(f/rate,true)+':'+pad(f%rate,rate>100?3:2)}
export function parseTC(v:string,fps:number){
  if(!v.trim())throw Error('时间不能为空')
  const p=v.trim().replaceAll('：',':').split(':').map(x=>Number(x))
  if(!p.every(x=>Number.isFinite(x)&&x>=0)||p.length>4)throw Error('请输入时间码或秒数')
  if(p.length===4)return Math.round((p[0]*3600+p[1]*60+p[2])*Math.round(fps)+p[3])
  return Math.round(p.reduce((a,v)=>a*60+v,0)*fps)
}
export const end=(c:Clip)=>c.start+c.len
export const lengthOf=(s:Sequence)=>s.tracks.reduce((m,t)=>t.clips.reduce((z,c)=>Math.max(z,end(c)),m),0)
export const active=(p:Project)=>p.sequences.find(s=>s.id===p.active)||p.sequences[0]
/** Keep referenced child timelines available while testing work-in-progress cuts. */
export const audition=(p:Project,s:Sequence):Project=>({...p,active:s.id,sequences:[s,...p.sequences.filter(t=>t.id!==s.id)]})
export const primaryInput=(a:Asset)=>a.tag!=='帧序拟音'&&!a.reference&&!a.offline&&!a.changed&&!a.stem&&!a.separated&&!a.restored&&!a.warp&&!a.portrait&&!a.deform&&!a.compound&&!a.art&&!a.world&&!a.figure&&a.layer?.role!=='layer'
export const mediaBy=(p:Project,id?:string)=>p.media.find(a=>a.id===id)
export const findClip=(s:Sequence,id?:string)=>{
  if(!id)return
  for(const track of s.tracks){const c=track.clips.find(c=>c.id===id);if(c)return {track,c}}
}
export const frameAt=(c:Clip,f:number,fps:number)=>c.offset+(c.freeze?0:(f-c.start)*c.speed/fps)
export const isCovering=(c:Clip,f:number)=>c.start<=f&&f<end(c)
export const hasSound=(c:Clip,a?:Asset)=>!!(a?.audio&&!c.muted)
export const gain=(db:number)=>db<=-60?0:Math.pow(10,clamp(db,-60,30)/20)
export const track=(type:Lane,name:string):Track=>({id:uid(),type,name,clips:[],muted:false,locked:false,hidden:false,db:0})
export const sequence=(name='主时间线',w=1920,h=1080,fps=30):Sequence=>({
  id:uid(),name,w,h,fps:trueFPS(fps),bg:'#000000',masterDb:0,marks:[],
  tracks:[track('text','字幕'),track('video','叠加'),track('video','主画面'),track('audio','声音'),track('audio','配乐')]
})
export const project=(name:string,w=1920,h=1080,fps=30):Project=>{
  const s=sequence('主时间线',w,h,fps)
  return {format:FORMAT,schema:VERSION,id:uid(),name,created:now(),modified:now(),revision:1,label:'新建工程',by:'本机',media:[],sequences:[s],active:s.id}
}
export const defaultStyle=(caption=true):Style=>({font:'Microsoft YaHei',size:caption?0.048:0.086,fill:'#ffffff',stroke:caption?0.06:0.025,outline:'#101017',bg:'#07090c',box:0,bold:true,align:'center'})
export function makeClip(a:Asset|undefined,start:number,fps:number,extra:Partial<Clip>={}):Clip{
  const type:Lane=!a?'text':a.kind==='audio'?'audio':'video'
  const cap=!!extra.caption
  return {id:uid(),asset:a?.id,type,start:Math.max(0,Math.round(start)),len:Math.max(1,Math.round((!a||a.kind==='image'?4:a.duration)*fps)),offset:0,speed:1,name:a?.name||(cap?'字幕':'标题'),
    ...(!a?{text:cap?'添加字幕':'添加标题',style:defaultStyle(cap)}:{}),fit:'contain',
    x:0.5,y:cap?0.87:0.5,scale:1,rotation:0,flipX:false,flipY:false,opacity:1,
    db:0,muted:false,hidden:false,brightness:1,contrast:1,saturation:1,hue:0,blur:0,
    fadeIn:0,fadeOut:0,inFx:'fade',outFx:'fade',keys:[],crop:{l:0,t:0,r:0,b:0},mask:{shape:'none',x:0.5,y:0.5,w:0.75,h:0.75,inverse:false},...extra}
}
export const keyProps=props
export function newKey(c:Clip,f:number):Key{
  return {f,x:c.x,y:c.y,scale:c.scale,rotation:c.rotation,opacity:c.opacity,db:c.db}
}
export const curveNames:Record<string,[string,Ease|undefined]>={linear:['线性',undefined],both:['缓入缓出',[0,1]],in:['缓入',[0,.33]],out:['缓出',[.67,1]],hold:['保持','hold']}
export function easing(e:Ease|undefined,t:number){
 if(!e)return t
 if(e==='hold')return t>=1?1:0
 return t*(3*e[0]*(1-t)*(1-t)+3*e[1]*t*(1-t)+t*t)
}
/** Restrict a cubic easing function to a slice while preserving tangent velocities. */
export function sliceEase(e:Ease|undefined,start:number,stop:number):Ease|undefined{
 if(!e||e==='hold'||start===0&&stop===1)return e
 const d=easing(e,stop)-easing(e,start)
 if(Math.abs(d)<1e-10)return
 const slope=(a:number)=>((1-a)**2*e[0]+2*(1-a)*a*(e[1]-e[0])+a*a*(1-e[1]))*(stop-start)/d
 return [clamp(slope(start),0,1),clamp(1-slope(stop),0,1)]
}
export function atKey(c:Clip,f:number):Key{
  const keys=c.keys
  if(!keys.length)return newKey(c,f)
  if(f<=keys[0].f)return f===keys[0].f?{...keys[0]}:{...keys[0],arcs:undefined,ease:undefined,anchors:undefined,f}
  let lo=1,hi=keys.length
  while(lo<hi){const mid=(lo+hi)>>>1;if(keys[mid].f<f)lo=mid+1;else hi=mid}
  if(lo===keys.length)return {...keys.at(-1)!,f,arcs:undefined,ease:undefined,anchors:undefined}
  const l=keys[lo-1],r=keys[lo],mix=(f-l.f)/(r.f-l.f)
  if(f===r.f)return {...r}
  const o=newKey(c,f),a=easing(l.ease,mix)
  for(const k of keyProps)o[k]=l.arcs?.[k]?arcValue(l[k],r[k],handlesAt(l,r,k),mix):l[k]+(r[k]-l[k])*a
  if(l.ease)o.ease=sliceEase(l.ease,mix,1)
  if(l.arcs)o.arcs=slicedChannels(l,r,mix,1)
  return o
}
export function fades(c:Clip,f:number){
  const fi=c.fadeIn?clamp(f/c.fadeIn,0,1):1
  const fo=c.fadeOut?clamp((c.len-f)/c.fadeOut,0,1):1
  const at=(k:Clip['inFx'])=>(c.inFx===k?fi:1)*(c.outFx===k?fo:1)
  const zoom=at('zoom')
  return {fi,fo,a:fi*fo,zoom:.64+.36*zoom,circle:at('circle'),diagonal:at('diagonal'),open:at('open'),alpha:at('fade')*zoom,slide:(c.inFx==='slide'?fi-1:0)+(c.outFx==='slide'?1-fo:0),wipe:(c.inFx==='wipe'?fi:1)*(c.outFx==='wipe'?fo:1)}
}
export function dimensions(c:Clip,a:Asset,w:number,h:number){
  const sw=a.w*(1-c.crop.l-c.crop.r),sh=a.h*(1-c.crop.t-c.crop.b)
  if(c.fit==='stretch')return {w,h}
  const k=(c.fit==='cover'?Math.max:Math.min)(w/sw,h/sh)
  return {w:Math.max(2,Math.round(sw*k/2)*2),h:Math.max(2,Math.round(sh*k/2)*2)}
}
export const ratioSizes:Record<string,[number,number]>={'16:9':[1920,1080],'9:16':[1080,1920],'1:1':[1080,1080],'4:5':[1080,1350],'4:3':[1440,1080],'2.39:1':[1920,804]}
export function seqClone(source:Sequence,name:string){
  const s=structuredClone(source);s.id=uid();s.name=name
  const groups=new Map<string,string>()
  const remap=new Map(s.tracks.map(t=>[t.id,uid()]))
  for(const t of s.tracks){
    t.id=remap.get(t.id)!
    if(t.matte&&remap.has(t.matte.source))t.matte.source=remap.get(t.matte.source)!
    for(const c of t.clips){
    c.id=uid()
    if(c.group){if(!groups.has(c.group))groups.set(c.group,uid());c.group=groups.get(c.group)}
  }}
  for(const m of s.marks)m.id=uid()
  return s
}
export const usableName=(str:string)=>str.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/[\s.]+$/,'').slice(0,90)||'未命名'
export const sorted=(clips:Clip[])=>clips.sort((a,b)=>a.start-b.start)
export const stepSec=(seconds:number)=>Math.round(seconds*1000)/1000
export function assert(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message)}
export function mainTrack(s:Sequence,type:Lane){
  const tracks=s.tracks.filter(t=>t.type===type&&!t.locked)
  if(tracks.length)return type==='video'?tracks.at(-1)!:tracks[0]
  const t=track(type,type==='video'?'画面':type==='text'?'字幕':'声音')
  if(type==='audio')s.tracks.push(t);else s.tracks.unshift(t)
  return t
}
