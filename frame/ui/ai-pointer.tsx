import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {MousePointer2,MousePointer2Off,Layers} from 'lucide-react'
import {lengthOf,active} from '../core/model'
import type {EditFrame,ReviewStep} from '../core/journal'
import {type StyleMode,type SceneCue,committedGestures,recordedGestures,reading,taskStep,editorAgent} from '../core/gestures'
import {state,use,useProject,set,popup,toast} from './store'
import {Icon,actions} from './common'
import {clock} from './clock'
import {unlockAudio} from './audio'
import {PointerEngine} from './pointer-engine'
import {ActionStrip} from './action-strip'
import type {Gesture} from '../core/gestures'
import './pointers.css'

function change(mode:StyleMode){
 set({pointer:mode})
 try{localStorage.setItem('zx:pointer',mode)}catch{}
}
export function showLayers(){
 const p=state.snap?.project
 if(!p||state.modal)return
 const seq=active(p)
 if(!lengthOf(seq)){toast('先选一条有内容的时间线');return}
 if(state.unfold){set({unfold:undefined});return}
 unlockAudio()
 set({unfold:{sequence:p.active,revision:p.revision},source:undefined,toast:state.toast?.error?state.toast:undefined})
}
export function LayersLink(){
 const p=useProject(),show=use('unfold')
 if(!lengthOf(active(p))||show)return null
 return <button className="link" title="按当前成片时间看各轨怎样叠加" onClick={showLayers}><Layers size={13}/>看分层</button>
}
export function PointerButton({compact=false}:{compact?:boolean}){
 const mode=use('pointer'),p=useProject(),show=use('unfold')
 const item=(key:StyleMode,label:string)=>({label,keys:mode===key?'✓':'',run:()=>change(key)})
 return <Icon className={'pointers-toggle'+(mode==='off'?' quiet':'')} icon={mode==='off'?MousePointer2Off:MousePointer2} active={!!show}
   aria-label="AI 指针" title="AI 指针 · 实时操作与分层回看" onClick={e=>actions(e,[
    ...compact?[]:[{label:show?'退出分层回看':'沿片看分层',keys:show?'Esc':'',disabled:!lengthOf(active(p)),run:showLayers}],
    {label:'按步骤回看',keys:'Ctrl J',run:()=>{set({unfold:undefined});popup('journal')}},
    {...item('multi','多色指针 · 按轨道类型'),sep:true},item('one','单指针'),item('off','关闭指针')
   ])}/>
}
export function LivePointers({compact=false}:{compact?:boolean}){
 const [strip,S]=useState<Gesture[]>(),[cue,C]=useState<Gesture>()
 const freshCut=useRef(false)
 const clearStrip=useRef(0),clearCue=useRef(0)
 function hint(g:Gesture){
   if(!compact){engine.current?.push([g]);return}
   C(g)
   clearTimeout(clearCue.current)
   clearCue.current=window.setTimeout(()=>C(undefined),1050)
 }
 useLayoutEffect(()=>{
   if(compact&&cue&&engine.current)engine.current.push([cue])
 },[cue,compact])
 const host=useRef<HTMLDivElement>(null),engine=useRef<PointerEngine|undefined>(undefined)
 const p=useProject(),tasks=use('tasks'),modal=use('modal'),mode=use('pointer'),view=use('unfold')
 const muted=!!modal||!!view||mode==='off'
 const before=useRef(p),last=useRef(tasks.find(t=>t.kind==='agent'))
 useLayoutEffect(()=>{
   if(muted||!host.current)return
   const layer=engine.current=new PointerEngine(host.current,'desk',mode)
   const read=(e:Event)=>{
     const info=(e as CustomEvent<SceneCue>).detail
     if(state.snap?.project.id!==info.project||state.modal||state.unfold)return
     const g=reading(info.action,info.asset);if(g)hint(g)
   }
   const reset=()=>{layer.clear();if(compact){S(undefined);C(undefined)}}
   if(compact){
     document.addEventListener('pointerdown',reset,true)
     document.addEventListener('keydown',reset,true)
   }
   document.addEventListener('agent-read',read)
   document.addEventListener('visibilitychange',reset)
   window.addEventListener('resize',reset)
   const scrolled=(e:Event)=>{if((e.target as HTMLElement)?.matches?.('.timeline-scroll,.left-panel .scroll'))reset()}
   document.addEventListener('scroll',scrolled,true)
   return ()=>{document.removeEventListener('agent-read',read);document.removeEventListener('visibilitychange',reset)
     window.removeEventListener('resize',reset);document.removeEventListener('scroll',scrolled,true)
     if(compact){
       document.removeEventListener('pointerdown',reset,true);document.removeEventListener('keydown',reset,true)
       clearTimeout(clearStrip.current);clearTimeout(clearCue.current);S(undefined);C(undefined)
     }
     layer.destroy();engine.current=undefined}
 },[mode,muted,compact])
 useLayoutEffect(()=>{
    // A recut is committed just before its comparison dialog closes. Keep
    // the prior sequence until the real editable lanes have been mounted.
    if(muted&&modal?.name==='recut'&&p.label.startsWith('局部重剪')&&before.current.id===p.id&&p.revision===before.current.revision+1)return
    const prev=before.current;before.current=p
    if(prev===p||muted)return
    const current=engine.current
    if(!editorAgent(p.by)||p.active!==prev.active)current?.clear()
    if(!editorAgent(p.by)||p.id!==prev.id){if(compact)S(undefined);return}
    if(compact){
      freshCut.current=p.active!==prev.active&&p.by==='剪辑助手'&&!prev.sequences.some(s=>s.id===p.active)
      const changes=committedGestures(prev,p)
      clearTimeout(clearStrip.current)
      current?.clear()
      S(changes.length?changes:undefined)
      if(!changes.length)return
      // Keep the last layout only while its real gestures are in flight.
      clearStrip.current=window.setTimeout(()=>S(undefined),6500)
      return
    }
    // Bind to the post-layout clip elements. Nothing here writes to the project
    // or holds up a successful editor transaction.
    const id=requestAnimationFrame(()=>{
       if(state.snap?.project===p&&current===engine.current)current?.push(committedGestures(prev,p))
    })
    return ()=>cancelAnimationFrame(id)
 },[p,muted,compact])
 useLayoutEffect(()=>{
    if(!compact||!strip||muted)return
    // A new sequence may start on a black fade. Show one actual addition.
    // Export progress and the user's own transport always take precedence.
    const shot=freshCut.current&&strip.find(g=>g.role==='insert'&&g.asset&&g.frame!=null&&g.span)
    const id=requestAnimationFrame(()=>{
      if(state.snap?.project!==p||state.modal||document.hidden)return
      if(shot&&!clock.playing&&clock.frame===0&&!state.source&&!state.audition&&!state.draft)clock.seek(shot.frame!+Math.floor(shot.span!*.5))
      engine.current?.push(strip)
    })
    return ()=>cancelAnimationFrame(id)
 },[strip,p,compact,muted])
 useEffect(()=>{
   const task=tasks.find(t=>t.kind==='agent'),prev=last.current;last.current=task
   if(!task||task===prev||muted)return
   if(task.state==='cancelled'||task.state==='error'||task.state==='paused'){engine.current?.clear();S(undefined);C(undefined);return}
   const g=taskStep(task)
   if(g&&(prev?.id!==task.id||taskStep(prev)?.title!==g.title))hint(g)
 },[tasks,muted])
 return <>
   {compact&&!muted&&strip&&<ActionStrip project={p} changes={strip}/>}
   {compact&&!muted&&cue&&<div className="action-cue" data-ai-place={cue.place} aria-hidden="true">{cue.title}</div>}
   <div ref={host} className="ai-pointers live-pointers" aria-hidden="true"/>
 </>
}
export function JournalPointers({step,data}:{step:ReviewStep;data:EditFrame}){
 const host=useRef<HTMLDivElement>(null),mode=use('pointer')
 useLayoutEffect(()=>{
   if(!host.current||mode==='off')return
   const layer=new PointerEngine(host.current,'journal',mode)
   const id=window.setTimeout(()=>layer.push(recordedGestures(step,data)),94)
   return ()=>{clearTimeout(id);layer.destroy()}
 },[data,step,mode])
 return <div className="ai-pointers journal-pointers" ref={host} aria-hidden="true"/>
}
