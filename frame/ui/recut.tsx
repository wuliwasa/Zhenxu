import React,{memo,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Check,ChevronDown,Copy,Film,LoaderCircle,Pause,Play,RefreshCw,RotateCcw,WandSparkles,X} from 'lucide-react'
import {active,audition,clamp,end,isCovering,lengthOf,parseTC,tc,type Project,type Sequence} from '../core/model'
import {initialScope,targets,canReplace,musicLane,type Band,type RecutRequest} from '../core/recut-scope'
import {Button,Icon,Modal,Select,dragFrames} from './common'
import {clock,useSpeed} from './clock'
import {mirrorOutput,unlockAudio} from './compositor'
import {call,close,getS,gotoFrame,set,state,toast,url,use,useProject} from './store'
import {PointerEngine,hues} from './pointer-engine'
import {type Gesture,type Role,roles} from '../core/gestures'
import type {Change} from '../core/recut'
import {usableForAccent} from '../core/accent'
import {AgentPicker} from './agent-choice'
import {isClient,agentName} from '../core/agent-transfer'
import './recut.css'

type Preview={slots?:{index:number;frame:number;on:boolean}[];id:string;direct:boolean;seq:Sequence;summary:string;notes:string[];vision:boolean;spots:Band[];kinds:Change['kind'][];variant:number}
const message=(e:unknown)=>String(e instanceof Error?e.message:e).replace(/^Error invoking remote method .*?Error: /,'')
const withdraw=(key:string)=>{if(key)void call('recut-withdraw',{key}).catch(()=>{})}
const discard=(id?:string)=>{if(id)void call('recut-discard',{id}).catch(()=>{})}
const pct=(part:number,total:number)=>100*part/total+'%'
const cameraChoices=['节奏更紧凑','突出细节','调整切点']
// Keep freely typed instructions, including quoted commas in subtitles.
function phrases(text:string){
 const parts:string[]=[]
 let from=0,close=''
 for(let i=0;i<text.length;i++){
   const ch=text[i]
   if(close){if(ch===close)close='';continue}
   const q='“「『"'.indexOf(ch)
   if(q>=0){close='”」』"'[q];continue}
   if(/[,，。；;]/.test(ch)){parts.push(text.slice(from,i));from=i+1}
 }
 parts.push(text.slice(from))
 return parts.map(x=>x.trim()).filter(Boolean)
}
const points:Record<Change['kind'],[Role,string]>={
 take:['insert','替换镜头'],roll:['picture','移动切点'],detail:['picture','推近细节'],punch:['picture','切入近景'],
 duck:['music','压低配乐'],soften:['effects','减弱特效'],caption:['text','修改字幕'],readable:['text','增强对比']
}
function ChangeMap({draft,range,fps}:{draft:Preview;range:Band;fps:number}){
 const [lo,hi]=range,host=useRef<HTMLDivElement>(null),mode=use('pointer')
 const rows=useMemo(()=>{
   const by=new Map<Role,number[][]>()
   for(const i of draft.kinds.map((_,k)=>k).sort((a,b)=>draft.spots[a][0]-draft.spots[b][0])){
     const role=points[draft.kinds[i]][0]
     if(!by.has(role))by.set(role,[])
     const group=by.get(role)!
     const line=group.find(r=>draft.spots[r[r.length-1]][1]<=draft.spots[i][0])
     if(line)line.push(i);else group.push([i])
   }
   return [...by].flatMap(([role,lines])=>lines.map(indices=>[role,indices] as const))
 },[draft])
 useLayoutEffect(()=>{
   if(!host.current||mode==='off')return
   const layer=new PointerEngine(host.current,'recut',mode)
   const moves:Gesture[]=draft.kinds.map((k,i)=>({role:points[k][0],title:points[k][1],clip:String(i),frame:draft.spots[i][0]}))
   const id=requestAnimationFrame(()=>layer.push(moves))
   const reset=()=>{cancelAnimationFrame(id);layer.clear()}
   const parent=host.current.closest('.modal-body')
   parent?.addEventListener('scroll',reset)
   window.addEventListener('resize',reset)
   document.addEventListener('pointerdown',reset,true)
   return ()=>{cancelAnimationFrame(id);layer.destroy();parent?.removeEventListener('scroll',reset);window.removeEventListener('resize',reset);document.removeEventListener('pointerdown',reset,true)}
 },[draft,mode])
 return <div className="rc-changes" aria-label="选区内的改动">
   {rows.map(([role,indexes])=><div className="rc-change" key={role+indexes[0]} style={{color:hues[role]}}>
     <span>{role==='effects'?'特效':roles[role]}</span>
     <div>{indexes.map(i=>{
       const [a,b]=draft.spots[i],label=points[draft.kinds[i]][1]
       return <button key={i} data-rc-change={i} aria-label={label+' '+tc(a,fps)} title={label+' · '+tc(a,fps)+' – '+tc(b,fps)}
         style={{left:pct(a-lo,hi-lo),width:pct(b-a,hi-lo)}} onClick={()=>clock.seek(Math.floor((a+b-1)/2))}>{label}</button>
     })}<Marker length={hi-lo} start={lo} fps={fps}/></div>
   </div>)}
   <div ref={host} className="ai-pointers" aria-hidden="true"/>
 </div>
}
const Marker=memo(function Marker({length,fps,start=0}:{length:number;fps:number;start?:number}){
 const hand=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
   const show=()=>{if(hand.current){hand.current.style.left=pct(clamp(clock.frame-start,0,length),length);hand.current.title=tc(clock.frame,fps)}}
   show();return clock.on(show)
 },[length,fps,start])
 return <span className="rc-hand" ref={hand}/>
})
const Screen=memo(function Screen({s}:{s:Sequence}){
 const ref=useRef<HTMLCanvasElement>(null)
 useLayoutEffect(()=>mirrorOutput(src=>{
   const dst=ref.current
   if(!dst)return
   const z=Math.min(1,1280/src.width,820/src.height),w=Math.max(1,Math.round(src.width*z)),h=Math.max(1,Math.round(src.height*z))
   if(dst.width!==w||dst.height!==h){dst.width=w;dst.height=h}
   dst.getContext('2d')!.drawImage(src,0,0,w,h)
 }),[])
 return <canvas aria-label="选区预览" width={s.w} height={s.h} ref={ref}/>
})
const Time=memo(function Time({fps}:{fps:number}){
 const ref=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
   const read=()=>{if(ref.current)ref.current.textContent=tc(clock.frame,fps)}
   read();return clock.on(read)
 },[fps])
 return <span className="rc-time" ref={ref}/>
})
function Endpoint({v,fps,label,change,disabled}:{v:number;fps:number;label:string;change:(v:number)=>void;disabled:boolean}){
 const value=tc(v,fps)
 return <input key={value} aria-label={label} defaultValue={value} disabled={disabled} title={label+' · 可输入秒数或时码，上下键逐帧调整'}
   onFocus={e=>e.target.select()} onKeyDown={e=>{
     if(e.key==='Enter')e.currentTarget.blur()
     if(e.key==='Escape'){e.preventDefault();e.currentTarget.value=value;e.currentTarget.blur()}
     if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();e.currentTarget.value=tc(Math.max(0,parseOr(e.currentTarget.value,fps,v)+(e.key==='ArrowUp'?1:-1)),fps)}
   }}
   onBlur={e=>{const n=parseOr(e.target.value,fps,v);e.target.value=value;if(n!==v)change(n)}}/>
}
function parseOr(str:string,fps:number,fallback:number){try{return parseTC(str,fps)}catch{return fallback}}
const Strip=memo(function Strip({p,len}:{p:Project;len:number}){
 const pictures=active(p).tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(c=>c.asset&&!c.hidden&&!c.adjustment))
 const media=new Map(p.media.map(a=>[a.id,a]))
 return <div className="rc-stills">{Array.from({length:16},(_,i)=>{
   const c=pictures.find(k=>isCovering(k,Math.floor((i+.5)*len/16)))
   const a=c&&media.get(c.asset!)
   return a&&!a.offline&&!a.changed?<img key={i} alt="" draggable={false} src={url(a,'thumb')} onError={e=>{e.currentTarget.style.visibility='hidden'}}/>:<span key={i}/>
 })}</div>
})
function BandEditor({p,range,setRange,preview,disabled}:{p:Project;range:Band;setRange:(r:Band,at?:number)=>void;preview?:Preview;disabled:boolean}){
 const s=active(p),len=useMemo(()=>lengthOf(s),[s]),[lo,hi]=range
 const root=useRef<HTMLDivElement>(null),rate=useSpeed()
 const edge=(side:0|1,n:number)=>{
   const value=side===0?clamp(n,0,hi-1):clamp(n,lo+1,len)
   setRange(side===0?[value,hi]:[lo,value],side===0?value:value-1)
 }
 function start(e:React.PointerEvent,mode:'scrub'|'start'|'stop'|'new'){
   if(e.button!==0||!root.current)return
   e.stopPropagation()
   const box=root.current.getBoundingClientRect()
   const at=(x:number)=>clamp(Math.round((x-box.left)*len/box.width),0,len)
   const origin=at(e.clientX),home=clock.frame
   const move=(v:PointerEvent)=>{
     const n=at(v.clientX)
     if(mode==='scrub')clock.seek(clamp(n,lo,hi-1))
     else if(mode==='new'){
       if(Math.abs(v.clientX-e.clientX)>3&&n!==origin)setRange([Math.min(n,origin),Math.max(n,origin)],Math.min(n,origin))
     }else edge(mode==='start'?0:1,n)
   }
   if(mode==='scrub')move(e.nativeEvent)
   dragFrames(e,move,(_,cancel)=>{if(cancel)setRange(range,home)},'ew-resize')
 }
 const locked=disabled||!!preview
 return <>
  <div className="rc-transport">
   <Icon title={rate?'暂停':'播放选区'} icon={rate?Pause:Play} onClick={()=>{unlockAudio();clock.toggle()}}/>
   <Icon title="从选区开头播放" icon={RotateCcw} onClick={()=>{unlockAudio();clock.seek(lo);clock.play()}}/>
   <Time fps={s.fps}/><span className="grow"/>
   <Endpoint label="重剪起点" v={lo} fps={s.fps} change={n=>edge(0,n)} disabled={locked}/><span>–</span>
   <Endpoint label="重剪终点" v={hi} fps={s.fps} change={n=>edge(1,n)} disabled={locked}/>
   <span className="rc-duration">{Number(((hi-lo)/s.fps).toFixed(2))} 秒</span>
  </div>
  <div className="rc-strip" ref={root} onPointerDown={e=>start(e,locked?'scrub':'new')} title={locked?'拖动查看选区':'拖动左右边界缩放选区，或在暗处重新划一段'}>
   <Strip p={p} len={len}/>
   <div className="rc-shade" style={{right:pct(len-lo,len)}}/><div className="rc-shade" style={{left:pct(hi,len)}}/>
   <div className="rc-band" style={{left:pct(lo,len),width:pct(hi-lo,len)}} onPointerDown={e=>start(e,!locked&&e.shiftKey?'new':'scrub')}>
     {!locked&&([0,1] as const).map(k=><button key={k} className={'rc-handle edge'+k} role="slider" aria-label={k?'移动终点':'移动起点'}
       aria-valuemin={k?lo+1:0} aria-valuemax={k?len:hi-1} aria-valuenow={range[k]} aria-valuetext={tc(range[k],s.fps)}
       onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();edge(k,range[k]+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?10:1))}}}
       onPointerDown={e=>start(e,k?'stop':'start')}/>)}
   </div>
   {preview?.spots.map(([a,b],i)=><span key={i} className="rc-spot" style={{left:pct(a,len),width:pct(b-a,len)}}/>)}
   <Marker fps={s.fps} length={len}/>
  </div>
 </>
}

