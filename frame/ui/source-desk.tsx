import React,{memo,useState,useRef,useMemo,useEffect,useLayoutEffect} from 'react'
import {Clapperboard,ChevronLeft,ChevronRight,StepBack,StepForward,Play,Pause,LocateFixed,ArrowDownToLine,ArrowDownFromLine,Replace,Film,AudioLines,Image,ArrowLeftRight,Search,Undo2,Redo2,X,BookmarkPlus,Bookmark,Trash2,ListVideo,Repeat2,MonitorPlay,Scissors,CopyPlus,SkipBack,SkipForward,Plus,Minus} from 'lucide-react'
import {type Asset,type Sequence,type Project,active,mediaBy,mainTrack,lengthOf,end,clamp,tc,clockTime,makeClip} from '../core/model'
import {type Take,type Cut,type Edges,type Mux,type Conform,type Transfer,transfer,duration,sourceRate,routes,cuts,conformNames,suggestRoute,matches,visible} from '../core/source-cut'
import {clock,useFrame,useSpeed} from './clock'
import {use,state,getP,getS,run,call,fail,edit,set,close,restore,toast,popup,variant,url,useProject,gotoFrame} from './store'
import {Button,Icon,Modal,Select,NumberBox,Tabs,Text,Switch,Empty,useResize,drag} from './common'
import {mirrorOutput,unlockAudio} from './compositor'
import {Strip} from './strip'
import {SourceFrame} from './frame-view'
import './source-desk.css'

