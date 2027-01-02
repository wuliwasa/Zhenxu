
import React,{useState,useEffect,useLayoutEffect,useRef,type ReactNode,type ButtonHTMLAttributes,type RefObject} from 'react'
import {X,ChevronDown,Check,LoaderCircle,TriangleAlert,ArrowRight,ChevronRight,FolderOpen,MoreHorizontal,Clapperboard,Info,type LucideIcon} from 'lucide-react'
import {clamp} from '../core/model'
import {close,state,set,use,fail,menu,call,run,toast,type Action} from './store'
export function Logo({size=25}:{size?:number}){
 return <svg className="logo" width={size} height={size} viewBox="0 0 44 38" aria-hidden="true"><path fill="currentColor" d="M0 3Q0 0 3 0H27L21 9H0ZM0 15H17L11 24H0ZM0 30H7L1 38Q0 38 0 36ZM44 35Q44 38 41 38H16L22 29H44ZM44 23H26L32 14H44ZM44 8H36L42 0Q44 0 44 2Z"/></svg>
}
import {keyHint,useKeyTitle} from './short-map'
export function Icon({icon:Glyph,title,size=16,active=false,className='',...rest}:{icon:LucideIcon,title:string,size?:number,active?:boolean}&ButtonHTMLAttributes<HTMLButtonElement>){
 title=useKeyTitle(title)!
 return <button type="button" className={'icon '+(active?'active ':'')+className} title={title} aria-label={title} {...rest}><Glyph size={size}/></button>
}
export function Button({icon:Glyph,children,className='',size=16,...rest}:{icon?:LucideIcon;size?:number}&ButtonHTMLAttributes<HTMLButtonElement>){
 return <button type="button" className={'btn '+className} {...rest} title={useKeyTitle(rest.title)}>{Glyph&&<Glyph size={size}/>}{children}</button>
}
export function PanelTitle({children,action}:{children:ReactNode,action?:ReactNode}){return <div className="panel-title"><h3>{children}</h3>{action}</div>}
export function Tabs<K extends string>({items,value,onChange,small=false}:{items:[K,string,LucideIcon?][],value:K,onChange:(k:K)=>void,small?:boolean}){
 return <div className={small?'seg':'tabs'}>{items.map(([k,name,I])=><button type="button" key={k} data-tab={k} className={value===k?'selected':''} aria-pressed={value===k} onClick={()=>onChange(k)}>{I&&<I size={15}/>}{name}</button>)}</div>
}
export function Switch({checked,onChange,children,disabled,title}:{checked:boolean|undefined;onChange:(v:boolean)=>void;children?:ReactNode;disabled?:boolean;title?:string}){
 return <label className={'switch'+(disabled?' off':'')} title={title}><input type="checkbox" aria-label={children?undefined:title} checked={!!checked} disabled={disabled} onChange={e=>onChange(e.currentTarget.checked)} /><i aria-hidden="true"/>{children&&<span>{children}</span>}</label>
}
export function Field({label,children,tip}:{label:string,children:ReactNode,tip?:string}){
 return <label className="field"><span>{label}</span>{children}{tip&&<small className="subtle">{tip}</small>}</label>
}
export function Select({value,items,onChange,label='',className='',disabled}:{value:string|number,items:([string|number,string]|string)[],onChange:(value:string)=>void,label?:string,className?:string,disabled?:boolean}){
 return <span className={'select '+className}><select aria-label={label||undefined} title={label||undefined} disabled={disabled} value={value} onChange={e=>onChange(e.target.value)}>{items.map(it=>{const [k,t]=typeof it==='string'?[it,it]:it;return <option key={k} value={k}>{t}</option>})}</select><ChevronDown size={13}/></span>
}
export function Text({value,onCommit,multi=false,select=false,placeholder,label,limit=300,className='',rows=3}:{value:string;onCommit:(s:string)=>any;multi?:boolean;select?:boolean;placeholder?:string;label?:string;limit?:number;className?:string;rows?:number}){
 const [v,setV]=useState(value),saved=useRef(value),skip=useRef(false)
 useEffect(()=>{setV(value);saved.current=value},[value])
 const props={'aria-label':label||placeholder,placeholder,value:v,className,maxLength:limit,onChange:(e:any)=>setV(e.target.value),onBlur:()=>{if(skip.current){skip.current=false;return}if(v!==saved.current){onCommit(v);saved.current=v}},onFocus:(e:any)=>{if(select)e.target.select()},onKeyDown:(e:any)=>{
  if(e.nativeEvent.isComposing)return
  if(e.key==='Enter'&&(!multi||e.ctrlKey))e.currentTarget.blur()
  if(e.key==='Escape'){e.preventDefault();setV(value);skip.current=true;e.currentTarget.blur()}
 }}
 return multi?<textarea {...props} rows={rows}/>:<input {...props} type="text"/>
}
export function NumberBox({value,min=-1e6,max=1e6,step=1,onChange,label,unit='',digits=2,disabled=false}:{value:number;min?:number;max?:number;step?:number;onChange:(v:number)=>any;label?:string;unit?:string;digits?:number;disabled?:boolean}){
 const v=Number(value.toFixed(digits))
 const [draft,setDraft]=useState<{source:number;value:string}>(),skip=useRef(false)
 const raw=draft?.source===v?draft.value:String(v)
 const setRaw=(value:string)=>setDraft(value===String(v)?undefined:{source:v,value})
 if(draft&&draft.source!==v)setDraft(undefined)
 function finish(){
  if(skip.current){skip.current=false;return}
  const next=Number(raw)
  if(!raw.trim()||!Number.isFinite(next)){setRaw(v+'');return}
  const fixed=Number(clamp(next,min,max).toFixed(digits))
  if(fixed!==v)onChange(fixed)
  setRaw(fixed+'')
 }
 return <span className="num"><input aria-label={label} title={label} disabled={disabled} type="number" min={min} max={max} step={step} value={raw} onChange={e=>setRaw(e.target.value)} onFocus={e=>e.target.select()} onBlur={finish} onKeyDown={e=>{
  if(e.key==='Enter')e.currentTarget.blur()
  if(e.key==='Escape'){e.preventDefault();skip.current=true;setRaw(v+'');e.currentTarget.blur()}
 }}/>{unit&&<small>{unit}</small>}</span>
}
export function FolderPick({value,onChange,label='保存位置',placeholder}:{value:string;onChange:(path:string)=>void;label?:string;placeholder?:string}){
 return <div className="folderpick"><button title={value||placeholder||label} type="button" onClick={async()=>{const d=await run('choose',{path:value});if(d)onChange(d)}}><FolderOpen size={16}/><span dir="rtl">{value||placeholder}</span><MoreHorizontal size={16}/></button></div>
}
export function Empty({icon:Glyph=Clapperboard,title,children,action}:{icon?:LucideIcon;title?:string;children?:ReactNode;action?:ReactNode}){
 return <div className="empty"><Glyph size={29} strokeWidth={1.4}/>{title&&<strong>{title}</strong>}{children&&<div className="empty-note">{children}</div>}{action}</div>
}
export function Modal({title,children,wide='',footer,onCancel=close,heading}:{title:string;children:ReactNode;wide?:string;footer?:ReactNode;onCancel?:()=>void;heading?:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 const titleId=React.useId()
 const toast=use('toast')
 useLayoutEffect(()=>{
   const d=ref.current!
   const active=document.activeElement as HTMLElement
   d.showModal()
   const field=d.querySelector<HTMLInputElement>('[data-autofocus]')
   if(field){field.focus();try{field.select()}catch{}}
   else d.focus()
   return ()=>{d.close();if(active?.isConnected&&active.tagName!=='INPUT')active.focus({preventScroll:true})}
 },[])
 return <dialog ref={ref} aria-labelledby={titleId} className={'modal '+wide} onCancel={e=>{e.preventDefault();e.stopPropagation();onCancel()}} onMouseDown={e=>{
  if(e.target!==ref.current)return
  const r=ref.current!.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onCancel()
 }}>
 <div className="modal-inner"><div className="modal-head"><h2 id={titleId}>{title}</h2>{heading}<Icon icon={X} size={18} title="关闭" onClick={onCancel}/></div>
 <div className="modal-body">{children}</div>
 {toast?.error&&<div className="error-note"><TriangleAlert size={16}/><span>{toast.text}</span><Icon icon={X} size={14} title="隐藏提示" onClick={()=>set({toast:undefined})}/></div>}
 {footer&&<footer>{footer}</footer>}</div></dialog>
}
export function Footer({onOK,ok='确定',disabled=false,busy=false,danger=false,left,onCancel=close}:{onOK:()=>any,ok?:string,disabled?:boolean,busy?:boolean,danger?:boolean,left?:ReactNode,onCancel?:()=>void}){
 return <>{left}<span className="grow"/><Button onClick={onCancel}>取消</Button><Button disabled={disabled||busy} onClick={onOK} className={danger?'danger':'primary'}>{busy&&<LoaderCircle size={15} className="spin"/>}{ok}</Button></>
}
export function Toast(){
 const v=use('toast'),modal=use('modal')
 if(!v||modal)return null
 return <div className={'toast'+(v.error?' bad':'')} role="status">{v.error?<TriangleAlert size={17}/>:<Check size={17}/>}<span>{v.text}</span>{v.open&&<button className="link" onClick={()=>{set({toast:undefined});v.open?.()}}>{v.label||'详情'}</button>}<Icon icon={X} size={14} title="关闭提示" onClick={()=>set({toast:undefined})}/></div>
}
export function ContextMenu(){
 const v=use('menu')
 const ref=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  if(!v)return
  const el=ref.current!
  el.style.left=Math.min(v.x,innerWidth-el.offsetWidth-6)+'px';el.style.top=Math.min(v.y,innerHeight-el.offsetHeight-6)+'px'
  const outside=(e:Event)=>{if(!el.contains(e.target as Node))set({menu:undefined})}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape')set({menu:undefined})}
  const end=()=>set({menu:undefined})
  window.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',key);window.addEventListener('blur',end)
  return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',key);window.removeEventListener('blur',end)}
 },[v])
 if(!v)return null
 return <div className="menu" ref={ref}>{v.items.map(({label,run,disabled,danger,keys,sep},i)=><React.Fragment key={i}>{sep&&<hr/>}<button className={danger?'red':''} disabled={disabled} onClick={()=>{set({menu:undefined});run()}}>{label}{keys&&keyHint(keys)&&<kbd>{keyHint(keys)}</kbd>}</button></React.Fragment>)}</div>
}
export const actions=(e:React.MouseEvent|MouseEvent,items:Action[])=>{
 const r=(e.currentTarget as HTMLElement).getBoundingClientRect()
 menu({clientX:r.left,clientY:r.bottom+4,preventDefault:()=>e.preventDefault()},items)
}
export function useResize<T extends HTMLElement>(ref:RefObject<T|null>,observeWindow=false){
 const [size,setSize]=useState({w:0,h:0})
 useLayoutEffect(()=>{
  if(!ref.current)return
  const el=ref.current,read=()=>{const w=el.clientWidth,h=el.clientHeight;setSize(o=>o.w===w&&o.h===h?o:{w,h})}
  read()
  const observer=new ResizeObserver(read);observer.observe(el)
  if(observeWindow)window.addEventListener('resize',read)
  return ()=>{observer.disconnect();if(observeWindow)window.removeEventListener('resize',read)}
 },[ref,observeWindow])
 return size
}
/** Keep one sample per refresh. Pointer-up flushes the most recent position synchronously. */
export function dragFrames(e:React.PointerEvent,move:(evt:PointerEvent)=>void,end?:(evt:PointerEvent,cancel:boolean)=>void,cursor='ew-resize'){
 let id=0,last:PointerEvent|undefined,x=e.clientX,y=e.clientY
 const flush=()=>{
   id=0
   const event=last;last=undefined
   if(event)move(event)
 }
 drag(e,event=>{
   last=event;x=event.clientX;y=event.clientY
   if(!id)id=requestAnimationFrame(flush)
 },(event,cancel)=>{
   if(id)cancelAnimationFrame(id)
   if(!cancel){
     if(event.clientX!==x||event.clientY!==y)last=event
     flush()
   }
   last=undefined
   end?.(event,cancel)
 },cursor)
}
export function drag(e:React.PointerEvent,move:(evt:PointerEvent)=>void,end?:(evt:PointerEvent,cancel:boolean)=>void,cursor='ew-resize'){
 e.preventDefault()
 const restore=document.body.style.cursor
 document.body.style.cursor=cursor
 const pointer=e.pointerId
 let latest=e.nativeEvent
 function moving(evt:PointerEvent){
   if(evt.pointerId!==pointer)return
   latest=evt;move(evt)
 }
 function onBlur(){finish(latest,true)}
 function done(evt:PointerEvent){if(evt.pointerId===pointer)finish(evt,evt.type==='pointercancel')}
 function finish(evt:PointerEvent,cancel:boolean){
   window.removeEventListener('pointermove',moving);window.removeEventListener('pointerup',done);window.removeEventListener('pointercancel',done)
   window.removeEventListener('blur',onBlur)
   document.body.style.cursor=restore;end?.(evt,cancel)
 }
 window.addEventListener('pointermove',moving);window.addEventListener('pointerup',done);window.addEventListener('pointercancel',done)
 window.addEventListener('blur',onBlur)
}