export function RecutDialog({seed='',notes,videoIds}:{seed?:string;videoIds?:string[];notes?:NonNullable<typeof state.remarks>}){
 const comments=notes?.list
 const live=useProject(),[p]=useState(live),s=active(p)
 const [home]=useState(()=>({frame:clock.frame,repeat:clock.repeat,source:state.source,solo:state.solo,channel:state.channel,initial:initialScope(p,state.focus,state.recutBand,clock.frame)}))
 const initial=useMemo(()=>comments?.length?{...home.initial,reason:comments.length+' 条修改意见',ids:[] as string[],range:[Math.min(...comments.map(c=>c.from)),Math.max(...comments.map(c=>c.to))] as Band}:home.initial,[home,comments])
 const [range,R]=useState<Band>(initial.range),[all,All]=useState(!initial.ids.length)
 const [prompt,P]=useState(seed),[choose,C]=useState(false),[source,S]=useState('')
 const [preview,D]=useState<Preview>(),[original,A]=useState(false)
 const [busy,B]=useState(false),[saving,W]=useState(false),[error,E]=useState('')
 const [picking,Picking]=useState(false)
 const [job,J]=useState(''),tasks=use('tasks'),task=tasks.find(t=>t.id===job)
 const access=use('access'),[waiting,Wait]=useState(false)
 const client=use('agentClient'),direct=isClient(client),name=agentName(client)
 const restricted=direct&&access.on&&(!access.edit||!access.words)
 const ref=useRef({alive:true,job:'',draft:'',key:'',adopted:false,run:0,saving:false})
 const stale=!!notes&&(notes.project!==p.id||notes.revision!==p.revision||notes.sequence!==p.active)||live.id!==p.id||live.revision!==p.revision||live.active!==p.active
 const ids=useMemo(()=>all?[]:initial.ids,[all,initial])
 const hits=useMemo(()=>targets(p,{...initial,range,ids,...(comments?{comments}:{})}),[range,ids,p,comments])
 const pictures=useMemo(()=>hits.filter(b=>usableForAccent(b.track,b.clip)),[hits])
 const shots=pictures.length>0
 const adjacent=useMemo(()=>{
   const edges=new Map<string,Set<number>>()
   for(const b of pictures){
     if(!edges.has(b.track.id))edges.set(b.track.id,new Set())
     const found=edges.get(b.track.id)!
     if(found.has(b.clip.start))return true
     found.add(end(b.clip))
   }
   return false
 },[pictures])
 const options=useMemo(()=>{
   const ids=new Set(pictures.map(b=>b.clip.asset))
   return p.media.filter(a=>canReplace(a)&&(ids.size!==1||!ids.has(a.id)))
 },[pictures,p])
 const trial=useMemo(()=>preview?audition(p,preview.seq):p,[preview,p])
 const showing=original?p:trial
 const [lo,hi]=range
 function release(){
   if(state.audition?.base!==p)return
   clock.stop();clock.repeat=home.repeat
   const same=state.snap?.project===p
   set({audition:undefined,...(same?{source:home.source,solo:home.solo,channel:home.channel}:{})})
   if(state.snap){clock.setSequence(getS());if(same)clock.seek(home.frame)}
 }
 useLayoutEffect(()=>{
   const r=ref.current
   r.alive=true
   const off=window.zx.on((event,data)=>{
     if(event==='recut-ready'&&r.key&&data.key===r.key){
       r.job=data.id;J(data.id);Wait(false)
     }else if(event==='connection'&&r.key&&!r.saving){
       stop();back();E('外部连接已更改，邀请已取消。请检查授权后重新复制。')
     }
   })
   return ()=>{
     off();withdraw(r.key)
     r.alive=false;r.run++;discard(r.job);if(!r.adopted)discard(r.draft)
     release()
   }
 },[])
 useLayoutEffect(()=>{
   if(stale){release();return}
   const playing=clock.playing
   clock.stop();clock.repeat=true
   const first=!state.audition
   set({audition:{base:p,project:showing},...(first?{source:undefined,solo:[],channel:undefined}:{})})
   clock.setSequence({...active(showing),in:lo,out:hi})
   clock.seek(first?home.frame>lo&&home.frame<hi?home.frame:Math.min(hi-1,lo+Math.round(Math.min((hi-lo)/3,s.fps*.45))):clamp(clock.frame,lo,hi-1))
   if(playing)clock.play()
 },[showing,stale,lo,hi])
 const resize=(r:Band,at?:number)=>{
   if(stale||busy||preview)return
   clock.stop();R(r);E('');if(at!==undefined)clock.seek(at)
 }
 const stop=()=>{
   const r=ref.current
   r.run++;discard(r.job);withdraw(r.key);r.key='';Wait(false);r.job='';J('');B(false)
 }
 const cancel=()=>{if(!ref.current.saving){stop();close()}}
 const back=()=>{clock.stop();withdraw(ref.current.key);ref.current.key='';discard(ref.current.draft);ref.current.draft='';D(undefined);A(false);E('')}
 const start=async(share=direct)=>{
   if(share&&restricted)return
   const r=ref.current
   if(stale||busy||r.job||r.saving)return
   if(!hits.length){E('标记处没有可修改的片段，请检查范围和锁定状态。');return}
   if(choose&&!options.some(a=>a.id===source)){E('请先选一份可用的替换素材，或关闭换镜头。');return}
   clock.stop();B(true);E('')
   const run=++r.run
   if(comments&&!share){E('请由外部 Agent 逐条处理修改意见。');B(false);return}
   const q:RecutRequest={...(comments?{comments}:{}),project:p.id,revision:p.revision,sequence:p.active,range,ids,prompt:prompt.trim(),variant:preview?preview.variant+1:0,...(source?{source}:{})}
   try{
     if(share){
       const key=await call<string>('recut-share',{...q,client,videoIds})
       if(!r.alive||r.run!==run){withdraw(key);return}
       r.key=key;Wait(true)
       return
     }
     const id=await call<string>('recut-plan',q)
     if(!r.alive||r.run!==run){discard(id);return}
     r.job=id;J(id)
   }catch(e){if(r.alive&&r.run===run){E(message(e));B(false)}}
 }
 // The explicit “copy N comments” action is also the invitation. A microtask
 // lets an unmount or a strict-mode replay cancel the pending copy.
 useEffect(()=>{
   if(!comments||!direct)return
   let live=true
   queueMicrotask(()=>{if(live)void start(true)})
   return ()=>{live=false}
 },[])
 useEffect(()=>{
   if(!task||!job||!['error','done','cancelled'].includes(task.state))return
   const r=ref.current,run=r.run
   const done=()=>{if(r.alive&&r.run===run){r.job='';J('');B(false);if(r.key){withdraw(r.key);r.key='' }}}
   if(task.state!=='done'){if(task.state==='error')E(task.detail);done();return}
   void call<Preview>('recut-preview',{id:job}).then(res=>{
     if(!r.alive||run!==r.run||r.job!==job)return
     discard(r.draft);r.draft=job
     r.key=''
     D({...res,id:job,variant:preview?preview.variant+1:0});A(false)
     const [a,b]=res.spots[0]
     clock.seek(Math.floor((a+b-1)/2))
   }).catch(e=>{if(r.alive&&r.run===run)E(message(e))}).finally(done)
 },[job,task?.state])
 const chooseNote=async(index:number)=>{
   if(!preview?.slots||busy||saving||picking||stale)return
   const selected=preview.slots.filter(x=>x.index===index?!x.on:x.on).map(x=>x.index)
   if(!selected.length)return E('请至少选中一处。全部不满意可以放弃这版。')
   clock.stop();Picking(true);E('')
   try{
     const update=await call<Preview>('recut-preview',{id:preview.id,selected})
     if(ref.current.alive){D({...preview,...update});A(false);clock.seek(preview.slots.find(x=>x.index===index)!.frame)}
   }catch(e){E(message(e))}finally{Picking(false)}
 }
 const save=async()=>{
   const r=ref.current
   if(!preview||r.saving||stale||busy||picking)return
   clock.stop();r.saving=true;W(true);E('')
   try{
     const result=await call('recut-adopt',{id:preview.id})
     r.adopted=true
     if(!r.alive)return
     release();close()
     if(comments&&state.snap?.project.active===result.active){
       const pending=comments.filter((_,i)=>!preview.slots?.some(v=>v.index===i&&v.on))
       if(pending.length)set({remarks:{project:p.id,sequence:result.active,revision:result.revision,list:pending}})
     }
     if(state.snap?.project.active===result.active){gotoFrame(lo);toast('已采用重剪版本，原时间线已保留。',false,()=>{if(state.snap?.project.revision===result.revision&&state.snap?.project.active===result.active)void call('history',{mode:'undo'}).catch(e=>toast(message(e),true));else toast('已有其他修改，请从版本记录查看原版。')},'撤销')}
   }catch(e){r.saving=false;W(false);E(message(e))}
 }
 useEffect(()=>{
   const key=(e:KeyboardEvent)=>{
     if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||(e.target as HTMLElement)?.closest('input,textarea,select,[role=slider]')||stale)return
     if(e.key===' '&&(e.target as HTMLElement)?.closest('button'))return
     if(e.key===' '){unlockAudio();clock.toggle()}
     else if(e.key==='ArrowLeft'||e.key==='ArrowRight')clock.seek(clamp(clock.frame+(e.key==='ArrowRight'?1:-1),lo,hi-1))
     else if(preview&&(e.key.toLowerCase()==='a'||e.key.toLowerCase()==='b'))A(e.key.toLowerCase()==='a')
     else return
     e.preventDefault()
   }
   window.addEventListener('keydown',key)
   return ()=>window.removeEventListener('keydown',key)
 })
 const parts=phrases(prompt)
 const nonCamera=parts.filter(x=>!cameraChoices.includes(x))
 function suggest(x:string){
   const next=parts.includes(x)?parts.filter(a=>a!==x):[...cameraChoices.includes(x)?nonCamera:parts,x]
   const value=next.join('，')
   if(value.length>500){E('要求最多 500 字，请缩短后再添加。');return}
   P(value);E('')
 }
 const retry=preview&&(preview.direct||preview.kinds.some(k=>k!=='caption'&&k!=='readable'))
 const suggestions=[
   ...(shots?['节奏更紧凑','突出细节',...(adjacent?['调整切点']:[])]:[]),
   ...(hits.some(b=>musicLane(b.track,b.clip))?['压低配乐']:[]),
   ...(hits.some(b=>b.clip.adjustment&&!b.clip.bindings?.length&&!b.clip.rig)?['减少特效']:[]),
   ...(hits.some(b=>b.clip.type==='text'&&b.lo===b.clip.start&&b.hi===end(b.clip))?['字幕更清晰']:[])
 ]
 return <Modal title="AI 重剪" wide="rc-dialog" onCancel={cancel} heading={<>
   {preview?<div className="rc-toggle" aria-label="对比版本">
     <button title="按 A 看原版" aria-pressed={original} onClick={()=>A(true)}>A　原版</button>
     <button title="按 B 看重剪版" aria-pressed={!original} onClick={()=>A(false)}>B　重剪 {preview.variant+1}</button>
   </div>:initial.ids.length?<Select label="重剪对象" disabled={busy} items={[[ 'selected','仅选中片段 · '+initial.ids.length],['all','这段时间的所有轨道']]} value={all?'all':'selected'} onChange={v=>{All(v==='all');E('')}}/>:<span className="rc-hint">{range===initial.range?initial.reason:'自定范围'}</span>}
 </>} footer={<>
   <span className="rc-hint grow">{comments&&!preview&&!waiting?'只改标记处 · ':''}{waiting?'等待外部 Agent':preview?'采用后保留原时间线':'保留原声和时长'}</span>
   {busy?<Button onClick={stop}>{waiting?'取消邀请':'停止'}</Button>:stale?<Button onClick={cancel}>关闭</Button>:<>
     <Button className="sub" disabled={saving} onClick={cancel}>{preview?'放弃':'取消'}</Button>
     {preview?<>{retry&&<Button disabled={saving||picking} icon={preview.direct?Copy:RefreshCw} onClick={()=>start(preview.direct)}>{preview.direct?'再复制给 '+name:'再剪一版'}</Button>}
       <Button className="primary" icon={Check} disabled={saving||busy||picking} onClick={save}>{saving?'正在保存':'采用重剪版'}</Button></>:
       <Button className="primary" disabled={restricted||!hits.length||choose&&!options.some(a=>a.id===source)} icon={direct?Copy:WandSparkles} onClick={()=>start()}>{direct?'复制给 '+name:'重剪这段'}</Button>}
   </>}
 </>}>
  <button className="rc-screen" onClick={()=>{unlockAudio();clock.toggle()}} title="播放或暂停选区" disabled={stale}>
   <Screen s={s}/>
  </button>
  <BandEditor p={p} range={range} setRange={resize} preview={preview} disabled={busy||stale||!!comments}/>
  {comments&&<div className="rc-feedback" aria-label="本轮修改意见">{comments.map((n,i)=>{
    const spot=preview?.slots?.find(v=>v.index===i)
    return <div className="rc-item" key={i}>
     {spot&&comments.length>1&&<input type="checkbox" aria-label={'采用第 '+(i+1)+' 处'} checked={spot.on} disabled={busy||stale||saving||picking} onChange={()=>void chooseNote(i)}/>}
     <button disabled={stale} title={n.text} onClick={()=>clock.seek(spot?.frame??n.frame)}>
      <time>{tc(n.frame,s.fps)}</time><span className="ellipsis">{n.text}</span>{preview&&<small>{!spot?'未改动':spot.on?'查看改动':'保留原版'}</small>}
     </button>
    </div>
  })}</div>}
  {stale&&!saving?<div role="alert" className="rc-error">工程已更新。请关闭窗口，重新选择要剪的范围。</div>:waiting?<div className="rc-working" role="status"><Copy size={16}/><span>邀请已复制。请到 {name} 聊天框粘贴并发送，保留此窗口等待预览。采用前不会改动原片。</span></div>:busy?<div className="rc-working" role="status"><LoaderCircle size={16}/><span className="ellipsis grow">{task?.detail||'正在检查选区'}</span><progress value={task?.progress||0}/></div>:preview?<div className="rc-result">
    <div className="between"><strong>{preview.summary}</strong><button disabled={saving} onClick={comments?cancel:back}>修改要求</button></div>
    <ChangeMap draft={preview} range={range} fps={s.fps}/>
    <details><summary>{preview.direct?'外部 Agent 方案':preview.vision?'本机视觉已复看':'本机分析'} · 查看改动</summary>{preview.notes.map((n,i)=><p key={i}>{n}</p>)}
     <div className="rc-pills">{preview.spots.slice(0,32).map(([a,b],i)=><button key={i} onClick={()=>clock.seek(Math.floor((a+b-1)/2))}>{tc(a,s.fps)}</button>)}</div>
    </details>
  </div>:<>
   {comments?<span className="rc-hint">关闭此窗口可继续编辑修改意见。</span>:<><div className="rc-client"><AgentPicker/>{direct&&<span className="rc-hint">{restricted?'当前授权缺少文字或编辑权限，请在连接设置里确认。':access.on?'暂停整片编辑与导出，先对比重剪结果。':'限本次选区的片段信息和文字，仅提交预览。客户端可能发往云端。'}</span>}</div>
   <input className="rc-prompt" maxLength={500} placeholder={shots?'想怎么改？留空让 AI 选剪点，也可以说“节奏更紧凑”':'例如，压低配乐，或把「下过」改成「夏国」'} aria-label="重剪要求" value={prompt}
     onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.repeat)void start()}} onChange={e=>{P(e.target.value);E('')}}/>
   <div className="rc-pills">
     {(choose||shots&&options.length>0)&&<button aria-pressed={choose} onClick={()=>{if(!choose&&parts.length!==nonCamera.length)P(nonCamera.join('，'));C(!choose);S('');E('')}}><Film size={13}/>换镜头<ChevronDown size={12}/></button>}
     {suggestions.filter(x=>!choose||!cameraChoices.includes(x)).map(x=><button key={x} aria-pressed={parts.includes(x)} onClick={()=>suggest(x)}>{x}</button>)}
   </div>
   {choose&&<div className="rc-source"> <Select label="替换素材" items={[[ '', '从工程里选一份替换画面' ],...options.map(a=>[a.id,a.name] as [string,string])]} value={options.some(a=>a.id===source)?source:''} onChange={v=>{S(v);E('')}}/><Icon title="取消换镜头" icon={X} onClick={()=>{C(false);S('');E('')}}/></div>}
   {!hits.length&&<div role="alert" className="rc-error">范围内没有可修改的片段。请调整边界或检查轨道锁定。</div>}
  </>}
  </>}
  {!!error&&!stale&&<div role="alert" className="rc-error">{error}</div>}
 </Modal>
}
