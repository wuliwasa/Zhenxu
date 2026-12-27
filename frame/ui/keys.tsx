
import {lengthOf} from '../core/model'
import {byId,fromEvent} from '../core/shortcuts'
import {lookup} from './short-map'
import {tools} from './commands'
import {cachePictures} from './play-cache'
import {openSource} from './source-desk'
import {openGraph} from './grapheditor'
import {openTrim} from './precision'
import {take} from './cameras'
import {clock} from './clock'
import {addAdjustment,toggleScrub,state,set,run,home,focus,toast,restore,fit,getS,popup,addText,addAssets,setPoint,gotoFrame,del,split,selectWorkspace} from './store'
import {copyClips,pasteClips,pasteProperties,duplicateClips,groupClips,jumpCut} from './timeline'
export {KeyboardDialog} from './key-editor'

const src=(key:string|number)=>document.dispatchEvent(new CustomEvent('source-control',{detail:key}))
const stepZoom=(value:number)=>document.dispatchEvent(new CustomEvent('timeline-zoom',{detail:value}))
const jumps:Record<string,number>={prev:-1,next:1,back10:-10,plus10:10}
const repeatable=new Set(['prev','next','back10','plus10','prevCut','nextCut','zoomIn','zoomOut'])
export function shortcut(e:KeyboardEvent){
 if(!state.ready||state.modal||state.menu||e.isComposing||e.defaultPrevented||e.metaKey)return
 const target=e.target instanceof HTMLElement?e.target:null
 const editing=target?.closest('input,textarea,select,[contenteditable=true]')
 const key=fromEvent(e),act=lookup(key)
 if(state.unfold&&!editing){
   if(e.key==='Escape'){e.preventDefault();clock.stop();set({unfold:undefined});return}
   if(!['play','prev','next','back10','next10','prevCut','nextCut','stop','rewind','forward','home','end','journal','keyboard','handbook'].includes(act||'')&&key!=='Ctrl W'){
     if(act||/^(Digit|Numpad)[1-9]$/.test(e.code)){e.preventDefault();if(!e.repeat)toast('分层回看中，按 Esc 返回剪辑')}
     return
   }
 }
 if(key==='Ctrl W'){
   e.preventDefault()
   if(!e.repeat&&state.snap)return home()
   return
 }
 if(act==='save'&&state.snap&&(key==='Ctrl S'||!editing)){
  e.preventDefault()
  if(!e.repeat){if(editing)target?.blur();toast('工程已启用自动保存')}
  return
 }
 if(editing&&!((act==='undo'||act==='redo')&&target?.matches('select,input[type=range],input[type=checkbox],input[type=radio]'))){
  if(e.key==='Escape')target?.blur()
  return
 }
 if(e.key==='Escape'&&state.snap){
  e.preventDefault()
  return state.source?set({source:undefined}):focus([])
 }
 if(!act){
  if(state.snap&&!state.source&&!e.ctrlKey&&!e.altKey&&/^(Digit|Numpad)[1-9]$/.test(e.code)&&getS().tracks.some(t=>t.cam===0)){
    e.preventDefault()
    if(!e.repeat)take(Number(e.code.slice(-1)),e.shiftKey)
  }
  return
 }
 if(e.repeat&&!repeatable.has(act)){e.preventDefault();return}
 if(act==='keyboard'||act==='handbook'){e.preventDefault();return popup(act)}
 if(!state.snap){
  if(act==='new'){e.preventDefault();return popup('create')}
  if(act==='open'){e.preventDefault();return run('open')}
  return
 }
 e.preventDefault()
 if(state.source){
  if(act==='play')return src('play')
  if(act==='in'||act==='out')return src(act)
  if(act in jumps)return src(jumps[act])
  if(act==='append'||act==='insert')return addAssets([state.source],act)
  if(act==='clear')return src('reset')
  if(!['source','match','editView','fxView','colorView','mixView','desk','display'].includes(act)&&!byId.get(act)?.initial.some(k=>k.startsWith('Ctrl '))&&!act.startsWith('tool.'))return
 }
 const s=getS()
 if(act in jumps)return gotoFrame(Math.max(0,clock.frame+jumps[act]),undefined,false,true)
 switch(act){
  case 'source':case 'match':return openSource(undefined,act==='match')
  case 'record':return popup('voice')
  case 'graph':return openGraph()
  case 'find':return popup('commands')
  case 'undo':case 'redo':return restore(act)
  case 'import':return run('import')
  case 'cache':return cachePictures()
  case 'proof':case 'duplicate':case 'history':case 'journal':case 'compare':case 'go':case 'export':case 'art':case 'figure':case 'desk':case 'display':return popup(act)
  case 'snapshot':return popup('export',{format:'png'})
  case 'adjustment':return addAdjustment()
  case 'all':return focus(s.tracks.filter(t=>!t.locked).flatMap(t=>t.clips.filter(c=>!c.locked).map(c=>c.id)))
  case 'group':case 'ungroup':return groupClips(act==='ungroup')
  case 'split':return split()
  case 'compound':return popup('compound',{ids:state.focus})
  case 'copy':case 'cut':return copyClips(act==='cut')
  case 'paste':return pasteClips()
  case 'properties':return pasteProperties()
  case 'clone':return duplicateClips()
  case 'play':return clock.toggle()
  case 'stop':return clock.stop()
  case 'listening':return toggleScrub()
  case 'repeat':clock.repeat=!state.loop;return set({loop:clock.repeat})
  case 'mute':set({mute:!state.mute});return clock.paint()
  case 'reverse':return clock.play(clock.rate<0?Math.max(-4,clock.rate*2):-1)
  case 'forward':return clock.play(clock.rate>0?Math.min(4,clock.rate*2):1)
  case 'prevCut':case 'nextCut':return jumpCut(act==='prevCut'?-1:1)
  case 'start':return gotoFrame(s.in||0)
  case 'end':return gotoFrame(Math.max(0,(s.out??lengthOf(s))-1))
  case 'bigger':return document.dispatchEvent(new Event('screen-toggle'))
  case 'title':case 'subtitle':return addText(act==='subtitle')
  case 'trim':return openTrim()
  case 'mark':return popup('marker')
  case 'magnet':return set({magnet:!state.magnet})
  case 'in':case 'out':return setPoint(act)
  case 'clear':return setPoint('reset')
  case 'append':case 'insert':return addAssets(state.assets,act)
  case 'delete':case 'ripple':return del(act==='ripple')
  case 'zoomOut':case 'zoomIn':return stepZoom(act==='zoomOut'?1/1.5:1.5)
  case 'fit':return fit()
  case 'editView':return selectWorkspace('edit')
  case 'colorView':return selectWorkspace('color')
  case 'fxView':return selectWorkspace('fx')
  case 'mixView':return selectWorkspace('mix')
 }
 const command=byId.get(act)?.command
 if(command){
  const choice=tools().find(x=>x.label===command)
  if(!choice||choice.why)return toast(choice?.why||'当前无法使用该操作',true)
  return choice.action()
 }
}
