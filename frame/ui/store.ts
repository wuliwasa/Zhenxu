
import {useCallback,useSyncExternalStore} from 'react'
import {adjustBounds} from '../core/layers'
import {clock} from './clock'
import {dropIdleSources} from './packet-source'
import {dropIdleWorkers} from './stream-client'
import {active,findClip,end,mediaBy,lengthOf,clamp,tc,type Snapshot,type Project,type Recent,type Clip,type Sequence,type Asset,type Task,type MediaInfo,type Prefs,type JobSpec,type Mark,type Report,type QC,type Track} from '../core/model'
import type {Op} from '../core/edit'

declare global {
 interface Window {
  zx:{call:(name:string,data?:any)=>Promise<any>,on:(fn:(e:string,x:any)=>void)=>()=>void,paths:(files:File[])=>string[],copy:(t:string)=>Promise<void>}
 }
}
import type {Permission} from '../core/access'
export type {Permission}
export type Workspace='edit'|'fx'|'color'|'mix'
export type Left='media'|'music'|'impact'|'search'|'captions'|'script'|'markers'
export type Right='inspector'|'agent'|'review'
import {joinSnapshot} from '../core/transaction'
export type Popup='filmCheck'|'recut'|'journal'|'returnHome'|'register'|'arc'|'beatmap'|'voicecut'|'letters'|'pace'|'isolation'|'world'|'orders'|'deform'|'spectral'|'subject'|'conform'|'trackList'|'spatial'|'desk'|'display'|'templates'|'regions'|'handbook'|'scenes'|'steady'|'sourceDesk'|'graph'|'art'|'precision'|'control'|'keyer'|'sample'|'rack'|'batch'|'signoff'|'roto'|'rig'|'voice'|'automation'|'channels'|'pin'|'commands'|'conflict'|'psd'|'cueSheet'|'translate'|'typography'|'portrait'|'trackMatte'|'align'|'locate'|'verifyPack'|'create'|'project'|'sequence'|'newseq'|'duplicate'|'settings'|'export'|'compare'|'tasks'|'history'|'keyboard'|'external'|'marker'|'confirm'|'watch'|'proof'|'tracking'|'retime'|'attributes'|'imageSequence'|'handoff'|'exchange'|'rhythm'|'figure'|'compound'|'board'|'paper'|'poly'|'transcript'|'go'|'rename'|'speech'|'asset'|'about'
export type Action={label:string;run:()=>void;keys?:string;disabled?:boolean;danger?:boolean;sep?:boolean}
const pointerChoice=():import('../core/gestures').StyleMode=>{
  try{const mode=localStorage.getItem('zx:pointer');if(mode==='off'||mode==='one')return mode}catch{}
  return 'multi'
}
import {isClient} from '../core/agent-transfer'
const savedClient=()=>{
 try{const key=localStorage.getItem('zx:client');if(isClient(key))return key}catch{}
 return 'toml'
}
type State={
 editorialReview?:{project:string;revision:number;flags:import('../core/story-pass').Flag[]}
 agentClient:string;handoff?:{client:string;project:string;prompt:string;sequence:string;task?:string;replaced?:boolean};visited?:boolean
 remarks?:{project:string;sequence:string;revision:number;list:import('../core/recut-scope').Remark[]}
 writing?:{project:string;sequence:string;revision:number;index:number;item:import('../core/recut-scope').Remark}
 recutBand?:import('../core/recut-scope').Band
 musicCount?:number;musicBusy?:boolean
 aiMode?:'series'|'focus';focusOnOpen?:boolean
 pointer:import('../core/gestures').StyleMode;unfold?:{sequence:string;revision:number}
 audition?:{base:Project;project:Project};ready:boolean;snap?:Snapshot;prefs:Prefs;max:boolean;recents:Recent[];info:Record<string,MediaInfo>;tasks:Task[];access:Permission;external:string;serviceTrust?:boolean
 opticSlot?:{id:string;slot:number};opticPick?:{id:string;slot:number;mode:'origin'|'mask';kind:string};transitionTarget?:{id:string};effectPage:string;inspectTab:string;workspace:Workspace;solo:string[];channel?:string;console:boolean;left:Left;right:Right;focus:string[];assets:string[];source?:string;sourcePos:number;draft?:Clip;layers?:Map<string,Clip>
 toast?:{text:string;error:boolean;open?:()=>void;label?:string};modal?:{name:Popup,data:any};menu?:{x:number;y:number;items:Action[]}
 zoom:number;magnet:boolean;scrub:boolean;mute:boolean;fit:boolean;volume:number;autoFollow:boolean;quality:number;safe:boolean;loop:boolean
 cachedPlayback:boolean;foldAudio:boolean;conflict:boolean;save:number;report?:Report;issueList?:QC[];agent:JobSpec;progress?:string;layout:number;sourceRange:Record<string,{start:number;end:number}>
}
const newSpec=():JobSpec=>({mode:'auto',prompt:'',ids:[],captions:true,export:true,ratio:'',useAI:true})
const defaults=()=>({remarks:undefined,writing:undefined,editorialReview:undefined,handoff:undefined,visited:false,recutBand:undefined,unfold:undefined,audition:undefined,cachedPlayback:true,foldAudio:true,conflict:false,effectPage:'effects',transitionTarget:undefined,inspectTab:'main',workspace:'edit' as Workspace,channel:undefined,solo:[] as string[],console:true,left:'media' as Left,right:'agent' as Right,focus:[] as string[],assets:[] as string[],source:undefined,sourcePos:0,sourceRange:{},layers:undefined,draft:undefined,report:undefined,issueList:undefined,zoom:0,progress:undefined,fit:true,agent:newSpec(),external:'',tasks:[] as Task[],info:{}})
export let state:State={...defaults(),agentClient:savedClient(),pointer:pointerChoice(),prefs:{} as Prefs,recents:[],max:false,ready:false,access:{on:false,ids:[],frames:false,words:false,edit:false,export:false},magnet:true,scrub:false,mute:false,volume:1,autoFollow:true,quality:-1,safe:false,loop:false,save:0,layout:0}
const listeners=new Set<()=>void>()
export function watch(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
const fields=new Map<keyof State,Set<()=>void>>()
export function set(patch:Partial<State>){
  if(state.recutBand&&!('recutBand' in patch)&&(
    ('snap' in patch&&patch.snap?.project!==state.snap?.project)||
    ('focus' in patch&&patch.focus!==state.focus)||patch.source
  ))patch={...patch,recutBand:undefined}
  const changed=(Object.keys(patch) as (keyof State)[]).filter(k=>!Object.is(patch[k],state[k]))
  if(!changed.length)return
  state={...state,...patch}
  for(const field of changed)fields.get(field)?.forEach(fn=>fn())
  listeners.forEach(fn=>fn())
}
export function use<K extends keyof State>(field:K){
 const subscribe=useCallback((fn:()=>void)=>{
   const subs=fields.get(field)||new Set<()=>void>()
   fields.set(field,subs);subs.add(fn)
   return ()=>{subs.delete(fn)}
 },[field])
 return useSyncExternalStore(subscribe,()=>state[field])
}
export const useProject=()=>use('snap')!.project
export const useSeq=()=>active(useProject())
export function selectWorkspace(workspace:Workspace){
 if(!state.snap)return
 const s=getS()
 const needsMedia=workspace==='color'||workspace==='fx'
 const list=s.tracks.filter(t=>t.type==='video'&&!t.locked&&!t.hidden).flatMap(t=>t.clips.filter(c=>!c.locked&&!c.hidden))
 const hit=list.find(c=>c.start<=clock.frame&&c.start+c.len>clock.frame)
 const ids=needsMedia&&hit&&!list.some(c=>state.focus.includes(c.id))?[hit.id]:state.focus
 set({workspace,source:undefined,inspectTab:workspace==='fx'?'effects':'main',focus:ids,solo:[],console:true,...(needsMedia?{right:'inspector' as const}:{})})
 clock.paint()
}
export const getP=()=>state.snap!.project
export const getS=()=>active(getP())
export const call=<T=any>(name:string,data?:any):Promise<T>=>window.zx.call(name,data)
export const url=(a:Asset,what='source')=>`zxmedia://asset/${a.hash}/${what}`
export const variant=(a:Asset,info=state.info[a.hash],playing=false)=>info?.proxy&&(state.quality>0||state.quality===-1&&playing||(a.streams?.length||0)>1||a.hdr||a.kind!=='video'||!['h264','av1','vp8','vp9'].includes(a.codec))?'proxy':'source'
export const running=(t:Task)=>['running','queued','paused'].includes(t.state)
export const close=()=>set({modal:undefined,menu:undefined})
export const popup=(name:Popup,data:any={})=>{if(name!=='tasks')clock.stop();set({modal:{name,data},menu:undefined})}
export const confirmIt=(title:string,body:string,yes:()=>any,ok='确定')=>popup('confirm',{title,body,yes,ok})
export const menu=(e:{clientX:number,clientY:number,preventDefault:()=>void},items:Action[])=>{
  e.preventDefault();set({menu:{x:e.clientX,y:e.clientY,items}})
}
let timer=0
export function toast(text:string,error=false,open?:()=>void,label?:string){
  clearTimeout(timer);set({toast:{text,error,open,label}})
  timer=window.setTimeout(()=>set({toast:undefined}),error?7300:4200)
}
export function fail(e:any){
  const v=String(e?.message||e||'未知错误').replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'').replace(/^Error: /,'')
  if(v.includes('磁盘上的工程已更改')&&state.snap){set({conflict:true,toast:undefined});popup('conflict');return}
  toast(v.slice(0,600),true)
}
export async function run<T=any>(name:string,data?:any):Promise<T|undefined>{
  try{return await call<T>(name,data)}catch(e){fail(e)}
}
export const copyText=async(str:string)=>{try{await window.zx.copy(str);toast('已复制')}catch(e){fail(e)}}
export const focus=(ids:string[],show=true,paint=true)=>{
  const same=ids===state.focus||ids.length===state.focus.length&&ids.every((id,i)=>id===state.focus[i])
  if(!ids.length&&state.recutBand)set({recutBand:undefined})
  if(same&&!state.source&&(!show||!ids.length||state.right==='inspector'))return
  const wasSource=!!state.source
  set({focus:same?state.focus:ids,source:undefined,...(show&&ids.length?{right:'inspector'}:{})})
  if(paint){if(wasSource)clock.paint();else clock.select()}
}
export const selectAsset=(ids:string[],show=false)=>{
  set({assets:ids,...(show?{source:ids[0],sourcePos:0,focus:[]}:{})})
  if(show)clock.stop()
}
export function toggleScrub(){
 clock.jogAt=-1
 set({scrub:!state.scrub})
 toast(state.scrub?'已开启拖动听音，拖动播放头或按左右方向键试听':'已关闭拖动听音')
 clock.paint()
}
import {titlePoster} from '../core/kinetic'
export function gotoFrame(f:number,ids?:string[],reveal=false,jog=false){
  if(ids)focus(ids,reveal,false)
  else if(state.source)set({source:undefined})
  if(jog)clock.scrub(f);else clock.seek(f)
  document.dispatchEvent(new CustomEvent('frame-show',{detail:f}))
}
export const pointTo=(c:Clip)=>gotoFrame(c.start,[c.id],true)
export const fit=()=>{set({fit:true,zoom:0});document.dispatchEvent(new Event('timeline-fit'))}
export async function addAdjustment(){
 const s=getS()
 const clips=state.focus.map(id=>findClip(s,id)?.c).filter((c):c is Clip=>!!c&&c.type==='video')
 const bounds=adjustBounds(s,clips)
 const r=await edit('添加调整层',{op:'adjustment',...bounds},true)
 if(r){set({right:'inspector',inspectTab:state.workspace==='fx'?'effects':state.workspace==='color'?'color':'main'});gotoFrame(bounds.start,r.ids,true)}
}
export const setDraft=(c?:Clip)=>{set({draft:c});clock.paint()}

