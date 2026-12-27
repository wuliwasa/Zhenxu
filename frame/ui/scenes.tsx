import React,{useState,useMemo,useEffect,useLayoutEffect,useRef} from 'react'
import {ChevronUp,ChevronDown,ArrowLeft,ArrowRight,RotateCcw,Check,Plus,ScanLine,LoaderCircle,SplitSquareVertical,Flag,Bookmark,Square} from 'lucide-react'
import {active,end,frameAt,tc,mediaBy,findClip,clamp,type Asset} from '../core/model'
import {sceneNames,scenePoints,defaultPolicy,type ScenePoint,type SceneIndex,type SceneAction} from '../core/scenes'
import {milliseconds} from '../core/pts'
import {use,useProject,call,run,set,fail,close,toast,running,clipName} from './store'
import {Button,Icon,Modal,Footer,Tabs,NumberBox,Switch,drag,useResize} from './common'
import {SourceFrame} from './frame-view'
import {clock} from './clock'
import './scenes.css'
type Cut=ScenePoint&{origin:number;disabled?:boolean}
function Edges({rows,at,pick,mute}:{rows:Cut[];at:number;pick:(f:number)=>void;mute:(x:Cut)=>void}){
 const list=useRef<HTMLDivElement>(null)
 const {h}=useResize(list)
 const [y,Y]=useState(0)
 const first=Math.max(0,Math.floor(y/35)-3)
 const view=rows.slice(first,first+Math.ceil(h/35)+7)
 useLayoutEffect(()=>{
   const sel=rows.findIndex(x=>x.f===at)
   const el=list.current
   if(!el||sel<0)return
   if(sel*35<el.scrollTop)el.scrollTop=sel*35
   else if((sel+1)*35>el.scrollTop+el.clientHeight)el.scrollTop=(sel+1)*35-el.clientHeight
 },[rows,at])
 return <div ref={list} className="sc-list" onScroll={e=>Y(e.currentTarget.scrollTop)}>
  {!rows.length&&<p className="subtle">当前条件下没有切点。可以提高灵敏度、缩短间隔或手动添加。</p>}
  <div style={{height:35*rows.length}}>
   {view.map((r,i)=><div key={r.origin} className={'sc-line'+(r.f===at?' chosen':'')+(r.disabled?' muted':'')} style={{top:(i+first)*35}}>
    <button className="sc-mute" title={r.disabled?'保留此切点':'忽略此切点'} aria-pressed={!r.disabled} onClick={()=>mute(r)}>{!r.disabled&&<Check size={13}/>}</button>
    <button className="sc-pick" onClick={()=>pick(r.f)}>
     <small>{String(first+i+1).padStart(2,'0')}</small>
     <time title="原片时间">{milliseconds(r.sec)}</time>
     <span>{r.kind==='fade'?'淡黑':sceneNames[r.kind]}</span>
     <span title="候选强度">{r.kind==='manual'?'–':Math.round(100*r.score)+'%'}</span>
    </button>
   </div>)}
  </div>
 </div>
}
function Film({a,times,fps,frame}:{a:Asset;times:number[];fps:number;frame:number}){
 return <div className="sc-pair">{times.map((t,i)=><section key={i}>
  <SourceFrame a={a} time={t}/><small>{i?'后镜首帧':'前镜末帧'}</small><time>{tc(frame+i-1,fps)}</time>
 </section>)}</div>
}
function Plot({rows,at,first,length,select}:{rows:Cut[];at:number;first:number;length:number;select:(f:number)=>void}){
 const box=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null)
 const {w,h}=useResize(box)
 useLayoutEffect(()=>{
   const cv=canvas.current
   if(!cv||!w||!h)return
   const k=devicePixelRatio
   cv.width=w*k;cv.height=h*k
   const g=cv.getContext('2d')!
   g.scale(k,k)
   g.fillStyle='#293034'
   for(let i=1;i<30;i++)g.fillRect(i*w/30,i%5===0?h*.65:h*.86,1,h)
   for(const x of rows){
     g.fillStyle=x.disabled?'#49535b':x.kind==='cut'?'#64dbb6':x.kind==='manual'?'#f0f3f4':'#9daaff'
     const b=Math.max(5,x.score*h*.83)
     g.fillRect((x.f-first)*w/length-1,h-b,2,b)
   }
 },[rows,first,length,w,h])
 const down=(e:React.PointerEvent)=>{
   const r=e.currentTarget.getBoundingClientRect()
   const here=(v:{clientX:number;altKey:boolean})=>{
      const p=first+(v.clientX-r.left)*length/r.width
      const f=rows.reduce((best,x)=>Math.abs(p-x.f)<Math.abs(p-best)?x.f:best,Infinity)
      select(!v.altKey&&Math.abs(f-p)*r.width/length<7?f:Math.round(p))
   }
   here(e);drag(e,here)
 }
 return <div className="sc-plot" ref={box} title="拖动查看 · Alt 不吸附" onPointerDown={down}><canvas ref={canvas}/><i style={{left:100*(at-first)/length+'%'}}/></div>
}
export function SceneEditor({id}:{id:string}){
 const live=useProject(),[p]=useState(live),s=active(p),c=findClip(s,id)!.c,a=mediaBy(p,c.asset)!
 const stale=live.id!==p.id||live.revision!==p.revision||live.active!==s.id
 const [key,J]=useState(''),[idx,I]=useState<SceneIndex>(),[busy,W]=useState(false),[error,E]=useState('')
 const [sensitivity,S]=useState(defaultPolicy.sensitivity),[gap,G]=useState(Math.max(1,Math.round(defaultPolicy.minimum*s.fps))),[gradual,H]=useState(true)
 const [mode,M]=useState<SceneAction>('split'),[sound,B]=useState(true)
 const [at,A]=useState(clamp(clock.frame,c.start+1,end(c)-1))
 const [changes,D]=useState(new Map<number,Cut>())
 const task=use('tasks').find(t=>t.id===key)
 const pending=!!key&&(!task||running(task))
 const serial=useRef(-1),ref=useRef(''),alive=useRef(true)
 const seek=(f:number)=>A(clamp(f,c.start+1,end(c)-1))
 const start=async()=>{
   if(stale||busy||pending)return
   W(true);E('')
   try{
     const k=await call<string>('scenes',{id,revision:p.revision,sequence:s.id})
     if(!alive.current)void run('task',{id:k,action:'cancel'})
     else J(k)
   }catch(e){if(alive.current)E((e as Error).message)}finally{if(alive.current)W(false)}
 }
 useLayoutEffect(()=>{ref.current=pending?key:''},[pending,key])
 useEffect(()=>{
   alive.current=true
   void start()
   return ()=>{alive.current=false;if(ref.current)void run('task',{id:ref.current,action:'cancel'})}
 },[])
 useEffect(()=>{
   if(task?.state!=='done'||stale)return
   let live=true
   W(true)
   call<SceneIndex>('scene-points',{id,key:task.result.key}).then(data=>{
      if(!live)return
      I(data)
      const first=scenePoints(data,c,s.fps,{sensitivity,minimum:gap/s.fps,gradual})[0]
      if(first)seek(first.f)
   }).catch(e=>{if(live)E((e as Error).message)}).finally(()=>{if(live){W(false);J('')}})
   return ()=>{live=false}
 },[key,task?.state,stale])
 const rows=useMemo(()=>{
   const base=idx?scenePoints(idx,c,s.fps,{sensitivity,minimum:gap/s.fps,gradual}):[]
   const saved=new Map<number,Cut>()
   for(const x of base)if(!changes.has(x.f))saved.set(x.f,{...x,origin:x.f})
   for(const x of changes.values())saved.set(x.f,x)
   return Array.from(saved.values()).sort((a,b)=>a.f-b.f)
 },[idx,sensitivity,gap,gradual,changes])
 const picked=rows.filter(x=>!x.disabled),which=rows.find(x=>x.f===at)
 const jump=(dir:number)=>{const q=dir>0?rows.find(x=>x.f>at)||rows[0]:rows.findLast(x=>x.f<at)||rows.at(-1);if(q)seek(q.f)}
 const toggle=(q:Cut)=>D(old=>new Map(old).set(q.origin,{...q,disabled:!q.disabled}))
 const adjust=(step:number)=>{
   const f=clamp(at+step,c.start+1,end(c)-1)
   if(which&&f===at)return
   if(which&&rows.some(x=>x.f===f))return
   if(which||!step){
     const sec=frameAt(c,f,s.fps),origin=which?.origin??(serial.current--)
     const q:Cut={origin,n:-1,f,sec,from:sec,to:sec,score:1,kind:'manual'}
     D(old=>new Map(old).set(origin,q))
   }
   seek(f)
 }
 const change=()=>which?toggle(which):adjust(0)
 const restore=()=>{D(new Map());S(defaultPolicy.sensitivity);G(Math.max(1,Math.round(defaultPolicy.minimum*s.fps)));H(true)}
 const showError=stale?'工程发生变化，请重新打开镜头检测':error||((task?.state==='error'||task?.state==='cancelled')?task.detail:'')
 const apply=async()=>{
   if(stale||!picked.length||busy||pending||!idx)return
   W(true)
   try{
     await call('commit-scenes',{id:p.id,clip:id,revision:p.revision,sequence:s.id,mode,rows:picked,protect:sound})
     close()
     if(mode==='select')toast('已保存原片选段，在选剪台中查看。',false,undefined)
     else {set({focus:mode==='split'?[]:[id]});clock.seek(at);toast(mode==='mark'?'已标出 '+picked.length+' 处镜头边界':'已拆分为 '+(picked.length+1)+' 个片段，可撤销')}
   }catch(e){W(false);fail(e)}
 }
 useEffect(()=>{
    const press=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||(e.target as HTMLElement)?.closest('input,select,textarea'))return
      if(e.key==='ArrowLeft'||e.key==='ArrowRight')adjust((e.key==='ArrowLeft'?-1:1)*(e.shiftKey?5:1))
      else if(e.key==='ArrowUp'||e.key==='ArrowDown')jump(e.key==='ArrowUp'?-1:1)
      else if(e.key===' '&&idx)change()
      else if(e.ctrlKey&&e.key==='Enter')void apply()
      else return
      e.preventDefault();e.stopPropagation()
    }
    window.addEventListener('keydown',press,true)
    return ()=>window.removeEventListener('keydown',press,true)
 })
 const soundOn=!!a.audio&&!c.muted&&!findClip(s,id)!.track.muted
 return <Modal title="镜头检测" wide="sc-modal" heading={<span className="sc-title ellipsis">{clipName(c)}</span>} footer={<Footer ok={mode==='mark'?'保存标记':mode==='select'?'保存选段':'拆分镜头'} onOK={apply} disabled={!idx||!picked.length||stale||picked.length>4999} busy={busy||pending} left={<>
  <Tabs small value={mode} onChange={M} items={[[ 'split','拆成片段',SplitSquareVertical],['mark','只做标记',Flag],['select','原片选段',Bookmark]]}/>
  {mode==='split'&&soundOn?<Switch checked={sound} onChange={B} title="原声以连续片段保存在独立音轨上">保持原声连续</Switch>:<small>{mode==='select'?'按 F2 在选剪台中查看':mode==='mark'?'保留现有片段和轨道':'保留时间线长度'}</small>}
 </>}/>}>
 <div className="sc-form row">
  <span>灵敏度</span><input type="range" aria-label="调整灵敏度" value={sensitivity} onChange={e=>S(e.currentTarget.valueAsNumber)} min={0} max={100}/>
  <NumberBox label="灵敏度" value={sensitivity} min={0} max={100} onChange={v=>S(Math.round(v))}/>
  <span>最短镜头</span><NumberBox label="最短镜头" unit="帧" value={gap} min={1} max={Math.max(2,Math.round(s.fps*120))} onChange={v=>G(Math.round(v))}/>
  <Switch checked={gradual} onChange={H}>包含叠化和淡黑</Switch>
  <span className="grow"/>
  <Icon icon={RotateCcw} title="恢复检测结果" onClick={restore}/>
  <span className="subtle">{idx?'已检测 '+idx.frames.toLocaleString()+' 帧':'本机逐帧分析'}</span>
 </div>
 <div className="sc-grid">
   <div className="sc-main">
     <Film a={a} times={[frameAt(c,at-1,s.fps),frameAt(c,at,s.fps)]} frame={at} fps={s.fps}/>
     <div className="sc-bar row">
       <Icon title="上一切点" disabled={!rows.length} onClick={()=>jump(-1)} icon={ChevronUp}/>
       <Icon title="下一切点" disabled={!rows.length} onClick={()=>jump(1)} icon={ChevronDown}/>
       <i/>
       <Icon title="切点向前一帧" onClick={()=>adjust(-1)} icon={ArrowLeft}/>
       <Icon title="切点向后一帧" onClick={()=>adjust(1)} icon={ArrowRight}/>
       <NumberBox label="定位帧" unit="帧" value={at} min={c.start+1} max={end(c)-1} onChange={v=>seek(Math.round(v))}/>
       <span className="grow"/>
       {which&&<small>{which.kind==='manual'?'已手动定位':which.kind==='fade'?'淡黑':sceneNames[which.kind]}</small>}
       <Button icon={which?Check:Plus} className="smol" disabled={!idx} onClick={change}>{!which?'增加切点':which.disabled?'保留切点':'忽略切点'}</Button>
     </div>
     <Plot rows={rows} at={at} first={c.start} length={c.len} select={seek}/>
   </div>
   <div className="sc-points">
      <div className="between"><strong>切点 · {picked.length} / {rows.length}</strong>
       <button className="link" disabled={!rows.length} onClick={()=>D(prev=>{
         const copy=new Map(prev)
         for(const r of rows)copy.set(r.origin,{...r,disabled:!!picked.length})
         return copy
       })}>{picked.length?'全部忽略':'全部保留'}</button>
      </div>
      {idx?<Edges rows={rows} at={at} pick={seek} mute={toggle}/>:<div className="sc-progress">
        {pending||busy?<><LoaderCircle className="spin" size={26}/><span>{task?.detail||'正在读取视频'}</span><progress value={task?.progress||0} max={1}/>{pending&&<Button icon={Square} onClick={()=>run('task',{id:key,action:'cancel'})}>停止</Button>}</>:<Button icon={ScanLine} onClick={start} disabled={stale}>重新分析</Button>}
      </div>}
   </div>
 </div>
 <div className="sc-tip between">{showError?<span className="amber">{showError}</span>:<>
 <span>原片相邻采样 · 上下键换切点 · 左右键微调 · 空格切换保留</span>
 <span className={picked.length>4999?'amber':''}>{picked.length>4999?'请减少至 4999 个切点以内':mode==='mark'?'添加 '+picked.length+' 个标记':'保留 '+(picked.length+1)+' 段画面'}</span>
 </>}</div>
 </Modal>
}