export function openSource(id?:string,match=false){
 const p=getP(),s=active(p)
 if(!p.media.length){toast('请先导入素材。');return}
 const hit=visible(p,clock.frame)
 const a=match?hit?.asset:mediaBy(p,id||state.source||state.assets[0])||hit?.asset||p.media[0]
 if(!a){toast('请把播放头移到一个已使用素材的片段上。');return}
 const t=match?hit?.t:a.id===state.source?state.sourcePos:state.sourceRange[a.id]?.start
 set({source:undefined,assets:[a.id]})
 popup('sourceDesk',{id:a.id,time:t||0,track:hit?.track.id})
}
function Program({s}:{s:Sequence}){
 const ref=useRef<HTMLCanvasElement>(null)
 useLayoutEffect(()=>mirrorOutput(src=>{
   const dst=ref.current
   if(!dst)return
   const ratio=Math.min(1,1216/src.width,688/src.height),w=Math.round(src.width*ratio),h=Math.round(src.height*ratio)
   if(dst.width!==w||dst.height!==h){dst.width=w;dst.height=h}
   dst.getContext('2d')!.drawImage(src,0,0,w,h)
 }),[])
 return <canvas width={s.w} height={s.h} ref={ref}/>
}
type BinProps={p:Project;id:string;choose:(id:string,cue?:Take)=>void;forget:(a:Asset,i:number)=>void;view:string;tab:(k:string)=>void}
const Browse=memo(function Browse({p,id,choose,forget,view,tab}:BinProps){
 const info=use('info'),[keyword,Q]=useState(''),[start,Y]=useState(0)
 const ref=useRef<HTMLDivElement>(null),{h}=useResize(ref)
 const all=useMemo(()=>p.media.flatMap(a=>a.selects?.map((cue,i)=>({a,cue,i}))||[]),[p.media])
 const match=useMemo(()=>{
   const items:{a:Asset;cue?:Take;i:number}[]=view==='takes'?all:p.media.map((a,i)=>({a,i}))
   const k=keyword.trim().toLowerCase()
   return k?items.filter(x=>[x.a.name,x.cue?.name,x.a.tag,x.a.notes].join(' ').toLowerCase().includes(k)):items
 },[all,p.media,keyword,view])
 useLayoutEffect(()=>{
   const n=match.findIndex(x=>x.a.id===id),el=ref.current
   if(!el)return
   if(n<0)el.scrollTop=0
   else if(el.scrollTop>n*54||el.scrollTop+h<(n+1)*54)el.scrollTop=Math.max(0,n*54-h*.36)
   Y(el.scrollTop)
 },[view,keyword,id,h,match])
 const lo=Math.max(0,Math.floor(start/54)-3),hi=Math.min(match.length,Math.ceil((h+start)/54)+4)
 return <aside className="src-bin">
   <Tabs small value={view} onChange={tab} items={[[ 'assets','原片 '+p.media.length],['takes','选段 '+all.length]]}/>
   <div className="src-query"><Search size={14}/><input type="text" placeholder="名称、选段、标签" aria-label="筛选原片和选段" value={keyword} onChange={e=>Q(e.target.value)}/></div>
   <div className="src-files" ref={ref} onScroll={e=>Y(e.currentTarget.scrollTop)}>
    {!match.length?<Empty icon={Bookmark} title={view==='takes'?'尚未添加选段':'未找到素材'}>{view==='takes'?'在原片上标记入点、出点后点击“存选段”。':''}</Empty>:
    <div style={{height:match.length*54,position:'relative'}}>
     {match.slice(lo,hi).map(({a,cue,i},j)=><div key={a.id+'-'+i} style={{top:(lo+j)*54}} className={'src-take'+(a.id===id?' current':'')}>
       <button type="button" className="src-choice" title={cue?cue.name+' · '+a.name:a.name} onClick={()=>choose(a.id,cue)}>
        <span>{a.kind==='audio'?<AudioLines size={17}/>:info[a.hash]?.thumb?<img width={54} height={35} src={url(a,'thumb')} alt=""/>:a.kind==='video'?<Film size={17}/>:<Image size={17}/>}</span>
        <div><b className="ellipsis">{cue?.name||a.name}</b><small className="ellipsis">{a.offline||a.changed?'待重连':cue?tc(cue.start*sourceRate(a,active(p)),sourceRate(a,active(p)))+' · '+Number((cue.end-cue.start).toFixed(2))+'秒':(a.kind==='image'?'图片':clockTime(a.duration,true))+(a.selects?.length?' · '+a.selects.length+' 段':'')}</small></div>
       </button>
       {cue&&<Icon icon={Trash2} size={14} title={'移除选段 '+cue.name} onClick={()=>forget(a,i)}/>}
     </div>)}
    </div>}
   </div>
 </aside>
})
function srcLabel(a:Asset){
 return a.kind==='image'?a.w+'×'+a.h:a.kind==='audio'?Math.round(a.rate/100)/10+' kHz':a.w+'×'+a.h+' · '+Number(a.fps.toFixed(3))+(a.vfr?' VFR':' fps')
}
type BarProps={pts?:Table;a?:Asset;s:Sequence;pos:number;size:number;rate:number;edge:Edges;setPos:(q:number)=>void;setEdge:(q:Edges)=>void;on:boolean;focus:()=>void;target?:string}
function Bar({pts,a,s,pos,size,rate,edge,setPos,setEdge,focus,on,target}:BarProps){
 const parent=useRef<HTMLDivElement>(null),info=use('info')
 const {w}=useResize(parent)
 const [zoom,Z]=useState(1),[start,B]=useState(0)
 const total=Math.max(size,1),span=Math.max(1,total/zoom),base=clamp(start,0,Math.max(0,total-span))
 const left=edge.in??0,right=edge.out??total
 const fraction=(q:number)=>(q-base)*100/span,pc=(n:number)=>fraction(n)+'%'
 useEffect(()=>{if(zoom!==1&&(pos<base||pos>base+span))B(clamp(pos-span*.3,0,total-span))},[pos])
 const choose=(e:React.PointerEvent,side?:'in'|'out')=>{
   e.stopPropagation();focus()
   const r=parent.current!.getBoundingClientRect(),at=(e:React.PointerEvent|PointerEvent)=>clamp(Math.round((e.clientX-r.left)*span/r.width+base),0,total-1)
   const move=(ev:PointerEvent|React.PointerEvent)=>{
     const c=at(ev)
     if(side==='in'){const n=Math.min(right-1,c);setEdge({...edge,in:n});setPos(n)}
     else if(side==='out'){const n=Math.max(left+1,c+1);setEdge({...edge,out:n});setPos(n-1)}
     else setPos(c)
   }
   if(!side)move(e)
   drag(e,move,undefined,'ew-resize')
 }
 const stub=useMemo(()=>a?makeClip(a,0,rate,{len:total}):undefined,[a,total,rate])
 const tracks=s.tracks.filter(t=>t.clips.length||t.id===target)
 const selected=tracks.find(t=>t.id===target)
 const rows=[...new Set([selected,...tracks].filter(Boolean))].slice(0,5)
 const zoomBy=(mult:number,point=pos)=>{
   const next=clamp(zoom*mult,1,Math.max(1,total/20))
   Z(next);B(clamp(point-(point-base)*zoom/next,0,total-total/next))
 }
 return <div className="src-marking">
   <div className="src-bar" ref={parent} aria-label={a?'原片定位带':'节目定位带'} onPointerDown={e=>choose(e)} onWheel={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      zoomBy(e.deltaY<0?1.35:1/1.35,base+(e.clientX-r.left)/r.width*span)
   }} onDoubleClick={()=>{Z(1);B(0)}}>
     {a&&w>0&&<Strip a={a} c={stub!} info={info[a.hash]} fps={rate} width={w} totalW={w*zoom} start={base*w/span} h={41}/>}
     {!a&&<div className="src-trackmap">{rows.map(t=><div key={t!.id} className={t!.type+(t===selected?' target':'')}>{t!.clips.filter(c=>c.start<base+span&&end(c)>base).map(c=><b key={c.id} style={{left:pc(c.start),width:c.len*100/span+'%'}}/>)}</div>)}</div>}
     <div className="src-shade" style={{right:(100-fraction(left))+'%'}}/><div className="src-shade" style={{left:pc(right)}}/>
     <div className="src-span" style={{left:pc(left),width:100*(right-left)/span+'%'}}/>
     {edge.in!=null&&<i className="in" style={{left:pc(edge.in)}} onPointerDown={e=>choose(e,'in')}/>}
     {edge.out!=null&&<i className="out" style={{left:pc(edge.out)}} onPointerDown={e=>choose(e,'out')}/>}
     {!a&&s.marks.map(m=><b key={m.id} title={m.text} className="src-pin" style={{left:pc(m.frame)}}/>)}
     <span style={{left:pc(pos)}} className="src-playhead"/>
   </div>
   <div className="src-mark-times">
     <button title="前往入点" disabled={edge.in==null} onClick={()=>setPos(left)}>入 <b>{edge.in==null?'—':pts?milliseconds(pts[left]):tc(left,rate)}</b></button>
     <button title="前往出点" disabled={edge.out==null} onClick={()=>setPos(right-1)}>出 <b>{edge.out==null?'—':pts?milliseconds(pts[right-1]):tc(right-1,rate)}</b></button>
     <span className="grow"/><small>{a||edge.in!=null&&edge.out!=null?pts&&a?milliseconds(atIndex(pts,rate,a.duration,right)-pts[left]):tc(right-left,rate):'—'}</small>
     <button title="放大定位带" onClick={()=>zoomBy(2)}><Plus size={13}/></button>
     <button title="缩小定位带" disabled={zoom<=1} onClick={()=>zoomBy(.5)}><Minus size={13}/></button>
   </div>
 </div>
}
function Panel({name,label,desc,children,play,playing,step,point,mark,match,loop,toggle}:{
 name:string;label:string;desc:string;children:React.ReactNode;play:()=>void;playing:boolean;step:(n:number)=>void;point:(k:'in'|'out'|'clear')=>void;mark:BarProps;match:()=>void;loop:boolean;toggle:()=>void
}){
 const {on,focus,rate,size,setPos,pos}=mark
 return <div className={'src-deck'+(on?' ready':'')} onPointerDown={focus}>
   <div className="src-head"><strong>{name}</strong><span className="ellipsis grow" title={label}>{label}</span><small>{desc}</small></div>
   <div className="src-screen" onClick={play}>{children}</div>
   <Bar {...mark}/>
   <div className="src-keys">
    <NumberBox label={name+'帧号'} value={pos} min={0} max={size-1} digits={0} onChange={setPos}/>
    <time className="tc">{mark.pts?milliseconds(mark.pts[pos]):tc(pos,rate)}</time><span className="grow"/>
    <Icon size={14} icon={StepBack} title={name+'前一帧'} onClick={()=>step(-1)}/>
    <Icon size={16} icon={playing?Pause:Play} title={name+'播放'} active={playing} onClick={play}/>
    <Icon size={14} icon={StepForward} title={name+'后一帧'} onClick={()=>step(1)}/>
    <Icon size={14} icon={Repeat2} title={name+'循环'} active={loop} onClick={toggle}/>
    <span className="grow"/>
    <button title={name+'标入点 I'} onClick={()=>point('in')}>入</button><button title={name+'标出点 O'} onClick={()=>point('out')}>出</button>
    <Icon size={15} icon={X} title={name+'清除出入点  Alt X'} onClick={()=>point('clear')}/>
    <Icon size={15} icon={LocateFixed} title={name==='原片'?'在时间线中匹配  M':'在原片中匹配  M'} onClick={match}/>
   </div>
 </div>
}