let saving=Promise.resolve<any>(undefined)
export function edit(label:string,ops:Op|Op[],pick=false):Promise<{ids:string[],revision:number}|undefined>{
  const current=state.snap?.project
  if(!current)return Promise.resolve(undefined)
  const original=current.id,seq=current.active
  set({save:state.save+1})
  const promise=saving.then(async()=>{
    const p=state.snap?.project
    if(!p||p.id!==original||p.active!==seq)throw Error('时间线已切换，请重新选择片段')
    const result=await call('edit',{id:original,revision:p.revision,label,ops:Array.isArray(ops)?ops:[ops]})
    // IPC responses and the broadcast snapshot can arrive on different turns.
    // Serialize rapid edits on the committed revision, even when the UI event is still in flight.
    if(result?.revision&&state.snap?.project.id===original&&state.snap.project.revision<result.revision){
      await new Promise<void>((resolve,reject)=>{
       const timer=window.setTimeout(()=>{remove();reject(Error('保存已完成，等待工程同步超时。请核对版本。'))},5000)
       const remove=watch(()=>{
        const latest=state.snap?.project
        if(latest?.id!==original||latest.revision>=result.revision){remove();clearTimeout(timer);resolve()}
       })
      })
    }
    if(pick&&result?.ids?.length){
      const clips=result.ids.filter((id:string)=>findClip(getS(),id))
      if(clips.length)focus(clips)
    }
    return result
  }).catch(fail).finally(()=>set({save:Math.max(0,state.save-1)}))
  saving=promise;return promise
}
export async function restore(mode:'undo'|'redo'|'history',revision?:number){
  await saving;clock.stop()
  return run('history',{mode,revision})
}
let returning=false
export async function home(){
  if(returning||!state.snap)return
  if(state.modal&&state.modal.name!=='returnHome'){toast('请先完成或关闭当前对话框，再返回工程选择。',true);return}
  if(state.conflict){popup('conflict');return}
  const id=state.snap.project.id
  returning=true
  try{
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
    clock.stop()
    for(let i=0;i<4;i++){
      const queue=saving
      await queue
      if(state.snap?.project.id!==id||state.conflict)return
      if(queue!==saving)continue
      const result=await call<{recents?:Recent[];busy?:boolean;refresh?:boolean}>('return-home',{id,revision:state.snap.project.revision})
      if(result.busy){
        if(state.modal?.name!=='returnHome')popup('returnHome')
        return
      }
      if(result.refresh){await new Promise(r=>setTimeout(r,60));continue}
      if(result.recents)set({recents:result.recents})
      return
    }
    toast('工程有新改动，请确认已保存后重试。',true)
  }catch(e){fail(e)}finally{returning=false}
}
export async function start(){
  clock.onChange(()=>{
    if(state.snap)void call('play-state',{id:state.snap.project.id,playing:clock.playing}).catch(()=>{})
  })
  window.zx.on((e,v)=>{
    if(e==='series-state'||e==='series-tick'){document.dispatchEvent(new CustomEvent(e,{detail:v}));return}
    if(e==='working-view'){if(state.pointer!=='off'&&state.snap?.project.id===v.project)document.dispatchEvent(new CustomEvent('working-view',{detail:v}));return}
    if(e==='gesture'){if(state.pointer!=='off'&&state.snap?.project.id===v.project)document.dispatchEvent(new CustomEvent('agent-read',{detail:v}));return}
    if(e==='process-changed'){document.dispatchEvent(new CustomEvent('journal-refresh',{detail:v.id}));return}
    if(e==='request-home'){if(state.snap?.project.id===v)void home();return}
    if(e==='state'){
      const snap=v.change?joinSnapshot(state.snap?.project,v.change):v.snap as Snapshot|undefined
      if(v.change&&!snap){
         void call('initial').then(data=>{
           const latest:Snapshot|undefined=data.snapshot
           if(latest&&latest.project.id===v.change.project.id&&(!state.snap||state.snap.project.revision<latest.project.revision)){
             set({snap:latest,focus:[],assets:[],draft:undefined});clock.setSequence(active(latest.project),true)
           }
         }).catch(fail)
         return
      }
      const p=snap?.project
      const switched=v.opened||p?.active!==state.snap?.project.active
      const seq=p?active(p):undefined
      const keys=!switched&&state.focus.length&&seq?new Set(seq.tracks.flatMap(t=>t.clips.map(c=>c.id))):undefined
      const akeys=!v.opened&&state.assets.length&&p?new Set(p.media.map(a=>a.id)):undefined
      set({...(v.opened?{...defaults(),aiMode:p&&state.focusOnOpen?'focus' as const:undefined,focusOnOpen:false,modal:undefined,menu:undefined}:{}),snap,
        focus:switched?[]:keys&&!state.focus.every(x=>keys.has(x))?state.focus.filter(x=>keys.has(x)):state.focus,
        assets:v.opened?[]:akeys&&!state.assets.every(x=>akeys.has(x))?state.assets.filter(x=>akeys.has(x)):state.assets,
        ...(switched?{remarks:undefined,writing:undefined,fit:true,source:undefined,zoom:0,report:undefined,issueList:undefined,solo:[],channel:undefined}:{}),draft:undefined})
      clock.setSequence(seq,switched)
      // Adjacent edits reuse recently decoded indices. Project switches release them.
      if(v.opened){dropIdleSources();dropIdleWorkers()}
      if(v.opened&&p){
        void run('media-info').then(info=>{if(info&&state.snap?.project.id===p.id)set({info:{...info,...state.info}})})
        const n=p.media.filter(a=>a.offline||a.changed).length
        if(p.label.includes('已从版本记录恢复'))toast(p.label+'。已打开新工程副本。'+(n?n+' 份素材需要重连。':''),true)
        else if(n)toast(n+' 份素材丢失或已改动，请重连原片',true)
      }
    }else if(e==='media'){
      const changed=Object.keys(v).some(k=>!state.info[k]||state.info[k].proxy!==v[k].proxy||!!state.info[k].busy!==!!v[k].busy||state.info[k].error!==v[k].error)
      set({info:{...state.info,...v}})
      if(changed)clock.paint()
    }else if(e==='max')set({max:v})
    else if(e==='external')set({external:v,visited:true})
    else if(e==='editorial-review'&&state.access.on)set({editorialReview:v})
    else if(e==='connection-added')set({access:v})
    else if(e==='connection')set({access:v,...(!v.on||!state.access.on||JSON.stringify(state.access)!==JSON.stringify(v)?{external:'',visited:false,handoff:undefined,editorialReview:undefined}:{})})
    else if(e==='model-capabilities')set({prefs:{...state.prefs,...v}})
    else if(e==='model-progress')document.dispatchEvent(new CustomEvent('zx-model-progress',{detail:v}))
    else if(e==='service-trust')set({serviceTrust:!!v})
    else if(e==='warning')toast(v,true)
    else if(e==='task'){
      const t=v as Task
      const tasks=[...state.tasks],i=tasks.findIndex(g=>g.id===t.id)
      if(i<0)tasks.unshift(t);else tasks[i]=t
      const result=t.result
      set({tasks:tasks.slice(0,120),...(t.kind==='agent'?{progress:t.id}:{})})
      if(t.kind==='recut')return
      if(t.kind==='series'){
        if(t.state==='error')toast(t.detail,true)
        else if(t.state==='done'&&state.aiMode!=='series')toast(t.detail,false,()=>set({aiMode:'series'}),'查看')
        return
      }
      if(t.state==='done'){
        if(result?.report)set({report:result.report})
        if(t.kind==='agent'&&result?.reports?.length)set({report:result.reports[0]})
        if(t.kind==='agent'||t.kind==='psd')fit()
        if(t.kind==='agent'&&result?.posterTitle&&state.snap?.project.active===result.sequences?.[0]&&!clock.playing&&!clock.frame&&!state.modal&&!state.focus.length){
           const hit=findClip(getS(),result.posterTitle)
           if(hit)gotoFrame(titlePoster(hit.c))
        }
        if(t.kind==='spectral'&&result?.ids?.length){const hit=findClip(getS(),result.ids[0]);if(hit){set({channel:hit.track.id,source:undefined,focus:[hit.c.id]});if(result.asset)set({assets:[result.asset]})}}
        if(t.kind==='compound'&&result?.ids?.length){const hit=findClip(getS(),result.ids[0]);if(hit)pointTo(hit.c)}
        if(t.kind==='import'&&result?.ids?.length)set({left:'media'})
        if((t.kind==='channels'||t.kind==='isolate')&&result?.assets?.length){if(t.kind==='isolate'&&result.ids?.length)set({focus:[result.ids[0]]});set({assets:result.assets,source:undefined});if(result.ids?.length){set({workspace:'mix',console:true,channel:getS().tracks.find(t=>t.clips.some(c=>c.id===result.ids[0]))?.id})}else set({workspace:'edit',left:'media'})}
        if(t.kind==='speech')set({left:'captions'})
        if(state.aiMode!=='focus'||!['agent','export','import'].includes(t.kind))toast(t.detail,false,()=>popup('tasks',{id:t.id}),'查看')
      }
      if(t.state==='error'&&t.detail.includes('磁盘上的工程已更改'))fail(t.detail)
      else if(t.state==='error')toast(t.detail,true,()=>popup('tasks',{id:t.id}),'详情')
    }
  })
  const x=await call('initial')
  set({ready:true,aiMode:x.inSeries?'series':undefined,snap:x.snapshot||undefined,recents:x.recents,prefs:x.prefs,quality:x.prefs.preview,info:x.info,tasks:x.tasks,access:x.permission,serviceTrust:x.serviceTrust,max:x.max})
  if(x.snapshot)clock.setSequence(active(x.snapshot.project),true)
  void call('ready')
}
export function addAssets(ids=state.assets,mode:'append'|'insert'|'overwrite'|'layer'='append',at=clock.frame,track?:string){
  const s=getS(),p=getP()
  let f=mode==='append'?lengthOf(s):at
  const ops:Op[]=[]
  for(const id of ids){
    const a=mediaBy(p,id)
    if(!a)continue
    const range=state.sourceRange[id]
    const offset=range?.start||0
    const len=Math.max(1,Math.round((a.kind==='image'?4:(range?.end??a.duration)-offset)*s.fps))
    ops.push({op:'add',asset:id,start:f,offset,len,track,mode});f+=len
  }
  if(!ops.length){toast('请先选择素材');return}
  const start=ops[0].start
  void edit('添加 '+ops.length+' 个片段',ops,true).then(result=>{if(result){gotoFrame(start);if(!lengthOf(s))fit()}})
}
export function addText(caption=false,text?:string,extra?:any){
  const s=getS(),frame=clock.frame
  const track=s.tracks.find(t=>!t.locked&&t.type==='text'&&!t.clips.some(c=>end(c)>frame&&c.start<frame+3*s.fps))
  const ops:Op[]=track?[]:[{op:'newTrack',type:'text',name:caption?'字幕':'文字'}]
  ops.push({op:'text',start:frame,len:Math.round(s.fps*(caption?2.5:3)),text:text||(caption?'添加字幕':'添加标题'),caption,track:track?.id||'$last',patch:extra})
  return edit(caption?'添加字幕':'添加文字',ops,true)
}
export function split(f=clock.frame,ids=state.focus){
  const s=getS(),available=s.tracks.filter(t=>!t.locked).flatMap(t=>t.clips.filter(c=>!c.locked&&f>c.start&&f<end(c)&&(!ids.length||ids.includes(c.id))).map(c=>c.id))
  if(!available.length){toast('把播放头移到要分割的片段内部');return}
  return edit('分割片段',{op:'split',ids:available,frame:f},true)
}
export function del(ripple=false,ids=state.focus){
  const s=getS()
  if(!ids.length&&s.in!=null&&s.out!=null)return edit(ripple?'波纹删除区间':'清除区间',{op:'range',start:s.in,end:s.out,ripple})
  if(!ids.length){toast('请先选择片段或设置入点和出点');return}
  if(!ripple)return edit('删除片段',{op:'delete',ids})
  const clips=ids.map(id=>findClip(s,id)!.c)
  const sorted=clips.sort((a,b)=>a.start-b.start),ranges:{start:number,end:number}[]=[]
  for(const c of sorted){
    const span=ranges.at(-1)
    if(!span||span.end<c.start)ranges.push({start:c.start,end:end(c)})
    else span.end=Math.max(span.end,end(c))
  }
  const ops=ranges.reverse().map(r=>({op:'range',...r,ripple:true}))
  return edit('波纹删除 · 所有未锁定轨道',ops)
}
export function setPoint(what:'in'|'out'|'reset'){
  const s=getS(),v=clock.frame
  const patch=what==='reset'?{in:undefined,out:undefined}:what==='in'?{in:v,out:s.out!=null&&s.out<=v?undefined:s.out}:{out:v+1,in:s.in!=null&&s.in>v?undefined:s.in}
  return edit(what==='reset'?'清除出入点':what==='in'?'设置入点':'设置出点',{op:'sequence',patch})
}
export function libraryUpdated(next:import('../core/music').MusicList){
  set({musicCount:next.songs.length})
  window.dispatchEvent(new CustomEvent('zx-library',{detail:next}))
}
export async function addMusic(paths?:string[],auto=false){
  if(state.musicBusy&&!auto){toast('正在导入上一批配乐');return true}
  if(state.musicBusy&&auto){toast('请等待当前文件夹导入完毕');return true}
  set({musicBusy:true})
  try{
    const next=await call<import('../core/music').MusicList|undefined>(paths?'music-drop':'music-import',{dir:true,paths,auto})
    if(!next)return !auto
    libraryUpdated(next)
    toast(['曲库已加入 '+(next.added||0)+' 首',next.duplicate?'跳过重复 '+next.duplicate+' 首':'',next.skipped?'无法读取 '+next.skipped+' 项':'','共 '+next.songs.length+' 首'].filter(Boolean).join(' · '),!!next.skipped)
    return true
  }catch(e){fail(e);return true}
  finally{set({musicBusy:false})}
}
export async function dropFiles(f:File[],place=false){
  const paths=window.zx.paths(f)
  if(paths.length){
    const focus=!state.snap&&!paths.some(p=>/\.zxproj$/i.test(p))
    if(focus)set({focusOnOpen:true})
    try{
      if(!place&&(!state.snap||state.aiMode==='focus'||state.right==='agent')&&await addMusic(paths,true))return
      return await run('drop',{paths,place})
    }
    finally{if(focus&&!state.snap)set({focusOnOpen:false})}
  }
}
export const assetName=(a:Asset)=>a.name.replace(/\.[^.]+$/,'')
export const clipName=(c:Clip)=>c.type==='text'?c.text||c.name:c.name
export const version=(v:number)=>'v'+String(v).padStart(3,'0')
export const dirname=(file:string)=>file.slice(0,file.lastIndexOf('\\'))
export const basename=(file:string)=>file.split(/[\\/]/g).at(-1)||''
export const when=(v:string|number)=>new Date(v).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
