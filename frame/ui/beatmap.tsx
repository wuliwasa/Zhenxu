
import React,{useEffect,useLayoutEffect,useRef,useState,useMemo} from 'react'
import {ArrowLeft,ArrowRight,ChevronLeft,ChevronRight,RotateCcw,Scissors} from 'lucide-react'
import {type Clip,active,clamp,end,frameAt,mediaBy,stepSec,tc} from '../core/model'
import {trimContext,preciseTrim} from '../core/precision'
import {useProject,state,edit,close,gotoFrame,toast} from './store'
import {Button,Icon,Modal,NumberBox,Select,drag} from './common'
import {SourceFrame} from './frame-view'
import {clock} from './clock'
import {openTrim} from './precision'
import './beatmap.css'
const colors=['#62c8ac','#5daccf','#9886db','#ef9c6f','#d0b16d']
function stageOf(c:Clip,names:string[]){
 const i=names.indexOf((c.note||'').split(' · ')[0])
 return i>=0?i:-1
}
function BeatPicture({c,frame,label}:{c?:Clip;frame:number;label:string}){
 const p=useProject(),rate=active(p).fps,a=c&&mediaBy(p,c.asset)
 const at=c&&a?.kind==='video'?frameAt(c,frame,rate):0
 return <section>
    <div><strong>{label}</strong><time>{c?tc(frame,rate):'—'}</time></div>
    <figure>{a?<SourceFrame a={a} time={at}/>:<small>没有紧邻的下一镜</small>}</figure>
    <div><span className="ellipsis" title={a?.name}>{a?.name||'—'}</span><time>{a?.kind==='video'?at.toFixed(3)+' s':''}</time></div>
 </section>
}
const directed=(v:string)=>/^段落 [1-5] · /.test(v)
export function BeatMap(){
 const p=useProject(),s=active(p),fps=s.fps
 const available=useMemo(()=>s.tracks.filter(t=>t.type==='video'&&t.clips.some(c=>!c.adjustment&&c.asset)),[s])
 const [requested,Z]=useState(()=>available.find(t=>t.clips.some(c=>state.focus.includes(c.id)))?.id||[...available].sort((a,b)=>b.clips.length-a.clips.length)[0]?.id||'')
 const track=available.find(t=>t.id===requested)||available[0]
 const list=useMemo(()=>track?.clips.filter(c=>!c.adjustment&&!!c.asset).sort((a,b)=>a.start-b.start)||[],[track])
 const [which,H]=useState(()=>{const pin=list.findIndex(c=>state.focus.includes(c.id));return pin>=0?pin:Math.max(0,list.findIndex(c=>c.start<=clock.frame&&end(c)>clock.frame))})
 const [mode,M]=useState<'rollRight'|'slip'>('rollRight')
 const [draft,D]=useState<{id:string;mode:string;n:number;revision:number}>()
 const [saving,S]=useState(false)
 const [scale,Y]=useState(1)
 const bar=useRef<HTMLDivElement>(null)
 const n=list.length,i=clamp(which,0,Math.max(0,n-1))
 const a=list[i],right=list[i+1],b=right&&right.start===end(a)?right:undefined
 const names=useMemo(()=>{
   const arr=Array(5).fill('')
   for(const m of s.marks)if(directed(m.text))arr[Number(m.text[3])-1]=m.text.split(' · ')[1]
   return arr
 },[s.marks])
 const stats=useMemo(()=>{
   const f=list.map(c=>c.len).sort((u,v)=>u-v)
   return {mean:n?f.reduce((x,y)=>x+y,0)/n:0,median:n?(f[Math.floor(n/2)]+f[Math.floor((n-1)/2)])*.5:0,
     brief:f.filter(c=>c<fps*.4).length,max:Math.max(1,f.at(-1)||1),room:list.reduce((sum,c,k)=>k&&end(list[k-1])<c.start?sum+1:sum,0)}
 },[list,fps])
 const view=Math.max(9,Math.floor(140/scale)),first=Math.max(0,Math.min(n-view,i-Math.floor(view/2)))
 const visible=list.slice(first,first+view)
 const span=Math.max(1,visible.length?end(visible.at(-1)!)-visible[0].start:1)
 const pos=(c:Clip)=>(c.start-visible[0].start)/span*100
 const choose=(k:number)=>{D(undefined);H(clamp(k,0,n-1))}
 const bounds=useMemo(()=>{
    if(!a)return {why:'所选视频轨为空。'}
    try{
       const ctx=trimContext(p,a.id)
       if(a.group||mode==='rollRight'&&b?.group)return {why:'片段已组合，请用「精剪」同时修改关联轨道。'}
       if(mode==='rollRight'&&(!b||ctx.next?.id!==b.id))return {why:'需要紧邻的下一镜。可以切换到滑移内容。'}
       const bound=ctx.modes[mode]
       return {ctx,bound,why:bound.why}
    }catch(e){return {why:(e as Error).message}}
 },[a,b,p,mode])
 const disabled=!!bounds.why||saving
 const lo=disabled?0:Math.max(-100000,bounds.bound!.lo),hi=disabled?0:Math.min(100000,bounds.bound!.hi)
 const delta=draft&&draft.id===a?.id&&draft.mode===mode&&draft.revision===p.revision?draft.n:0
 const offset=(v:number)=>{if(!disabled)D({n:clamp(Math.round(v),lo,hi),mode,id:a.id,revision:p.revision})}
 const cut=a?end(a)+(mode==='rollRight'?delta:0):0
 const slip=a&&mode==='slip'?{...a,offset:Math.max(0,a.offset+delta*a.speed/fps)}:a
 const commit=async()=>{
    if(!delta||!a||!bounds.ctx||disabled||state.save||state.snap?.project!==p)return
    S(true)
    try{
       const ops=preciseTrim(p,bounds.ctx,mode,delta)
       if(mode==='rollRight'&&b){
          const marker=s.marks.find(m=>m.frame===b.start&&m.source?.asset===b.asset&&directed(m.text))
          if(marker)ops.push({op:'mark',id:marker.id,patch:{frame:cut}})
       }
       if(await edit('镜头节奏 · '+(mode==='rollRight'?'滚动后切点':'滑移取材')+' '+delta+' 帧',ops))D(undefined)
    }finally{S(false)}
 }
 const touch=(e:React.PointerEvent)=>{
   if(disabled||mode!=='rollRight'||!bar.current)return
   const rect=bar.current.getBoundingClientRect(),at=e.clientX,base=delta
   drag(e,x=>offset(base+span*(x.clientX-at)/rect.width),(_,off)=>{if(off)offset(base)})
 }
 const shown=useRef<HTMLButtonElement>(null)
 useLayoutEffect(()=>{shown.current?.scrollIntoView({block:'nearest'})},[a?.id,i])
 useEffect(()=>{clock.stop()},[])
 const step=(k:number)=>choose(i+k)
 const shortcuts=(e:React.KeyboardEvent)=>{
    if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.altKey||e.ctrlKey)return
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();step(e.key==='ArrowUp'?-1:1)}
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();offset(delta+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1))}
 }
 const pad=12,l=Math.max(i-pad,0),r=Math.min(l+pad*2+1,n)
 const navigate=()=>{if(a){close();gotoFrame(a.start,[a.id],true)}}
 if(!a)return <Modal title="镜头节奏"><p>时间线上有画面后可在这里比较镜长，调整切点。</p><Button onClick={close}>关闭</Button></Modal>
 return <Modal title="镜头节奏" wide="beats-dialog" heading={<>
    <Select label="节奏视频轨" value={track.id} onChange={v=>{Z(v);H(0);D(undefined)}} items={available.map((t,k)=>[t.id,(k+1)+'  '+t.name])}/>
    <span className="subtle">原片对照 · 时间线第 {i+1} 镜</span>
 </>} footer={<>
     <span className="beats-foot">{delta?'调整切点后请检查同一位置的字幕和独立声音。':bounds.why||'上下键换镜，左右键微调。按住 Shift 一次移动 10 帧。'}</span>
     <span className="grow"/><Button disabled={saving} onClick={navigate}>在时间线定位</Button>
     <Button disabled={saving} onClick={()=>{close();openTrim(a.id)}}>精剪</Button>
     <Button icon={Scissors} className="primary" disabled={disabled||!delta} onClick={commit}>应用调整</Button>
  </>}>
 <div className="beats-work" data-autofocus="" onKeyDown={shortcuts} tabIndex={-1}>
    <div className="beats-top">
       <b>{n} 镜</b><span>平均 {stepSec(stats.mean/fps)} 秒</span>
       <span>中位 {stepSec(stats.median/fps)} 秒</span><span>不足 0.4 秒的有 {stats.brief} 镜</span>
       {!!stats.room&&<span>{stats.room} 处间隔</span>}
       <span className="grow"/>
       <span>第 {first+1} – {first+visible.length} 镜</span>
       <Select label="图表缩放" value={scale} items={[[1,'1×'],[2,'2×'],[4,'4×'],[8,'8×'],[16,'16×']]} onChange={v=>Y(+v)}/>
    </div>
    <div className="beats-hist" ref={bar}>
       {visible.map((c,k)=>{
         const j=stageOf(c,names)
         return <button key={c.id} aria-pressed={c===a} aria-label={'节奏图第 '+(k+first+1)+' 镜'} title={c.name+' · '+c.len+' 帧'} style={{left:pos(c)+'%',width:c.len/span*100+'%',height:Math.max(12,96*Math.sqrt(c.len/stats.max))+'%',backgroundColor:(j>=0?colors[j]:colors[0])}} onClick={()=>choose(k+first)}/>
       })}
       {mode==='rollRight'&&b&&<i className={disabled?'limited':''} style={{left:(cut-visible[0].start)/span*100+'%'}} onPointerDown={touch} title="拖动滚动切点"/>}
    </div>
    <div className="beats-main">
      <div className="beats-table">
        <div className="row">
          <Icon icon={ChevronLeft} disabled={i===0} title="前一个镜头" onClick={()=>step(-1)}/>
          <NumberBox label="定位镜号" value={i+1} min={1} max={n} digits={0} unit="镜" onChange={v=>choose(v-1)}/>
          <Icon icon={ChevronRight} disabled={i>=n-1} title="后一个镜头" onClick={()=>step(1)}/>
        </div>
        <div className="scroll">{list.slice(l,r).map((c,k)=>{
           const j=stageOf(c,names),label=j!==-1&&names[j]
           return <button key={c.id} ref={c===a?shown:undefined} aria-pressed={c===a} onClick={()=>choose(l+k)}>
             <span>{l+k+1}</span>
             <div><b className="ellipsis">{c.name}</b><small><time>{tc(c.start,fps)}</time>{label&&<i style={{color:colors[j]}}>{label}</i>}</small></div>
             <time>{c.len} 帧</time>
           </button>
        })}</div>
      </div>
      <div className="beats-right scroll">
        <div className="beats-pair">
         <BeatPicture c={slip} frame={mode==='rollRight'?cut-1:a.start} label={mode==='rollRight'?'前镜末帧':'本镜首帧'}/>
         <BeatPicture c={mode==='rollRight'?b:slip} frame={mode==='rollRight'?cut:end(a)-1} label={mode==='rollRight'?'后镜首帧':'本镜末帧'}/>
        </div>
        <div className="beats-controls">
           <Select label="修改方式" value={mode} items={[[ 'rollRight','滚动后切点'],['slip','滑移内容']]} onChange={v=>{M(v as typeof mode);D(undefined)}}/>
           <Icon icon={ArrowLeft} title="向前一帧" disabled={disabled||delta<=lo} onClick={()=>offset(delta-1)}/>
           <input type="range" aria-label="微调取帧" disabled={disabled} min={Math.max(lo,Math.min(-Math.ceil(fps*3),delta))} max={Math.min(hi,Math.max(Math.ceil(fps*3),delta))} value={delta} onChange={e=>offset(+e.target.value)}/>
           <Icon icon={ArrowRight} title="向后一帧" disabled={disabled||delta>=hi} onClick={()=>offset(delta+1)}/>
           <NumberBox label="节奏偏移" disabled={disabled} value={delta} min={lo} max={hi} digits={0} unit="帧" onChange={offset}/>
           <Icon icon={RotateCcw} disabled={!delta} title="还原调整" onClick={()=>offset(0)}/>
        </div>
        <p className="beats-note">{a.note||a.name}{delta?'　'+(mode==='rollRight'?('两镜时长 '+(a.len+delta)+' / '+(b!.len-delta)+' 帧'):('原片入点 '+slip.offset.toFixed(3)+' 秒')):''}</p>
        <p className="subtle">原片对照不含时间线特效。{mode==='rollRight'?'滚动会保持两镜总长。':'滑移保留片段位置和时长。'}应用前换镜或关闭会放弃当前偏移。</p>
      </div>
    </div>
 </div>
 </Modal>
}
