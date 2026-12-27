
import React,{useState,useRef,useEffect,useLayoutEffect} from 'react'
import {Search,ArrowRight,FolderOpen,Check,Undo2,Download,X,Plus,Keyboard,RotateCcw} from 'lucide-react'
import {Button,Icon,Modal} from './common'
import {close,popup,run,fail,toast} from './store'
import {shortcuts,bindKey,clashes,sameKeys,byId,defaultKeys,invalid,fromEvent,readProfile,type KeyMap} from '../core/shortcuts'
import {saveKeys,useKeys} from './short-map'
import './key-editor.css'
const categories=['全部命令','已更改',...new Set(shortcuts.map(x=>x.section)),'鼠标与保留键']
const gestures=[
 ['1 至 9','剪到对应机位'],['Shift + 1 至 9','替换当前节目段的机位'],['Esc','退出大屏、关闭选段或取消当前操作'],
 ['Ctrl / Shift + 单击','选择多个片段'],['Alt + 单击','单选组内片段'],['按住 Shift 拖动片段','暂时关闭磁吸'],['按住 Ctrl 拖动边缘','滚动修剪相邻片段'],
 ['Ctrl + 滚轮','缩放时间线'],['滚轮 / Alt + 拖动','缩放或平移监看画面'],['双击分隔线','恢复面板默认尺寸']
]
const clean=(t:string)=>t.replace(/[\s+]/g,'').toLowerCase()
type Target={id:string;i:number}
export function KeyboardDialog(){
 const live=useKeys(),[draft,D]=useState(live),[cat,C]=useState(categories[0]),[query,Q]=useState(''),[rec,R]=useState<Target>(),[conflict,F]=useState<{old:string;k:string}>(),[note,N]=useState(''),[reset,Z]=useState(false)
 const scroll=useRef<HTMLDivElement>(null),file=useRef<HTMLInputElement>(null)
 const changed=shortcuts.filter(x=>!sameKeys(x.initial,draft[x.id])).map(x=>x.id)
 const dirty=shortcuts.some(x=>!sameKeys(live[x.id],draft[x.id]))
 const chose=(x:typeof shortcuts[number])=>(cat===categories[0]||cat===categories[1]&&changed.includes(x.id)||x.section===cat)&&clean([x.label,x.section,...draft[x.id],...x.initial].join(' ')).includes(clean(query))
 const items=shortcuts.filter(chose),gesturesMode=cat===categories.at(-1)
 useLayoutEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[query,cat])
 function cancel(){R(undefined);F(undefined);N('');Z(false)}
 function record(id:string,i:number){cancel();R({id,i})}
 function assign(key:string){
   if(!rec)return
   D(bindKey(draft,rec.id,rec.i,key));cancel()
 }
 useEffect(()=>{
  if(!rec)return
  function press(e:KeyboardEvent){
    e.preventDefault();e.stopImmediatePropagation()
    if(e.repeat||e.isComposing)return
    if(e.key==='Escape'||e.key==='Tab'){cancel();return}
    if(e.metaKey){N('系统键不能用于编辑快捷键');return}
    const key=fromEvent(e)
    if(!key)return
    const err=invalid(key);N(err)
    F(undefined)
    if(err)return
    const old=clashes(draft,key)
    if(old&&old!==rec?.id){F({old,k:key});return}
    assign(key)
  }
  window.addEventListener('keydown',press,true)
  return ()=>window.removeEventListener('keydown',press,true)
 },[rec,draft])
 const exit=()=>{if(rec||reset)cancel();else close()}
 function finish(){try{saveKeys(draft);close();if(dirty)toast('快捷键已保存到本机')}catch(e){fail(e)}}
 async function load(f:File){
  cancel()
  try{
    if(f.size>65536)throw Error('快捷键文件过大')
    const keys=readProfile(await f.text())
    D(keys);C('已更改');Q('');N('已读入方案，点击「完成」后应用')
  }catch(e){N(e instanceof Error?e.message:'导入失败')}
 }
 function resetOne(id:string){
  let next:KeyMap={...draft,[id]:[]}
  const row=byId.get(id)!
  const occupied=row.initial.map(k=>clashes(next,k)).find(Boolean)
  if(occupied){cancel();N('默认键已分配给「'+byId.get(occupied)!.label+'」，请先移除或手动改派');return}
  next[id]=row.initial.slice();D(next);cancel()
 }
 return <Modal title="快捷键" wide="xl keys-modal" onCancel={exit} heading={<>
  <Button icon={FolderOpen} onClick={()=>file.current?.click()}>导入方案</Button>
  <input ref={file} type="file" hidden accept=".zxkeys,.json" onChange={e=>{const f=e.currentTarget.files?.[0];if(f)void load(f);e.currentTarget.value=''}}/>
  <Button icon={Download} onClick={async()=>{cancel();const f=await run('save-keys',draft);if(f)N('方案已导出 · '+f)}}>导出方案</Button>
 </>} footer={<>
  <Button icon={RotateCcw} onClick={()=>{cancel();Z(true)}}>恢复默认</Button>
  <span className="grow"/><small>{dirty?'更改尚未应用':'仅在本机生效'} · {changed.length} 项自定义</small>
  <Button onClick={()=>popup('handbook')} disabled={dirty||!!rec}>使用手册</Button>
  <Button onClick={exit}>取消</Button><Button className="primary" disabled={!!rec||reset} onClick={finish}>完成</Button>
 </>}>
 <div className="keys-main">
  <nav>{categories.map((s,i)=><button key={s} aria-pressed={s===cat} onClick={()=>{cancel();C(s);Q('')}}>{s}{i<2&&<small>{i===0?shortcuts.length:changed.length}</small>}</button>)}</nav>
  <div className="keys-right">
   {!gesturesMode&&<div className="key-search"><Search size={17}/><input type="text" aria-label="搜索命令或按键" placeholder="搜索命令或按键，例如 分割、Ctrl B" value={query} onFocus={cancel} onChange={e=>Q(e.target.value)}/>{query&&<Icon icon={X} title="清除搜索" onClick={()=>Q('')}/>}</div>}
   <div className="key-scroll" ref={scroll}>
    {gesturesMode?gestures.map(([k,l])=><div className="key-mouse" key={k}><span>{l}</span><kbd>{k}</kbd></div>):<>
    <div className="key-line key-header"><span>操作</span><span>主快捷键</span><span>备用快捷键</span></div>
    {items.map(({id,label,section})=><div className={'key-line'+(id===rec?.id?' current':'')} key={id}>
     <div className="key-desc"><span>{label}</span><small>{section}</small></div>
     {[0,1].map(i=>{
      const key=draft[id][i],active=id===rec?.id&&i===rec.i
      return <div className="key-entry" key={i}>
       <button className={active?'binding':key?'bound':'unbound'} aria-label={label+(i?' 备用快捷键':' 主快捷键')} onClick={()=>active?cancel():record(id,i)}>
        {active?<><Keyboard size={14}/>请按键</>:key?key.split(' ').map(k=><kbd key={k}>{k}</kbd>):<Plus size={14}/>}
       </button>
       {key&&<Icon className="tiny" size={13} icon={X} title={'移除 '+label+' '+key} onClick={()=>{cancel();D(bindKey(draft,id,i,''))}}/>}
      </div>
     })}
     {changed.includes(id)&&<Icon className="key-reset" size={14} icon={Undo2} title={'还原 '+label} onClick={()=>resetOne(id)}/>}
    </div>)}
    {!items.length&&<div className="key-nothing">{query?'没有匹配的命令':'尚未更改快捷键'}</div>}
    </>}
   </div>
   <div className={'key-notice'+(conflict||note||reset?' hint':'')} aria-live="polite">
    {reset?<><span>要移除所有自定义快捷键吗？</span><Button onClick={cancel}>保留</Button><Button onClick={()=>{D(defaultKeys());cancel()}}>确认恢复</Button></>:
     conflict?<><span><kbd>{conflict.k}</kbd> 由「{byId.get(conflict.old)!.label}」占用</span><Button onClick={cancel}>保留原键</Button><Button icon={ArrowRight} onClick={()=>assign(conflict.k)}>改派给当前操作</Button></>:
     note?<><span className="ellipsis" title={note}>{note}</span><Icon icon={X} title="关闭说明" onClick={cancel}/></>:
     rec?<><Keyboard size={15}/><span>为「{byId.get(rec.id)!.label}」按下组合键，按 Esc 放弃。</span><Button onClick={cancel}>停止录入</Button></>:
     <><Check size={15}/><span>点击键位后按下新组合。字幕和文字输入框保留常规输入行为。</span></>}
   </div>
  </div>
 </div>
 </Modal>
}