import {timeIndex,atIndex,milliseconds,type Table} from '../core/pts'
type Side='src'|'prog'
function edgeAt(old:Edges,at:number,op:'in'|'out'|'clear'){
 if(op==='clear')return {}
 if(op==='in')return {in:at,out:old.out!=null&&old.out>at?old.out:undefined}
 return {out:at+1,in:old.in!=null&&old.in<=at?old.in:undefined}
}
const fromTime=(range:{start:number;end:number}|undefined,rate:number,total:number,pts?:Table):Edges=>range?{in:clamp(timeIndex(pts,rate,range.start),0,total-1),out:clamp(timeIndex(pts,rate,range.end-.000005)+1,1,total)}:{}
export function SourceDesk({id,time,track}:{id:string;time:number;track?:string}){
 const p=useProject()
 if(!p.media.length)return <Modal title="选剪台"><Empty title="请先导入素材"/></Modal>
 return <Desk id={id} time={time} track={track} p={p} key={p.active}/>
}
function Desk({id,time,track,p}:{id:string;time:number;track?:string;p:Project}){
 const s=active(p),snap=use('snap')!
 const [side,A]=useState<Side>('src'),[asset,Z]=useState(id),a=mediaBy(p,asset)||p.media[0]
 const [profile]=useState(()=>({loop:clock.repeat,cues:new Map<string,{f:number;edge:Edges}>()}))
 const [tables,I]=useState(()=>new Map<string,Table|null>()),pts=tables.get(a.hash)||undefined
 const info=use('info')[a.hash],sourceTime=duration(a),rate=sourceRate(a,s),total=pts?.length||Math.max(1,Math.ceil(sourceTime*rate-.0001))
 const video=useRef<HTMLVideoElement>(null),what=variant(a,info),file=url(a,what)
 const [view,B]=useState('assets'),[name,N]=useState(''),[note,D]=useState(''),[writing,L]=useState(false)
 const [f,F]=useState(()=>clamp(timeIndex(pts,rate,time),0,total-1)),[source,G]=useState<Edges>(()=>fromTime(state.sourceRange[a.id],rate,total))
 const [program,H]=useState<Edges>(()=>({in:s.in,out:s.out})),head=useFrame(),sp=useSpeed()
 const [srcLoop,R]=useState(false),[progLoop,J]=useState(false),[speed,P]=useState(0),[err,E]=useState(false)
 const [videoId,V]=useState(()=>s.tracks.find(t=>t.id===track&&t.type==='video')?.id||s.tracks.findLast(t=>t.type==='video'&&!t.locked)?.id||'')
 const [audioId,U]=useState(()=>s.tracks.find(t=>t.id===track&&t.type==='audio')?.id||s.tracks.find(t=>t.type==='audio'&&!t.locked)?.id||'')
 const [route,Q]=useState<Mux>(()=>suggestRoute(a)),[conform,C]=useState<Conform>('in')
 const [mode,M]=useState<Cut>('insert')
 const reverse=useRef(0),want=useRef(f),inProgress=useRef(false)
 const prevFile=useRef(file)
 const d=lengthOf(s),frames=Math.max(1,d+1,head+1,program.out||0,(program.in||0)+1)
 const s0=source.in??0,s1=source.out??total
 const at=(n:number)=>atIndex(pts,rate,sourceTime,n),cursor=at(f)
 const selectedTime=useRef(time)
 useEffect(()=>{
    if(!a.vfr||tables.has(a.hash)||a.offline||a.changed)return
    let live=true
    void call<Table|undefined>('source-pts',{id:a.id}).catch(()=>undefined).then(data=>{
       if(!live)return
       const table=new Map(tables)
       if(table.size>=3)table.delete(table.keys().next().value!)
       table.set(a.hash,data?.length?data:null)
       if(data?.length){
          const t=clamp(timeIndex(data,rate,selectedTime.current),0,data.length-1)
          stopSource()
          want.current=t;F(t);G(fromTime(state.sourceRange[a.id],rate,data.length,data))
       }
       I(table)
    })
    return ()=>{live=false}
 },[a.hash,a.offline,a.changed])
 const activeTrack=route==='sound'?audioId:videoId
 const chooseRef=useRef<BinProps['choose']>(null!),forgetRef=useRef<BinProps['forget']>(null!)
 const selectApi=useMemo(()=>({choose:((...args)=>chooseRef.current(...args)) as BinProps['choose'],forget:((...args)=>forgetRef.current(...args)) as BinProps['forget']}),[])
 const ranges={in:source.in!=null?at(source.in):undefined,out:source.out!=null?at(source.out):undefined}
 const spec:Transfer={source:a.id,mode,route,head,cursor,pick:ranges,program,conform,video:videoId,audio:audioId,label:name}
 const stopSource=()=>{
   cancelAnimationFrame(reverse.current);video.current?.pause();P(0)
 }
 const focus=(k:Side)=>{
   if(k==='src')clock.stop();else stopSource()
   A(k)
 }
 const choosePos=(t:number)=>{
    stopSource();focus('src')
    const x=clamp(Math.round(t),0,total-1)
    F(x);want.current=x;selectedTime.current=at(x)
    const v=video.current
    if(v?.readyState)v.currentTime=Math.min(at(x),sourceTime-.000001)
 }
 const seek=(n:number)=>{focus('prog');clock.seek(clamp(n,0,frames-1))}
 const srcMark=(e:Edges)=>{
   G(e);D('');N('')
   const f={...state.sourceRange}
   if(e.in===undefined&&e.out===undefined)delete f[a.id]
   else f[a.id]={start:at(e.in||0),end:at(e.out??total)}
   set({sourceRange:f})
 }
 const progMark=(e:Edges)=>{H(e);D('')}
 const point=(k:Side,cmd:'in'|'out'|'clear')=>{
    focus(k)
    if(k==='src')srcMark(edgeAt(source,speed>0&&video.current?Math.min(total-1,timeIndex(pts,rate,video.current.currentTime)):f,cmd))
    else progMark(edgeAt(program,clock.frame,cmd))
 }
 const play=(k:Side,next?:number)=>{
   focus(k)
   if(k==='prog'){
     unlockAudio()
     if(next){clock.play(next);return}
     clock.toggle();return
   }
   if(next===0||speed&&next==null){stopSource();return}
   if(a.offline||a.changed)return
   const n=next||1,v=video.current
   cancelAnimationFrame(reverse.current)
   const frame0=n<0?(f<=s0||f>=s1?s1-1:f):(f<s0||f>=s1-1?s0:f)
   want.current=frame0;F(frame0);selectedTime.current=at(frame0)
   if(n<0||!v){
     v?.pause()
     const t=performance.now()
     P(n)
     const tick=()=>{
        const stamp=at(frame0)+(performance.now()-t)*n/1000
        const raw=pts?(stamp<0?-1:timeIndex(pts,rate,stamp)):frame0+Math.trunc((performance.now()-t)*rate*n/1000)
        const frame=srcLoop?s0+((raw-s0)%(s1-s0)+(s1-s0))%(s1-s0):clamp(raw,s0,s1-1)
        if(frame!==want.current){F(frame);want.current=frame}
        if(frame!==raw&&!srcLoop){P(0);return}
        reverse.current=requestAnimationFrame(tick)
     }
     reverse.current=requestAnimationFrame(tick)
     return
   }
   v.playbackRate=n;v.currentTime=at(frame0)
   v.muted=state.mute;v.volume=state.volume
   P(n)
   void v.play().catch(e=>{if(e.name!=='AbortError'){E(true);P(0)}})
 }
 useEffect(()=>{
   if(speed<=0||!video.current)return
   const v=video.current
   let id=0,ended=false
   const tick=()=>{
     let q=timeIndex(pts,rate,v.currentTime);selectedTime.current=v.currentTime
     if((q>=s1&&v.readyState)||v.ended){
       if(srcLoop){
         v.currentTime=at(s0);q=s0
         if(v.paused)void v.play().catch(()=>P(0))
       }else{q=s1-1;ended=true;v.pause();P(0)}
     }
     q=clamp(q,0,total-1)
     if(q!==want.current){want.current=q;F(q)}
     if(!ended)id=requestAnimationFrame(tick)
   }
   id=requestAnimationFrame(tick)
   return ()=>cancelAnimationFrame(id)
 },[speed,srcLoop,s0,s1,rate,file])
 useLayoutEffect(()=>{
  if(prevFile.current!==file){prevFile.current=file;E(false);stopSource()}
  clock.paint()
 },[file])
 useLayoutEffect(()=>{
   clock.setSequence({...s,in:program.in,out:program.out});clock.repeat=progLoop
 },[s,program,progLoop])
 useLayoutEffect(()=>()=>{
   clock.stop();clock.repeat=profile.loop;cancelAnimationFrame(reverse.current)
   if(state.snap){clock.setSequence(getS());document.dispatchEvent(new CustomEvent('frame-show',{detail:clock.frame}))}
 },[])
 const choose=(id:string,cue?:Take,exact?:number)=>{
   const next=mediaBy(p,id)
   if(!next)return
   focus('src');stopSource()
   profile.cues.set(a.id,{edge:source,f})
   const other=tables.get(next.hash)||undefined
   const saved=profile.cues.get(id),hz=sourceRate(next,s),n=other?.length||Math.max(1,Math.ceil(duration(next)*hz-.0001))
   const range=cue?fromTime(cue,hz,n,other):other||!next.vfr?saved?.edge??fromTime(state.sourceRange[id],hz,n,other):fromTime(state.sourceRange[id],hz,n)
   const t=clamp(exact!=null?timeIndex(other,hz,exact):cue?range.in||0:other||!next.vfr?saved?.f??range.in??0:range.in??0,0,n-1)
   selectedTime.current=exact??cue?.start??atIndex(other,hz,duration(next),t)
   Z(id);G(range);N(cue?.name||'');D('');F(t);want.current=t
   Q(suggestRoute(next,next.kind==='video'&&next.audio&&a.audio&&a.kind==='video'?route:undefined))
   if(id===a.id&&video.current?.readyState)video.current.currentTime=atIndex(other,hz,duration(next),t)
   set({assets:[id],...(cue?{sourceRange:{...state.sourceRange,[id]:{start:cue.start,end:cue.end}}}:{})})
 }
 const remember=async()=>{
    if(writing||inProgress.current)return
    const start=at(s0),stop=at(s1)
    if(stop<=start)return
    const saved=a.selects||[],index=saved.findIndex(x=>Math.abs(x.start-start)<.0001&&Math.abs(x.end-stop)<.0001)
    const take={name:name.trim()||a.name.replace(/\.[^.]+$/,'').slice(0,120)+' · '+tc(s0,rate),start,end:stop}
    const items=index<0?[...saved,take]:saved.map((x,i)=>i===index?take:x)
    L(true);inProgress.current=true
    try{
      if(await edit('保存素材选段',{op:'selects',id:a.id,items})){N(take.name);D('选段已保存到工程');B('takes')}
    }finally{L(false);inProgress.current=false}
 }
 const forget=async(v:Asset,i:number)=>{
   if(!writing&&v.selects)await edit('移除选段',{op:'selects',id:v.id,items:v.selects.filter((_,j)=>j!==i)})
 }
 chooseRef.current=choose;forgetRef.current=forget
 const match=(k:Side)=>{
   if(k==='prog'){
     const found=visible(p,clock.frame,activeTrack)||visible(p,clock.frame)
     if(!found){D('播放头下没有已使用的素材。');return}
     choose(found.asset.id,undefined,found.t);D('已匹配原片 · '+found.track.name)
   }else{
     const list=matches(p,a,cursor,at(f+1))
     if(!list.length){D('这个原片位置还没有用在当前时间线上。');return}
     const hit=list.findIndex(item=>item.frame>clock.frame)
     const index=hit>=0?hit:0
     const item=list[index]
     seek(item.frame)
     if(item.track.type==='video')V(item.track.id);else U(item.track.id)
     set({focus:[item.clip.id]});D('时间线匹配 '+(index+1)+' / '+list.length+' · '+item.track.name)
   }
 }
 const commit=async(cut:Cut)=>{
   if(writing||inProgress.current)return
   M(cut);stopSource();clock.stop()
   inProgress.current=true;L(true)
   try{
     const q=transfer(p,{...spec,mode:cut})
     const ok=await edit(cuts[cut]+' · '+a.name,q.ops)
     if(!ok)return
     if(cut!=='append'&&!q.targetId)H({})
     const at=q.targetId?spec.head:q.stop
     A('prog');gotoFrame(at,q.targetId?[q.targetId]:ok.ids.filter(Boolean))
     D('已'+cuts[cut]+' '+q.len+' 帧 · '+q.main.name+' · '+tc(q.start,s.fps))
   }catch(e){fail(e)}
   finally{L(false);inProgress.current=false}
 }
 const history=async(way:'undo'|'redo')=>{
    if(writing)return
    stopSource();clock.stop()
    const back=way==='undo'
    if(!(back?snap.undo:snap.redo))return
    await restore(way);D(back?'已撤销上次编辑':'已恢复编辑')
 }
 const step=(k:Side,n:number)=>k==='src'?choosePos(f+n):seek(head+n)
 useEffect(()=>{
   const handle=(e:KeyboardEvent)=>{
    if(e.isComposing||e.defaultPrevented||(e.target as HTMLElement)?.closest('input,select,textarea'))return
    const key=e.key.toLowerCase(),active=side==='src'?speed:sp
    if(e.ctrlKey){
      if(key==='z'||key==='y')void history(key==='y'||e.shiftKey?'redo':'undo')
      else return
    }else if(key===' '||key==='k'||key==='j'||key==='l'){
       if(key==='k'){stopSource();clock.stop()}
       else play(side,key===' '?undefined:key==='j'?(active<0?Math.max(-4,active*2):-1):(active>0?Math.min(4,active*2):1))
    }else if(key==='i'||key==='o'||e.altKey&&key==='x')point(side,key==='i'?'in':key==='o'?'out':'clear')
    else if(key==='arrowleft'||key==='arrowright')step(side,(key==='arrowleft'?-1:1)*(e.shiftKey?10:1))
    else if(key==='home'||key==='end'){
      if(side==='src')choosePos(key==='home'?s0:s1-1)
      else seek(key==='home'?program.in||0:Math.max(0,(program.out??d)-1))
    }
    else if(key==='m')match(side)
    else if(key==='q')focus(side==='src'?'prog':'src')
    else if(key==='b'&&!e.repeat)void remember()
    else if((key===','||key==='.'||key==='e'||key==='enter')&&!e.repeat)void commit(key===','?'insert':key==='.'?'overwrite':key==='e'?'append':mode)
    else return
    e.preventDefault()
   }
   window.addEventListener('keydown',handle)
   return ()=>window.removeEventListener('keydown',handle)
 })
 const planned=useMemo(()=>{
   try{const c=transfer(p,spec)
     const notes=mode==='insert'?'后移未锁定轨道':mode==='overwrite'?'涉及 '+c.overlaps+' 个原片段':c.targetId?'保留片段时长与效果':'时间线末尾'
     return {label:tc(c.start,s.fps)+' → '+tc(c.stop-1,s.fps)+' · '+c.len+' 帧'+(c.speed!==1?' · '+Number(c.speed.toFixed(4))+' 倍':'')+' · '+notes,issue:false}
   }catch(e){return {label:(e as Error).message,issue:true}}
 },[p,asset,mode,route,pts,speed||sp&&side==='prog'?0:head,source,program,conform,videoId,audioId,mode==='sync'?cursor:0])
 const target=(kind:'video'|'audio')=>{
    const rows=s.tracks.filter(t=>t.type===kind),value=kind==='video'?videoId:audioId
    const title=kind==='video'?'视频轨':'音频轨'
    return <label>{title}<Select label={'目标'+title} value={value} onChange={kind==='video'?V:U} items={[...rows.some(t=>t.id===value)?[]:[['','请选择']] as [string,string][],...rows.map(t=>[t.id,t.name+(t.locked?' · 已锁':'')] as [string,string])]}/></label>
 }
 const showTransport=route==='sound'||route==='split'
 const status=speed||sp?'播放中 · K 停止':planned.label
 const showPicture=a.kind!=='audio'
 return <Modal wide="source-desk" title="选剪台" heading={<>
    <small className="src-help">Q 切换监看　I / O 标记　Alt X 清除　M 匹配帧　B 存选段</small>
    <Icon icon={Undo2} title="撤销剪辑  Ctrl Z" disabled={!snap.undo||writing} onClick={()=>history('undo')}/>
    <Icon icon={Redo2} title="重做剪辑  Ctrl Y" disabled={!snap.redo||writing} onClick={()=>history('redo')}/>
   </>} onCancel={()=>{if(!writing)close()}} footer={<>
    <small className="src-message ellipsis">{note||'剪辑会直接写入当前工程，可撤销。标记的出点包含所在帧。'}</small><span className="grow"/>
    <Button icon={CopyPlus} title="插入  ," disabled={writing} onClick={()=>commit('insert')}>插入</Button>
    <Button icon={ArrowDownFromLine} title="覆盖  ." disabled={writing} onClick={()=>commit('overwrite')}>覆盖</Button>
    <Button icon={ArrowDownToLine} title="追加  E" disabled={writing} onClick={()=>commit('append')}>追加</Button>
    <Button className="primary" onClick={close} disabled={writing}>完成</Button>
   </>}>
    <div className="src-layout">
     <Browse p={p} id={a.id} {...selectApi} view={view} tab={B}/>
     <div className="src-center">
       <div className="src-pair">
        <Panel name="原片" label={a.name} desc={a.vfr?(pts?pts.length+' 帧 · 显示时间戳':tables.has(a.hash)?'VFR · 估算帧位':'索引中…'):srcLabel(a)} play={()=>play('src')} playing={!!speed} step={n=>step('src',n)} point={k=>point('src',k)} loop={srcLoop} toggle={()=>R(!srcLoop)} match={()=>match('src')} mark={{pts,a,s,pos:f,size:total,rate,edge:source,setPos:choosePos,setEdge:srcMark,on:side==='src',focus:()=>focus('src')}}>
         {a.kind!=='image'&&<video key={file} width={768} height={432} crossOrigin="anonymous" playsInline preload="auto" ref={video} src={file} onLoadedMetadata={e=>{e.currentTarget.currentTime=at(want.current)}} onError={()=>{E(true);P(0)}} style={{visibility:speed>0&&showPicture?'visible':'hidden'}}/>}
         {!showPicture?<div className="src-audio"><AudioLines size={39}/><span>{a.name}</span></div>:speed<=0&&<SourceFrame key={a.id} a={a} time={cursor}/>}
         {err&&<button className="src-retry" onClick={e=>{e.stopPropagation();void run('proxy',{ids:[a.id]})}}>{info?.busy||'创建播放代理'}</button>}
        </Panel>
        <Panel name="节目" label={s.name} desc={s.w+'×'+s.h+' · '+Number(s.fps.toFixed(3))+' fps'} play={()=>play('prog')} playing={!!sp} step={n=>step('prog',n)} point={k=>point('prog',k)} loop={progLoop} toggle={()=>J(!progLoop)} match={()=>match('prog')} mark={{s,pos:head,size:frames,rate:s.fps,edge:program,setPos:seek,setEdge:progMark,on:side==='prog',focus:()=>focus('prog'),target:activeTrack}}>
          <Program s={s}/>
          {head>=d&&<small>{d?'时间线末尾':'时间线为空'}</small>}
        </Panel>
       </div>
       <div className="src-note row"><Bookmark size={15}/>
         <input type="text" aria-label="选段名称" value={name} onChange={e=>N(e.target.value)} placeholder="给原片选段命名，可在工程中反复使用" maxLength={150} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.currentTarget.blur();void remember()}}}/>
         <Button icon={BookmarkPlus} title="存选段  B" onClick={remember} disabled={writing}>存选段</Button><span className="grow"/>
         <span className="small">送入</span>
         <Tabs small items={(Object.entries(routes) as [Mux,string][]).filter(([k])=>k==='picture'?showPicture:k==='sound'?a.audio:showPicture&&a.audio)} value={route} onChange={Q}/>
       </div>
       <div className="src-editline">
        {route!=='sound'&&target('video')}{showTransport&&target('audio')}
        <label>适配<Select label="出入点适配" items={Object.entries(conformNames)} value={conform} onChange={x=>C(x as Conform)}/></label>
        <span className="grow"/>
        <label>编辑<Select label="选剪方式" value={mode} onChange={x=>M(x as Cut)} items={Object.entries(cuts)}/></label>
        <Button className="src-exec" icon={mode==='sync'?ArrowLeftRight:mode==='replace'?Replace:Scissors} onClick={()=>commit(mode)} disabled={writing||planned.issue}>执行{cuts[mode]}</Button>
       </div>
       <div className={'src-result'+(planned.issue?' issue':'')}>{status}</div>
     </div>
    </div>
 </Modal>
}
