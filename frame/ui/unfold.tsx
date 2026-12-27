import React,{useState,useMemo,useLayoutEffect,useRef} from 'react'
import {ArrowUpRight,AudioLines,ChevronRight,Clapperboard,Layers,Pause,Play,RotateCcw,Sparkles,Type,X} from 'lucide-react'
import {active,atKey,type Clip,type Track,type Sequence,clamp,end,lengthOf,tc} from '../core/model'
import {trackRole,mainLane,placeGesture,gestureKeys,type Role} from '../core/gestures'
import {useProject,set,use,state,gotoFrame,popup} from './store'
import {Icon,useResize} from './common'
import {clock,useSpeed} from './clock'
import {unlockAudio} from './audio'
import {Strip} from './strip'
import {hues,PointerEngine} from './pointer-engine'
import './unfold.css'

const icons={text:Type,picture:Clapperboard,insert:Layers,effects:Sparkles,audio:AudioLines,music:AudioLines,review:Layers}
const colors=(role:Role)=>({'--tone':hues[role]} as React.CSSProperties)
const nameOf=(c:Clip)=>c.text||c.name
const leave=()=>{clock.stop();set({unfold:undefined})}
function openClip(c:Clip){
 const frame=clock.frame>=c.start&&clock.frame<end(c)?clock.frame:c.start
 if(state.workspace==='mix'&&state.console)set({console:false})
 leave();gotoFrame(frame,[c.id],true)
 requestAnimationFrame(()=>{
   document.dispatchEvent(new CustomEvent('frame-show',{detail:frame}))
   const lane=state.snap&&active(state.snap.project).tracks.find(t=>t.clips.some(clip=>clip.id===c.id))
   const row=lane&&document.querySelector<HTMLElement>('.timeline [data-row="'+CSS.escape(lane.id)+'"]')
   const box=row?.closest<HTMLElement>('.timeline-scroll')
   if(!box||!row)return
   const a=box.getBoundingClientRect(),r=row.getBoundingClientRect()
   if(r.top<a.top+32)box.scrollTop+=r.top-a.top-32
   else if(r.bottom>a.top+box.clientHeight)box.scrollTop+=r.bottom-a.top-box.clientHeight
 })
}
type Item={t:Track;c:Clip;role:Role}
function effective(t:Track,c:Clip){return t.type==='audio'?!t.muted&&!c.muted&&(!state.solo.length||state.solo.includes(t.id)):!t.hidden&&!c.hidden}
function settings(c:Clip,at:number){
 const k=atKey(c,clamp(at-c.start,0,c.len-1))
 return c.type==='audio'?k.db.toFixed(1)+' dB':c.adjustment?(c.optics?.length||0)+' 项光效':'缩放 '+Math.round(k.scale*100)+'%  ·  不透明度 '+Math.round(k.opacity*100)+'%'
}
function Stack({list,s}:{list:Item[];s:Sequence}){
 const [now,show]=useState<Item[]>([]),solo=use('solo')
 const ref=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
   let next=0,prev=-1,shown:Item[]=[]
   // Only change React children at actual clip boundaries. Live values update
   // in-place so that a long sequence never has to re-render on every frame.
   const ticks=list.flatMap(({c})=>[c.start,end(c)]).sort((a,b)=>a-b)
   const draw=()=>{
     const f=clock.frame
     if(f>=next||f<prev||prev<0){
       shown=list.filter(({t,c})=>c.start<=f&&end(c)>f&&effective(t,c))
       show(shown)
       let l=0,r=ticks.length
       while(l<r){const m=(l+r)>>>1;if(ticks[m]<=f)l=m+1;else r=m}
       next=ticks[l]??Infinity
     }else if(f!==prev){
       ref.current?.querySelectorAll('output').forEach((el,i)=>{
         const clip=shown[i]?.c
         if(!clip||!clip.keys.length)return
         const value=settings(clip,f)
         if(el.textContent!==value)el.textContent=value
       })
     }
     prev=f
   }
   draw();return clock.on(draw)
 },[list,solo])
 return <aside className="right-panel panel unfold-facts">
  <header><Layers size={15}/><strong>当前叠层</strong><span className="grow"/>{now.length} 个片段</header>
  <div ref={ref} className="unfold-info scroll">
   {now.map(({t,c,role})=>{
     const Glyph=icons[role]
     return <button key={c.id} data-fact={c.id} style={colors(role)} title="定位并编辑这段" onClick={()=>openClip(c)}>
       <div><Glyph size={14}/><span className="ellipsis">{t.name}</span><span className="grow"/><output>{settings(c,clock.frame)}</output></div>
       <strong className="ellipsis">{nameOf(c)}</strong>
       <small>{tc(c.start,s.fps)}　–　{tc(end(c),s.fps)}{c.keys.length?'　◆ '+c.keys.length:''}</small>
       {c.note?.startsWith('分层精剪')&&<p>{c.note.split(' · ').slice(1).join(' · ')}</p>}<ChevronRight size={14} className="unfold-go"/>
     </button>
   })}
   {!now.length&&<span className="unfold-gap">当前位置没有可见片段</span>}
  </div>
  <footer><span>点击片段继续编辑</span><button className="link" onClick={()=>{leave();popup('journal')}}>剪辑回放<ArrowUpRight size={13}/></button></footer>
 </aside>
}
function Transport({s}:{s:Sequence}){
 const speed=useSpeed()
 return <div className="unfold-tools">
   <Layers size={16}/><strong>分层回看</strong>
   <span className="unfold-sub ellipsis">{s.name}</span>
   <span className="grow"/>
   <span className="unfold-desc">按成片时间展示 · 只读</span>
   <Icon size={15} icon={RotateCcw} title="从头回看" onClick={()=>{unlockAudio();clock.seek(clock.left);clock.play()}}/>
   <Icon size={15} icon={speed?Pause:Play} title={speed?'暂停分层回看':'播放分层回看'} onClick={()=>{unlockAudio();clock.toggle()}}/>
   <button title="退出分层回看  Esc" className="unfold-exit" onClick={leave}><X size={14}/>返回剪辑</button>
 </div>
}
const head=116
function Ruler({count,s,n}:{count:number;s:Sequence;n:number}){
 const target=n/(s.fps*count)
 const sec=[.1,.2,.5,1,2,3,5,10,15,20,30,60,120,300,600,900,1800,3600,7200,14400].find(v=>v>=target*.9)??Math.ceil(target)
 const ticks=Array.from({length:Math.max(1,Math.ceil(n/(sec*s.fps)))},(_,i)=>Math.round(i*sec*s.fps)).filter(f=>f<n)
 return <div className="unfold-ruler">
   <span>轨道</span>
   <div>{ticks.map(f=><span key={f} style={{left:f*100/n+'%'}}>{tc(f,s.fps).slice(n/s.fps<3600?3:0,sec<1?undefined:-3)}</span>)}</div>
 </div>
}
function schedule(s:Sequence){
 const base=mainLane(s)
 const lanes=s.tracks.filter(t=>t.clips.length)
 const list=lanes.flatMap(t=>t.clips.map(c=>({t,c,role:trackRole(t,base,c)})))
 const byStart=[...list].sort((a,b)=>a.c.start-b.c.start)
 return {base,lanes,list,byStart,n:Math.max(1,lengthOf(s))}
}
export function Unfold(){
 const p=useProject(),s=active(p),view=use('unfold'),mode=use('pointer'),modal=use('modal'),source=use('source'),info=use('info')
 const {base,lanes,list,byStart,n}=useMemo(()=>schedule(s),[s])
 const outer=useRef<HTMLDivElement>(null),indicator=useRef<HTMLDivElement>(null),host=useRef<HTMLDivElement>(null)
 const size=useResize(outer,true),px=Math.max(1,size.w-head)/n,solo=use('solo')
 const choices=useMemo(()=>new Map(p.media.map(a=>[a.id,a])),[p.media])
 const weights=lanes.map(t=>t.id===base?1.85:t.type==='text'||t.clips[0]?.adjustment?1:t.type==='audio'?1.1:1.23)
 const unit=clamp((size.h-1)/Math.max(1,weights.reduce((a,b)=>a+b,0)),15.5,60)
 let boundary=0
 const heights=weights.map(w=>{const top=Math.round(boundary);boundary+=unit*w;return Math.round(boundary)-top})
 const rate=useRef({started:false})
 useLayoutEffect(()=>{
   if(!view||p.active!==view.sequence||view.revision!==p.revision||modal||source){if(view)set({unfold:undefined});return}
   const prior=rate.current
   if(!prior.started){prior.started=true;clock.stop();clock.seek(clock.left);clock.play()}
   return ()=>{if(state.snap?.project.active===s.id)clock.stop()}
 },[p,modal,source,view,s])
 useLayoutEffect(()=>{
   const root=outer.current!,node=host.current!
   const engine=new PointerEngine(node,'watch',mode)
   const ids=new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-shot]'),n=>[n.dataset.shot!,n]))
   const sorted=byStart.filter(({t,c})=>effective(t,c))
   const actions=mode==='off'?[]:sorted.flatMap(({c,t})=>[placeGesture(c,t,base),...gestureKeys(c,t,base,s.fps)]).sort((a,b)=>a.frame!-b.frame!)
   // Use the editor's audio-synchronised frame clock, including pauses, seeks
   // and repeat playback. Only the review strips change visibility.
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
   const lead=reduced?0:Math.ceil(s.fps*.51)
   const ahead=reduced?0:Math.ceil(s.fps*.095)
   let index=0,seen=0,prev=-1
   const past=(c:Clip)=>ids.get(c.id)?.classList.remove('upcoming')
   const position=()=>{
     const f=clock.frame
     if(indicator.current)indicator.current.style.transform='translate3d('+(f*px)+'px,0,0)'
     const reset=prev<0||f<prev||f-prev>Math.max(4,s.fps*.68)
     if(reset){
       engine.clear()
       index=0;seen=0
       for(const {t,c} of byStart){
         const hidden=c.start>f+ahead&&effective(t,c)
         ids.get(c.id)?.classList.toggle('upcoming',hidden)
       }
       while(index<actions.length&&actions[index].frame!<f)index++
       while(seen<sorted.length&&sorted[seen].c.start<=f+ahead)seen++
     }
     while(seen<sorted.length&&sorted[seen].c.start<=f+ahead)past(sorted[seen++].c)
     const events=[]
     while(index<actions.length&&actions[index].frame!<=f+lead){
        const g=actions[index++]
        if(clock.rate>0)events.push(g)
     }
     if(events.length)engine.push(events)
     prev=f
   }
   const status=()=>{if(!clock.playing)engine.clear();else{prev=-1;position()}}
   const scroll=()=>engine.clear()
   root.addEventListener('scroll',scroll,{passive:true})
   position()
   const off=clock.on(position),stop=clock.onChange(status)
   return ()=>{off();stop();root.removeEventListener('scroll',scroll);engine.destroy()}
 },[s,mode,byStart,base,px,size.h,solo])
 const seek=(e:React.MouseEvent)=>{
    const r=e.currentTarget.getBoundingClientRect()
    if(e.clientX-r.left<head)return
    clock.seek(clamp(Math.floor((e.clientX-r.left-head)/px),0,n-1))
 }
 return <>
   <Stack list={list} s={s}/>
   <section className="panel unfold" aria-label="分层回看" style={{'--head':head+'px'} as React.CSSProperties}>
    <Transport s={s}/>
    <div className="unfold-body" onClick={seek}>
     <Ruler count={clamp(Math.floor((size.w-head)/96),2,22)} n={n} s={s}/>
     <div className="unfold-scroll scroll" ref={outer}>
      {lanes.map((t,i)=>{
       const role=trackRole(t,base,t.clips[0]),Glyph=icons[role]
       const h=heights[i],mini=h<36
       return <div className={'unfold-lane'+(t.id===base?' foundation':'')} data-roll={t.id} key={t.id} style={{...colors(role),height:h}}>
        <span className="unfold-head ellipsis" title={t.name}><Glyph size={13}/><span className="ellipsis">{t.name}</span></span>
        <div className="unfold-run">{t.clips.map(c=>{
          const w=Math.max(2,c.len*px-1),a=choices.get(c.asset||'')
          const thumb=!!a&&w>=9&&list.length<=1400
          return <button key={c.id} data-shot={c.id} className={'unfold-item'+(mini?' mini':'')+(thumb?' with-strip':'')+(effective(t,c)?'':' skipped')} title={t.name+' · '+nameOf(c)+'　点击定位'}
             style={{left:c.start*px,width:w}} onClick={e=>{e.stopPropagation();openClip(c)}}>
             {thumb&&<Strip a={a} c={c} info={info[a.hash]} fps={s.fps} totalW={w} width={w} h={Math.max(8,h-(mini?3:19))} start={0}/>}
             {w>(mini&&thumb?36:17)&&<span className="ellipsis">{nameOf(c)}</span>}
             {c.keys.length<=60&&c.keys.map(k=><b key={k.f} style={{left:k.f*px}}/>)}
          </button>
        })}</div>
       </div>
      })}
     </div>
     <div className="unfold-line" ref={indicator}/>
    </div>
   </section>
   <div ref={host} className="ai-pointers watch-pointers" aria-hidden="true"/>
 </>
}
