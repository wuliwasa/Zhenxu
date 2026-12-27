import React,{useState,useRef,useLayoutEffect,useMemo,useEffect} from 'react'
import {ArrowLeft,ArrowRight,SkipBack,SkipForward,AudioLines,Clapperboard,RotateCcw,Play,Pause,GripVertical} from 'lucide-react'
import {type Clip,type Project,type Sequence,tc,active,mediaBy,findClip,clamp,frameAt,end,lengthOf,isCovering} from '../core/model'
import {apply,type Op} from '../core/edit'
import {precisionNames,trimContext,defaultTrim,preciseTrim,paired,commonBounds,type TrimMode} from '../core/precision'
import {use,useProject,state,set,call,run,edit,close,toast,fail,getP,getS,popup,clipName,gotoFrame} from './store'
import {Button,Modal,Select,NumberBox,Switch,Footer,Icon,drag} from './common'
import {clock,useFrame} from './clock'
import {mirrorOutput} from './compositor'
import {SourceFrame} from './frame-view'
import {Strip} from './strip'
import './precision.css'

export function openTrim(id?:string){
 const s=getS()
 const c=(id||state.focus.length===1?findClip(s,id||state.focus[0])?.c:undefined)||
    s.tracks.filter(t=>t.type!=='text'&&!t.locked).flatMap(t=>t.clips.filter(c=>!c.locked&&!c.adjustment&&isCovering(c,clock.frame))).sort((a,b)=>Number(b.type==='video')-Number(a.type==='video'))[0]
 if(!c){toast('请先选一个片段，或把播放头移到镜头上。');return}
 try{trimContext(getP(),c.id)}catch(e){fail(e);return}
 set({source:undefined})
 popup('precision',{id:c.id})
}
function TimeRead(){const f=useFrame();return <time className="tc">{tc(f,clock.fps)}</time>}
function Tile({p,c,tail,title,live,onClick}:{p:Project;c?:Clip;tail?:boolean;title:string;live:boolean;onClick:()=>void}){
 const fps=active(p).fps
 const a=c&&mediaBy(p,c.asset)
 const at=c?(tail?end(c)-1:c.start):0
 const point=c?frameAt(c,at,fps):0
 const info=use('info')
 return <button className={'trim-tile'+(live?' current':'')} onClick={onClick}>
   <span><b>{title}</b><time>{c?tc(at,fps):'—'}</time></span>
   <div className="trim-pic">
     {!c?<small>无相邻片段</small>:a&&c.type==='audio'?<AudioLines size={28}/>:a?<SourceFrame a={a} time={point}/>:<em>{c.text||c.name}</em>}
   </div>
   <div className="trim-wave">{a?.audio&&c?<Strip a={a} c={{...c,offset:Math.max(0,point-1),len:Math.round(fps*2),speed:1,type:'audio'}} info={info[a.hash]} fps={fps} totalW={300} width={300} start={0} h={30}/>:null}
    {a?.audio&&<i style={{left:Math.min(.5,point/2)*100+'%'}}/>}
   </div>
   <span className="trim-source"><span className="ellipsis">{c?clipName(c):'空白'}</span><time>{c&&a&&a.kind!=='image'?point.toFixed(3)+' s':''}</time></span>
 </button>
}
function Audition({s}:{s:Sequence}){
 const ref=useRef<HTMLCanvasElement>(null)
 useLayoutEffect(()=>mirrorOutput(src=>{
   const dst=ref.current
   if(!dst)return
   const ratio=Math.min(1,960/src.width,516/src.height),w=Math.round(src.width*ratio),h=Math.round(src.height*ratio)
   if(dst.width!==w||dst.height!==h){dst.width=w;dst.height=h}
   dst.getContext('2d')!.drawImage(src,0,0,w,h)
 }),[])
 return <div className="trim-onair"><canvas width={s.w} height={s.h} ref={ref}/><div className="row"><Clapperboard size={14}/>时间线循环预听 <TimeRead/></div></div>
}
// The draft projection only maps geometry. Playback and commit both use the full
// operation set, including keyframe/curve, mask and source-time adjustments.
function geometry(c:Clip|undefined,ops:Op[],fps:number){
 if(!c)return
 const item={...c}
 for(const op of ops){
   if(op.id!==item.id&&!op.ids?.includes(item.id))continue
   if(op.op==='slip')item.offset=op.offset
   if(op.op==='move')item.start+=op.delta
   if(op.op==='trim'){
     if(!c.freeze&&c.asset)item.offset=Math.max(0,frameAt(item,op.start,fps))
     item.start=op.start;item.len=op.end-op.start
   }
 }
 return item
}
export function PrecisionDialog({id}:{id:string}){
 const live=useProject(),[p]=useState(live),s=active(p)
 const [session]=useState(()=>({at:clock.frame,loop:clock.repeat}))
 const ctx=useMemo(()=>trimContext(p,id),[p,id])
 const partners=useMemo(()=>paired(p,ctx),[p,ctx])
 const [linked,L]=useState(!!partners.length),[kind,K]=useState<TrimMode>(()=>defaultTrim(ctx,session.at))
 const [delta,D]=useState(0),[edge,E]=useState<'in'|'out'>(Math.abs(session.at-ctx.clip.start)<Math.abs(session.at-end(ctx.clip))?'in':'out')
 const [playing,B]=useState(false),[span,F]=useState(1),[busy,U]=useState(false)
 const home=useRef(session.at)
 const pair=linked?[ctx,...partners]:[ctx]
 const bounds=commonBounds(pair,kind)
 const d=bounds.why?0:clamp(delta,bounds.lo,bounds.hi)
 const items=useMemo(()=>pair.flatMap(x=>preciseTrim(p,x,kind,d)),[p,kind,d,linked])
 const planned=useMemo(()=>[ctx.prev,ctx.clip,ctx.next].map(c=>geometry(c,items,s.fps)),[ctx,items,s.fps])
 const [l,now,r]=planned,clip=now!,target=edge==='in'?clip.start:end(clip)
 const stale=live.id!==p.id||p.revision!==live.revision||live.active!==p.active
 const stop=()=>{
   if(!state.audition)return
   clock.stop()
   set({audition:undefined})
   clock.repeat=session.loop
   if(state.snap){clock.setSequence(getS());clock.seek(home.current)}
 }
 const pause=()=>{stop();B(false)}
 useLayoutEffect(()=>()=>{stop();if(state.snap)gotoFrame(home.current)},[])
 useEffect(()=>{if(stale)pause()},[stale])
 const audition=()=>{
   if(playing){pause();return}
   try{
     const tmp=items.length?apply(p,items,'本机','试剪',true,true).p:p
     const seq=active(tmp),amount=Math.max(1,Math.round(s.fps*span))
     const to=Math.min(lengthOf(seq),target+amount),from=Math.max(0,Math.min(to-1,target-amount))
     if(to<=from)return
     set({audition:{base:p,project:tmp}})
     clock.setSequence({...seq,in:from,out:to})
     clock.repeat=true
     B(true);clock.seek(from)
     requestAnimationFrame(()=>{if(state.audition?.project===tmp)clock.play()})
   }catch(e){pause();fail(e)}
 }
 const pick=(m:TrimMode)=>{
   pause();K(m);D(0)
   if(['rollLeft','head','rippleHead'].includes(m))E('in')
   if(['rollRight','tail','rippleTail'].includes(m))E('out')
 }
 const change=(value:number)=>{pause();D(clamp(Math.round(value),bounds.lo,bounds.hi))}
 const submit=async()=>{
   if(busy||stale||!items.length||bounds.why)return
   pause();U(true)
   try{
     await call('edit',{id:p.id,revision:p.revision,label:precisionNames[kind]+' '+(d>0?'+':'')+d+' 帧',ops:items})
     home.current=Math.max(0,edge==='out'?target-1:target)
     set({focus:[id],modal:undefined})
   }catch(e){fail(e);U(false)}
 }
 useEffect(()=>{
   const key=(e:KeyboardEvent)=>{
     if(e.defaultPrevented||e.ctrlKey||e.altKey||e.isComposing||(e.target as HTMLElement)?.closest('input,select,textarea'))return
     if(e.key==='ArrowLeft'||e.key==='ArrowRight')change(d+(e.shiftKey?10:1)*(e.key==='ArrowRight'?1:-1))
     else if(e.key===' '&&!stale)audition()
     else if(e.key==='Enter'&&(e.target as HTMLElement)?.tagName!=='BUTTON')void submit()
     else return
     e.preventDefault()
   }
   window.addEventListener('keydown',key)
   return ()=>window.removeEventListener('keydown',key)
 })
 const max=Math.max(1,Math.round(s.fps*5),Math.abs(d))
 const dur=clip.len-ctx.clip.len
 const side=(name:typeof edge)=>{pause();E(name)}
 const pairWhy=ctx.clip.group&&!partners.length?'组合内时长或轨道不一致，本次单独调整。':undefined
 return <Modal title="精剪" wide="precision" heading={<span className="subtle ellipsis">{ctx.track.name}　/　{clipName(ctx.clip)}</span>} footer={<Footer ok="应用修剪" onOK={submit} disabled={!d||stale||!!bounds.why} busy={busy} left={<small>{stale?'工程已变化，请重新打开精剪。':pairWhy||'← → 逐帧　 Shift 加速　 空格循环试听　 Esc 取消'}</small>}/>}>
  <div className="precision-grid">
   <div className="trim-modes">{(Object.keys(precisionNames) as TrimMode[]).map(k=>{
     const lim=commonBounds(pair,k)
     return <button key={k} aria-pressed={k===kind} className={lim.why?'limited':''} title={lim.why||lim.note} onClick={()=>pick(k)}>{precisionNames[k]}</button>
   })}</div>
   <div className="trim-media">
    <div className="trim-panes" style={playing?{visibility:'hidden'}:undefined}>
     <Tile p={p} c={l} tail title="前段尾帧" live={edge==='in'&&!!l} onClick={()=>side('in')}/>
     <Tile p={p} c={clip} title="当前首帧" live={edge==='in'} onClick={()=>side('in')}/>
     <Tile p={p} c={clip} tail title="当前尾帧" live={edge==='out'} onClick={()=>side('out')}/>
     <Tile p={p} c={r} title="后段首帧" live={edge==='out'&&!!r} onClick={()=>side('out')}/>
    </div>
    {playing&&<Audition s={s}/>}
   </div>
   <div className="between trim-caption">
    <span className={bounds.why?'warn':'subtle'}>{bounds.why||bounds.note}</span>
    {partners.length>0&&<Switch checked={linked} onChange={x=>{pause();D(0);L(x)}}>联动 {partners.length+1} 轨</Switch>}
   </div>
   <div className="trim-range between">
    <span>原片取用　<b>{ctx.clip.len}</b> 帧　→　<strong>{clip.len}</strong> 帧　{dur!==0&&<small>{dur>0?'+':''}{dur} 帧</small>}</span>
    <span>调整范围　{bounds.why?'—':bounds.lo+' 至 '+(bounds.hi===1000000?'100 万':bounds.hi)+' 帧'}</span>
    <span>切点　<time className="tc">{tc(target,s.fps)}</time></span>
   </div>
   <div className="trim-adjust">
    <div className="row">
     <Button icon={SkipBack} disabled={d<=bounds.lo||!!bounds.why} onClick={()=>change(d-10)}>−10</Button>
     <Icon icon={ArrowLeft} title="提前一帧" disabled={d<=bounds.lo||!!bounds.why} onClick={()=>change(d-1)}/>
     <div className="row trim-input"><span onPointerDown={e=>{const x=e.clientX;drag(e,v=>change(d+(v.clientX-x)/(v.shiftKey?6:1.6)))}} title="左右拖动调整帧数"><GripVertical size={17}/></span><NumberBox label="修剪帧数" value={d} min={bounds.lo} max={bounds.hi} unit="帧" digits={0} disabled={!!bounds.why} onChange={change}/></div>
     <Icon icon={ArrowRight} title="推后一帧" disabled={d>=bounds.hi||!!bounds.why} onClick={()=>change(d+1)}/>
     <Button icon={SkipForward} disabled={d>=bounds.hi||!!bounds.why} onClick={()=>change(d+10)}>+10</Button>
     <Icon icon={RotateCcw} title="还原修剪" disabled={!d} onClick={()=>change(0)}/>
    </div>
    <input type="range" aria-label="拖动切点" max={Math.min(max,bounds.hi)} min={Math.max(-max,bounds.lo)} value={d} disabled={!!bounds.why} onChange={e=>change(+e.target.value)}/>
   </div>
   <div className="between trim-play">
    <span>四幅画面显示原片。循环试听包含合成、字幕和声音效果。</span>
    <div className="row">
      <Select value={edge} label="试听切点" onChange={x=>side(x as typeof edge)} items={[[ 'in','前切点' ],['out','后切点']]}/>
      <Select value={span} label="试听范围" onChange={x=>{pause();F(+x)}} items={[[.5,'前后 0.5 秒'],[1,'前后 1 秒'],[2,'前后 2 秒'],[4,'前后 4 秒']]}/>
      <Button className="sub" icon={playing?Pause:Play} disabled={stale} onClick={audition}>{playing?'停止试听':'循环试听'}</Button>
    </div>
   </div>
  </div>
 </Modal>
}
