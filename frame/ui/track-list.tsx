import React,{useLayoutEffect,useMemo,useState} from 'react'
import {Film,AudioLines,Type,Lock,EyeOff,VolumeX,Search,ChevronRight,Headphones,RotateCcw} from 'lucide-react'
import {type Track,type Clip,type Sequence,active,clamp,end,tc} from '../core/model'
import {use,useProject,focus,close,gotoFrame,pointTo,toast} from './store'
import {clock} from './clock'
import {Button,Modal,drag,Select} from './common'
import './track-list.css'

const headKey='zx.timeline.nameWidth.1',rowKey='zx.timeline.heights.1'
const baseWidth=137
type Rows=Record<string,number>
function savedWidth(){
 try{return clamp(Math.round(Number(localStorage[headKey]))||baseWidth,baseWidth,390)}catch{return baseWidth}
}
function savedRows(s:Sequence){
 const map=new Map<string,number>()
 try{
   const values:Rows=JSON.parse(localStorage[rowKey]||'{}')
   for(const t of s.tracks){
     const n=values[t.id]
     if(Number.isSafeInteger(n)&&n>=28&&n<=215)map.set(t.id,n)
   }
 }catch{}
 return map
}
export function useTrackSizes(s:Sequence,compact:number,viewport:number){
 const [custom,Custom]=useState(()=>savedRows(s))
 const [width,Width]=useState(savedWidth)
 const maxWidth=clamp(Math.round(viewport*.31),210,390),head=Math.min(maxWidth,width)
 useLayoutEffect(()=>Custom(savedRows(s)),[s.id])
 function saveHead(w:number){
    Width(w)
    try{localStorage[headKey]=String(w)}catch{}
 }
 function save(next:Map<string,number>){
   Custom(next)
   try{
     let old:Rows={}
     try{old=JSON.parse(localStorage[rowKey]||'{}')}catch{}
     const current=new Set(s.tracks.map(t=>t.id))
     const rows=Object.entries(old).filter(([id])=>!current.has(id)).slice(-1800)
     localStorage[rowKey]=JSON.stringify(Object.fromEntries([...rows,...next.entries()]))
   }catch{}
 }
 const heightOf=(t:Track)=>custom.get(t.id)??(compact===1?30:Math.round((t.type==='video'?60:t.type==='audio'?46:36)*(compact===2?1.32:1)))
 function autoWidth(){
   const ctx=document.createElement('canvas').getContext('2d')!
   ctx.font='12px "Microsoft YaHei",sans-serif'
   const w=Math.max(baseWidth,...s.tracks.map(t=>ctx.measureText(t.name).width+124))
   saveHead(Math.min(maxWidth,Math.ceil(w)))
 }
 const edge=<button type="button" className="track-edge" title="拖动调整名称栏宽度，双击适应名称" aria-label="调整轨道名称栏宽度"
  onDoubleClick={autoWidth} onPointerDown={e=>{
    if(e.button)return
    const at=(x:number)=>clamp(Math.round(head+x-e.clientX),baseWidth,maxWidth)
    drag(e,m=>Width(at(m.clientX)),(m,stop)=>saveHead(stop?width:at(m.clientX)))
  }} onKeyDown={e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();saveHead(clamp(head+(e.key==='ArrowRight'?12:-12),baseWidth,maxWidth))}
    if(e.key==='Enter')autoWidth()
    if(e.key==='Home')saveHead(baseWidth)
  }}/>
 function grip(t:Track){
    const val=heightOf(t)
    const next=(n?:number)=>{const m=new Map(custom);if(n==null)m.delete(t.id);else m.set(t.id,clamp(Math.round(n),28,215));return m}
    return <button type="button" className="lane-grip" aria-label={'调整轨道高度 · '+t.name} title="拖动调整这一轨的高度，双击还原"
      onDoubleClick={()=>save(next())} onPointerDown={e=>{
        if(e.button)return
        const get=(y:number)=>next(val+y-e.clientY)
        drag(e,m=>Custom(get(m.clientY)),(m,stop)=>save(stop?custom:get(m.clientY)),'row-resize')
      }} onKeyDown={e=>{
        if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();e.stopPropagation();save(next(val+(e.key==='ArrowDown'?12:-12)))}
        if(e.key==='Home'||e.key==='Enter')save(next())
      }}/>
 }
 useLayoutEffect(()=>{
   const reset=()=>{saveHead(baseWidth);save(new Map())}
   document.addEventListener('track-size-reset',reset)
   return ()=>document.removeEventListener('track-size-reset',reset)
 },[s])
 return {head,edge,grip,heightOf,clear:()=>save(new Map())}
}
export function locateTrack(id:string){
 const row=[...document.querySelectorAll<HTMLElement>('.timeline [data-row]')].find(el=>el.dataset.row===id)
 if(!row)return
 const v=row.closest<HTMLElement>('.timeline-scroll')
 if(!v)return
 const top=row.getBoundingClientRect().top-v.getBoundingClientRect().top
 v.scrollTop+=top-30-Math.max(0,(v.clientHeight-30-row.offsetHeight)/2)
 row.querySelector<HTMLElement>('.lane-title')?.focus({preventScroll:true})
 row.querySelector<HTMLElement>('.lane-head')?.animate([{boxShadow:'inset 4px 0 #63e0be',background:'#24564c'},{boxShadow:'none',background:'#1b1f23'}],{duration:1300})
}
const kinds={video:'视频',text:'文字',audio:'音频'}
const glyphs={video:Film,text:Type,audio:AudioLines}
const safe=(value:string|undefined)=>value?.normalize('NFKC').toLowerCase()||''
export function TrackList(){
 const p=useProject(),s=active(p),selected=use('focus'),solo=use('solo')
 const [q,Q]=useState(''),[type,T]=useState('all'),[locked,L]=useState(false)
 const ids=new Set(selected),token=safe(q.trim()),frame=clock.frame
 const data=useMemo(()=>{
  const files=new Map(p.media.map(a=>[a.id,a.name]))
  return s.tracks.flatMap((t,i)=>{
    if(locked&&!t.locked||type!=='all'&&t.type!==type)return []
    const byName=!token||safe(t.name).includes(token)
    const clips=byName?t.clips:t.clips.filter(c=>[c.name,c.note,c.text,c.asset&&files.get(c.asset)].some(v=>safe(v).includes(token)))
    if(!byName&&!clips.length)return []
    const c=clips.find(x=>x.start<=frame&&end(x)>frame)||clips.find(x=>x.start>=frame)||clips[0]
    return [{t,i,clips,c}]
  })
 },[p,s,token,type,locked,frame])
 function go(t:Track,c?:Clip){
   close()
   if(c)pointTo(c)
   requestAnimationFrame(()=>locateTrack(t.id))
 }
 function all(t:Track,clips:Clip[]){
   close();focus(clips.map(c=>c.id))
   if(clips.length)gotoFrame(clips[0].start)
   requestAnimationFrame(()=>locateTrack(t.id))
 }
 return <Modal title="轨道导航" wide="track-list" footer={<><Button icon={RotateCcw} onClick={()=>{document.dispatchEvent(new Event('track-size-reset'));toast('已还原轨道尺寸')}}>还原轨道尺寸</Button>
   <span className="grow"/><small>显示 {data.length} / {s.tracks.length} 轨</small><Button onClick={close}>完成</Button></>}>
  <div className="find-track"><label><Search size={15}/><input data-autofocus aria-label="搜索轨道与片段" placeholder="搜索轨道、片名、笔记或台词" value={q} onChange={e=>Q(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&data[0]){e.preventDefault();e.stopPropagation();go(data[0].t,data[0].c)}}}/></label>
   <Select label="轨道类型" value={type} onChange={T} items={[[ 'all','全部类型'],['video','视频'],['audio','音频'],['text','文字']]}/>
   <button className={'btn'+(locked?' marked':'')} onClick={()=>L(!locked)} aria-pressed={locked}><Lock size={13}/>只看锁定</button>
  </div>
  <div className="tracks-scroll scroll">
    {!data.length&&<p className="subtle">未找到匹配的轨道或片段</p>}
    {data.map(({t,i,c,clips})=>{
     const Glyph=glyphs[t.type],active=clips.some(x=>ids.has(x.id))
     return <div className={'find-row'+(active?' chosen':'')} key={t.id}>
      <button title={'定位轨道 · '+t.name} onClick={()=>go(t)}>
       <span>{String(i+1).padStart(2,'0')}</span><Glyph size={15}/><div><strong className="ellipsis">{t.name}</strong>
       <small>{kinds[t.type]}　{clips.length===t.clips.length?clips.length+' 个片段':'命中 '+clips.length+' / '+t.clips.length}</small></div>
       {t.hidden&&<EyeOff size={13}/>}{t.muted&&<VolumeX size={13}/>}{t.locked&&<Lock size={13}/>}{solo.includes(t.id)&&<Headphones size={13}/>}
      </button>
      <button disabled={!c} title={c?'定位片段 · '+(c.text||c.name):'空轨道'} onClick={()=>go(t,c)}>{c?<><div><strong className="ellipsis">{c.text||c.name}</strong><small>{tc(c.start,s.fps)}　—　{tc(end(c),s.fps)}</small></div><ChevronRight size={15}/></>:<small>空轨道</small>}</button>
      <button className="link" disabled={!clips.length} onClick={()=>all(t,clips)}>选中{token?'匹配项':'整轨'}</button>
     </div>
    })}
  </div>
 </Modal>
}
