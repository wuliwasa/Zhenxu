import React,{useState,useMemo,useRef,useEffect,useLayoutEffect} from 'react'
import {BetweenHorizontalStart,Play,RotateCcw,Square,Undo2} from 'lucide-react'
import {active,end,findClip,lengthOf,clamp,tc,type Project,type Clip,type Track} from '../core/model'
import {apply,sliceClip} from '../core/edit'
import {pair,unjoined,seam,seamLen} from '../core/seam'
import {handles,transitionNames,type Transition} from '../core/motion'
import {isPattern,defaultWipe,timings,weight,revealMap,type Wipe} from '../core/reveal'
import {use,set,getS,state,edit,toast,gotoFrame,fail} from './store'
import {clock} from './clock'
import {Button,Empty,Tabs,Icon,Select,NumberBox,Switch} from './common'
import './transitions.css'
const all=Object.keys(transitionNames) as Transition[]
const groups=['全部','基础','形状','纹理']
function group(k:Transition){
 return !isPattern(k)?'基础':all.indexOf(k)<19?'形状':'纹理'
}
export function openTransition(c:Clip){
 gotoFrame(c.start+Math.floor(c.fadeIn/2),[c.id],true)
 set({workspace:'fx',effectPage:'transition',transitionTarget:{id:c.id}})
}
function cover(style:Transition,option:Wipe|undefined,canvas:HTMLCanvasElement,phase:number){
 const g=canvas.getContext('2d')!,{width:w,height:h}=canvas
 const map=isPattern(style)?revealMap(style,w):null
 const {gain,bias}=weight(phase,option||{reverse:false,soft:.15,timing:'linear'})
 const img=g.createImageData(w,h),p=img.data
 for(let v=0;v<h;v++)for(let u=0;u<w;u++){
   const x=(u+.5)/w,y=(v+.5)/h
   const dx=x-.5,dy=y-.5
   const q=map?clamp(map[(v*2)*w+u]/255*gain+bias,0,1):style==='fade'?phase:style==='wipe'||style==='slide'?+(x<phase):style==='circle'?+(dx*dx+dy*dy<.5*phase*phase):style==='diagonal'?+(x+y<2*phase):style==='open'?+(Math.abs(dx)<phase*.5):Math.max(Math.abs(dx),Math.abs(dy))<.32+phase*.18?phase:0
   const l1=.65+.3*(1-y)+.06*Math.cos(5*x)
   const l2=.60+.25*x+.13*y
   const back=y>.82-.25*x+.08*Math.sin(7*x)?.5:y>.6+.1*Math.sin(6*x)?.74:1
   const front=y>.66+.13*Math.cos(8*x)?.41:y>.5+.1*Math.cos(7*x)?.66:1
   const left=(x-.23)**2+(y-.29)**2*.25<.0042
   const right=(x-(style==='slide'?phase-.25:.75))**2+(y-.31)**2*.25<.006
   const bc=back*l1*(1-q),fc=front*l2*q,i=(v*w+u)*4
   p[i]=(left?248:86)*bc+(right?255:86)*fc
   p[i+1]=(left?225:128)*bc+(right?253:239)*fc
   p[i+2]=(left?181:204)*bc+(right?182:192)*fc
   p[i+3]=255
 }
 g.putImageData(img,0,0)
}
const Tile=React.memo(function Tile({style,wipe,active,go,apply,disabled,audio}:{style:Transition;wipe?:Wipe;active:boolean;go:()=>void;apply:()=>void;disabled:boolean;audio:boolean}){
 const ref=useRef<HTMLCanvasElement>(null),tick=useRef(0)
 const still=()=>{cancelAnimationFrame(tick.current);if(ref.current)cover(style,wipe,ref.current,.5)}
 useEffect(()=>{still();return ()=>cancelAnimationFrame(tick.current)},[style,wipe?.reverse,wipe?.soft,wipe?.timing])
 const hover=()=>{
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
   const start=performance.now()
   const next=(now:number)=>{
     if(!ref.current)return
     cover(style,wipe,ref.current,clamp(((now-start)%1480-180)/1040,0,1))
     tick.current=requestAnimationFrame(next)
   }
   cancelAnimationFrame(tick.current);tick.current=requestAnimationFrame(next)
 }
 const label=audio?'交叉淡化':transitionNames[style]
 return <div className={'wipe-tile'+(active?' active':'')} onMouseEnter={hover} onMouseLeave={still}>
   <button aria-label={label} disabled={disabled} onClick={apply} title={'应用'+label}><canvas width={128} height={64} ref={ref}/><span>{label}</span></button>
   <button className="wipe-audition" disabled={disabled} onClick={go} aria-label={'试播'+label} title={'循环试播'+label+'，不改动工程'}><Play size={11} fill="currentColor"/></button>
 </div>
})
export function TransitionPicker({p,sel}:{p:Project;sel:string[]}){
 const current=findClip(active(p),sel[0]),target=use('transitionTarget')
 if(!current||current.c.type==='text'||current.c.adjustment)return <Empty icon={BetweenHorizontalStart} title="请选择接缝处的片段">可在画面、音轨的相邻片段之间添加过渡。</Empty>
 return <Boundary key={current.c.id} p={p} c={current.c} t={current.track} fromBadge={target?.id===current.c.id}/>
}
function Boundary({p,c,t,fromBadge}:{p:Project;c:Clip;t:Track;fromBadge:boolean}){
 const target=use('transitionTarget')
 const [after,D]=useState(()=>!fromBadge&&!pair(t,c,false).join&&!!pair(t,c,true).r)
 useEffect(()=>{if(target?.id===c.id){D(false);set({transitionTarget:undefined})}},[target])
 const {l,r,join}=pair(t,c,after)
 return <div className="fx-form">
   <Tabs small value={after?'after':'before'} items={[[ 'before','与前一段'],['after','与后一段']]} onChange={n=>D(n==='after')}/>
   {!l||!r?<Empty icon={BetweenHorizontalStart} title="这个方向没有相邻片段">在同一轨上将两段首尾对齐，或换一个方向。</Empty>:
    <TransitionForm key={l.id+r.id+String(join?.key)} p={p} left={l} right={r} t={t} chosen={c.id}/>}
 </div>
}
function TransitionForm({p,left,right,t,chosen}:{p:Project;left:Clip;right:Clip;t:Track;chosen:string}){
 const s=active(p),joined=seam(left,right)
 const {l,r}=useMemo(()=>unjoined(left,right,s.fps,sliceClip),[left,right,s.fps])
 const [n,N]=useState(()=>joined?seamLen(joined):Math.max(1,Math.round(.4*s.fps)))
 const [overlap,O]=useState(!!joined?.shift),[cat,G]=useState('全部')
 const [override,W]=useState<Wipe|undefined>(joined?right.wipeIn:undefined)
 const [pending,B]=useState<Transition|undefined>()
 const [style,M]=useState<Transition>(joined&&right.inFx!=='none'?right.inFx:'fade')
 const opt=isPattern(style)?override||defaultWipe(style):undefined
 const [busy,U]=useState(false)
 const ready=handles(p,s,l,r,n)
 const max=Math.min(l.len-1,r.len-1)
 const locked=!!(t.locked||left.locked||right.locked)
 const warning=locked?'接缝已锁定，解锁后可修改。':n>max?'过渡须短于两段素材。':!overlap&&!ready.possible?'可用余量 '+ready.available+' 帧。请缩短时长或开启重叠。':''
 const audio=t.type==='audio'
 const session=useRef<{frame:number;loop:boolean;tmp:Project}|undefined>(undefined)
 const stop=()=>{
   const old=session.current
   if(!old)return
   session.current=undefined
   if(state.audition?.project!==old.tmp)return
   clock.stop();set({audition:undefined})
   clock.repeat=old.loop
   if(state.snap){clock.setSequence(getS());clock.seek(old.frame)}
 }
 const pause=()=>{stop();B(undefined)}
 useLayoutEffect(()=>()=>stop(),[p])
 useEffect(()=>{if(pending&&!session.current)B(undefined)},[p])
 const box=useRef<HTMLDivElement>(null)
 useEffect(()=>{
   if(!pending)return
   const key=(e:KeyboardEvent)=>{if(e.key==='Escape'||e.key===' '){e.stopPropagation();e.preventDefault();pause()}}
   const click=(e:Event)=>{if(!box.current?.contains(e.target as Node))pause()}
   document.addEventListener('pointerdown',click,true);window.addEventListener('keydown',key,true)
   window.addEventListener('blur',pause)
   return ()=>{document.removeEventListener('pointerdown',click,true);window.removeEventListener('keydown',key,true);window.removeEventListener('blur',pause)}
 },[pending])
 const setting=(k:Transition)=>isPattern(k)?(k===style?opt:undefined):undefined
 const cmd=(k:Transition)=>({op:'transition',id:l.id,right:r.id,style:k,frames:n,overlap,wipe:setting(k)})
 const preview=(k:Transition)=>{
   pause()
   try{
     const tmp=apply(p,[cmd(k)],'本机','试播转场',true).p
     const seq=active(tmp),at=findClip(seq,r.id)!.c.start
     const padding=Math.round(s.fps*.48),lo=Math.max(0,at-padding),hi=Math.min(at+n+padding,lengthOf(seq))
     session.current={frame:clock.frame,loop:clock.repeat,tmp}
     clock.stop()
     if(k!==style){W(undefined);M(k)}
     set({audition:{base:p,project:tmp},source:undefined})
     clock.setSequence({...seq,in:lo,out:hi})
     clock.repeat=true
     B(k);clock.seek(lo)
     requestAnimationFrame(()=>{if(state.audition?.project===tmp)clock.play()})
   }catch(e){pause();fail(e)}
 }
 const confirm=async(k?:Transition)=>{
   if(busy)return
   pause();U(true)
   const op=k?cmd(k):{op:'unjoin',id:l.id,right:r.id}
   try{
     const info=await edit(k?(joined?'修改转场 · ':'添加转场 · ')+transitionNames[k]:'撤下转场',op)
     if(info){
       if(k&&style!==k){W(undefined);M(k)}
       const now=findClip(getS(),r.id)?.c
       if(now)gotoFrame(now.start+(k?Math.floor(n/2):0),[chosen],true)
       set({inspectTab:'time'})
       toast(k?'已应用 '+transitionNames[k]+' · '+n+' 帧':'已撤下转场并恢复剪点')
     }
   }finally{U(false)}
 }
 const update=(v:Partial<Wipe>)=>{pause();if(opt)W({...opt,...v})}
 return <div className="wipe-form" ref={box}>
   <div className="trans-pair"><div title={l.name}>{l.name}</div><div title={r.name}>{r.name}</div></div>
   <div className="prop"><span>过渡时长</span><div><NumberBox label="过渡时长" value={n/s.fps} unit="秒" step={.05} min={1/s.fps} max={60} digits={3} onChange={v=>{pause();N(Math.max(1,Math.round(v*s.fps)))}}/><NumberBox label="过渡帧数" value={n} unit="帧" min={1} max={Math.floor(s.fps*60)} digits={0} onChange={v=>{pause();N(Math.round(v))}}/></div></div>
   <div className="row"><Switch checked={overlap} onChange={v=>{pause();O(v)}}>重叠本轨素材</Switch><span className="grow"/>{joined?<Button className="smol" disabled={locked||busy} icon={Undo2} onClick={()=>confirm()}>撤下转场</Button>:<small>{tc(r.start,s.fps)}</small>}</div>
   <small className={warning?'warn-note':'subtle'}>{warning||(overlap?'本轨后续片段提前 '+n+' 帧，其他轨保持原位。':'使用剪点两边余量，总时长不变。')}</small>
   <div className="wipe-edit">
     <div className="row"><b>{audio?'交叉淡化':transitionNames[style]}</b><div className="grow"/>{opt&&<Icon icon={RotateCcw} title="重置过渡参数" className="tiny" onClick={()=>{pause();W(undefined)}}/>}</div>
     {opt&&<><div className="row"><Switch checked={opt.reverse} onChange={v=>update({reverse:v})}>反向</Switch><div className="grow"/><Select label="时间曲线" items={Object.entries(timings)} value={opt.timing} onChange={v=>update({timing:v as Wipe['timing']})}/></div>
       <div className="row"><span>柔边</span><input type="range" min={0} max={100} step={1} aria-label="柔边" value={opt.soft*100} onChange={e=>update({soft:+e.target.value/100})}/><NumberBox label="柔边比例" min={0} max={100} digits={1} unit="%" value={opt.soft*100} onChange={v=>update({soft:v/100})}/></div></>}
     <div className="row">
       <Button className="smol" icon={pending?Square:Play} disabled={!!warning||busy} onClick={()=>pending?pause():preview(style)}>{pending?'停止试播':'循环试播'}</Button>
       <Button className="smol sub" disabled={!!warning||busy} onClick={()=>confirm(style)}>{joined?'更新转场':'应用转场'}</Button>
     </div>
   </div>
   {!audio&&<Tabs small value={cat} items={groups.map(k=>[k,k])} onChange={G}/>}
   <div className="wipe-tiles">{all.filter(k=>audio?k==='fade':cat==='全部'||cat===group(k)).map(k=><Tile key={k} style={k} wipe={setting(k)|| (isPattern(k)?defaultWipe(k):undefined)} audio={audio} active={k===style} disabled={!!warning||busy} go={()=>preview(k)} apply={()=>confirm(k)}/>)}</div>
   <small>悬停看样式，点小播放键预演实际画面与声音，点卡片应用。</small>
 </div>
}
