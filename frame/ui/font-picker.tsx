import React,{useEffect,useRef,useState,useMemo,useLayoutEffect} from 'react'
import {Star,ChevronDown,Check,Search,X} from 'lucide-react'
import {type Clip} from '../core/model'
import {fontLabel,openFamily,openFonts,searchFont,systemLabels} from '../core/fonts'
import {state,setDraft,call,toast} from './store'
import {clock} from './clock'
import {loadFace} from './font-files'
import './font-picker.css'

const starKey='zx-font-favorites-1'
const valid=(x:unknown):x is string=>typeof x==='string'&&/^[\w\u3400-\u9fff .()-]{1,90}$/.test(x)
function favorites():string[]{
 try{
  const list=JSON.parse(localStorage.getItem(starKey)||'[]')
  if(Array.isArray(list))return Array.from(new Set(list.filter(valid))).slice(0,160)
 }catch{}
 return []
}
const categories=['开源','字幕','标题','书法','西文','本机','收藏'] as const
type Category=typeof categories[number]
function Sample({name,phrase}:{name:string;phrase:string}){
 const ref=useRef<HTMLSpanElement>(null)
 const face=openFamily(name)
 const [status,S]=useState(face?'waiting':'ready')
 useEffect(()=>{
   if(!face)return
   let alive=true
   const watch=new IntersectionObserver(([row])=>{
      if(!row.isIntersecting)return
      watch.disconnect()
      void loadFace(name)?.then(()=>{if(alive)S('ready')},()=>{if(alive)S('bad')})
   })
   watch.observe(ref.current!)
   return ()=>{alive=false;watch.disconnect()}
 },[face,name])
 const sample=face?.kind==='西文'?(/[a-z]{2,}/i.test(phrase)?phrase.replace(/[^ -~]/g,''):'FRAME 35 · Aa'):phrase
 return <span ref={ref} data-face={status} className="type-sample ellipsis" style={status==='ready'?{fontFamily:'"'+name+'","Microsoft YaHei",sans-serif'}:{}}>{status==='ready'?sample:status==='bad'?'字库异常':'载入中…'}</span>
}
export function FontPicker({c,apply}:{c:Clip;apply:(font:string)=>void}){
 const button=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),search=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null)
 const [open,O]=useState(false),[category,C]=useState<Category>('开源'),[query,Q]=useState(''),[star,F]=useState(favorites),[system,L]=useState<string[]>([])
 const [pos,P]=useState(-1),[first,from]=useState(0),[height,H]=useState(57)
 const draft=useRef<Clip|undefined>(undefined),timer=useRef(0)
 const font=c.style!.font
 const sample=Array.from((c.text||'').split('\n')[0].trim()).slice(0,18).join('')||'拾光 · 正片 01'
 const all=useMemo(()=>[...new Set([...openFonts.map(x=>x.family),...systemLabels.keys(),font,...system])],[font,system])
 const names=useMemo(()=>!open?[]:all.filter(name=>{
   const face=openFamily(name)
   if(query.trim())return searchFont(name,query)
   return category==='收藏'?star.includes(name):category==='本机'?!face:category==='开源'?!!face:face?.kind===category
 }),[open,all,category,query,star])
 // Only construct native font previews close to the viewport. Many editing
 // workstations have thousands of font faces with expensive fallback lookup.
 const virtual=names.length>48,skip=virtual?Math.min(Math.max(first-6,0),names.length-16):0
 const visible=virtual?names.slice(skip,skip+22):names
 const leave=()=>{
   clearTimeout(timer.current)
   if(draft.current&&state.draft===draft.current)setDraft()
   draft.current=undefined
 }
 function preview(name:string){
   clearTimeout(timer.current)
   if(font===name||clock.playing){leave();return}
   timer.current=window.setTimeout(()=>{
     if(!panel.current?.matches(':popover-open')||state.focus[0]!==c.id||clock.playing)return
     draft.current={...c,style:{...c.style!,font:name}}
     setDraft(draft.current)
   },90)
 }
 const hide=()=>{
   leave()
   if(panel.current?.matches(':popover-open'))panel.current.hidePopover()
   O(false)
 }
 function select(name:string){
   hide();button.current?.focus({preventScroll:true})
   if(name!==font)apply(name)
 }
 function toggle(name:string){
   const next=star.includes(name)?star.filter(x=>x!==name):[name,...star].slice(0,160)
   F(next)
   try{localStorage.setItem(starKey,JSON.stringify(next))}catch{toast('本次收藏将在退出后清除',true)}
 }
 function show(){
   if(open)return hide()
   Q('');P(-1);from(0);O(true)
 }
 useLayoutEffect(()=>{
   if(!open)return
   const root=panel.current!,anchor=button.current!
   const place=()=>{
     const r=anchor.getBoundingClientRect(),margin=10
     const parent=anchor.closest('.right-panel')!.getBoundingClientRect()
     const width=Math.min(398,Math.max(278,parent.width-12))
     const x=Math.max(margin,Math.min(parent.x+6,innerWidth-width-margin))
     const above=r.top-6-margin,below=innerHeight-r.bottom-6-margin
     const up=below<335&&above>below
     const height=Math.min(445,Math.max(240,up?above:below))
     root.style.width=width+'px'
     root.style.height=height+'px'
     H(root.clientWidth<=350?50:57)
     root.style.left=x+'px'
     root.style.top=Math.max(margin,Math.min(innerHeight-height-margin,up?r.top-6-height:r.bottom+6))+'px'
   }
   root.showPopover();place();search.current?.focus({preventScroll:true})
   const closed=()=>{if(!root.matches(':popover-open')){leave();O(false)}}
   const away=(e:Event)=>{if(!root.contains(e.target as Node))hide()}
   root.addEventListener('toggle',closed)
   window.addEventListener('resize',place)
   window.addEventListener('scroll',away,true)
   window.addEventListener('blur',hide)
   return ()=>{
     root.removeEventListener('toggle',closed);window.removeEventListener('resize',place)
     window.removeEventListener('scroll',away,true);window.removeEventListener('blur',hide)
     leave();if(root.matches(':popover-open'))root.hidePopover()
   }
 },[open])
 useEffect(()=>{
   if(!open||system.length)return
   let live=true
   void call<string[]>('world-fonts').then(items=>{if(live)L(items.filter(valid))},()=>{})
   return ()=>{live=false}
 },[open,system.length])
 useLayoutEffect(()=>{leave();P(-1);from(0);list.current?.scrollTo(0,0)},[category,query,height])
 useEffect(()=>()=>leave(),[c])
 function key(e:React.KeyboardEvent){
   e.stopPropagation()
   if(e.nativeEvent.isComposing)return
   if(e.key==='Escape'){e.preventDefault();hide();button.current?.focus({preventScroll:true});return}
   if(!names.length)return
   if(e.key==='Enter'&&e.target===search.current){e.preventDefault();select(names[pos]||names[0]);return}
   if(['ArrowUp','ArrowDown','PageUp','PageDown'].includes(e.key)){
     e.preventDefault()
     const el=list.current!,step=e.key.startsWith('Page')?Math.max(1,Math.floor(el.clientHeight/height)):1
     const k=Math.max(0,Math.min(names.length-1,pos+(e.key.endsWith('Up')?-step:step)))
     P(k);preview(names[k])
     const y=k*height
     if(y<el.scrollTop)el.scrollTop=y
     else if(y+height+8>el.scrollTop+el.clientHeight)el.scrollTop=y+height+8-el.clientHeight
     if(virtual)from(Math.floor(el.scrollTop/height))
   }
 }
 return <>
 <button className="font-open grow" aria-label="字体" aria-haspopup="dialog" aria-expanded={open} ref={button} title={'字体 · '+fontLabel(font)+' · 点击浏览字库'} onClick={show}>
   <span className="ellipsis grow">{fontLabel(font)}</span><small>{openFamily(font)?'开源':'字库'}</small><ChevronDown size={13}/>
 </button>
 {open&&<div className="font-browser" ref={panel} popover="auto" role="dialog" aria-label="字体库" onKeyDown={key}>
  <div className="type-find"><Search size={15}/><input ref={search} type="text" value={query} placeholder="搜索全部字体、风格或用途" maxLength={60} aria-label="搜索字体" onChange={e=>Q(e.target.value)}/>{query&&<button title="清空搜索" onClick={()=>{Q('');search.current?.focus()}}><X size={14}/></button>}<small>{names.length} 款</small></div>
  <div className="type-tabs">{categories.map(k=><button key={k} type="button" aria-pressed={!query.trim()&&category===k} onClick={()=>{Q('');C(k);search.current?.focus()}}>{k}</button>)}</div>
  <div ref={list} className="type-list scroll" onPointerLeave={leave} onScroll={e=>{if(virtual)from(Math.floor(e.currentTarget.scrollTop/height))}}>
   {skip>0&&<div aria-hidden="true" style={{height:skip*height}}/>}
   {visible.map((name,index)=>{
    const i=skip+index
    const active=star.includes(name),x=openFamily(name),label=fontLabel(name)
    return <div key={name} className={'face-row'+(font===name?' selected':'')+(pos===i?' over':'')} onPointerEnter={()=>{P(-1);preview(name)}}>
     <button aria-label={'使用'+label} title={x?x.label+' · '+x.family+' · SIL OFL 1.1':name} onClick={()=>select(name)} onFocus={()=>preview(name)}>
       <span><span className="ellipsis">{label}</span><small>{x?x.kind+(x.files.length===2?' · 常规 / 粗体':' · 常规'):'本机字体'}</small></span>
       <Sample name={name} phrase={sample}/>
       {font===name&&<Check className="mark-sel" size={14}/>}
     </button>
     <button aria-label={(active?'取消收藏':'收藏')+label} title={active?'取消收藏':'收藏字体'} aria-pressed={active} onClick={()=>toggle(name)}><Star size={14} fill={active?'currentColor':'none'}/></button>
    </div>
   })}
   {virtual&&<div aria-hidden="true" style={{height:(names.length-skip-visible.length)*height}}/>}
   {!names.length&&<div className="empty">{!query&&category==='收藏'?'点字体右侧的星标，收藏常用字体':'没有匹配的字体'}</div>}
  </div>
  <div className="type-status"><span>悬停试排，点击应用</span><span>{openFonts.length} 款内置开源字体</span></div>
 </div>}
 </>
}
