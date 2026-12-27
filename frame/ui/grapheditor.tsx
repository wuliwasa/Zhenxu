import React,{useEffect,useLayoutEffect,useRef,useState,useMemo} from 'react'
import {ArrowLeft,ArrowRight,SkipBack,SkipForward,Play,Pause,Undo2,Redo2,Copy,ClipboardPaste,FlipHorizontal,Trash2,LocateFixed,Plus,Diamond,ChartSpline,Scan,Move,Minus,Eye,EyeOff,GripVertical,RotateCcw,Route} from 'lucide-react'
import {type Clip,type Key,type Project,active,findClip,end,mediaBy,clamp,tc} from '../core/model'
import {props,type Axis,type Arc,limit,bounds,value,derivative} from '../core/curve-math'
import {type Knot,type Lanes,axes,idx,pack,unpack,sample,controls,put,moveKnots,reverseKnots,shapeNames,shape} from '../core/spline'
import {useProject,state,set,setDraft,popup,call,fail,close,toast,getS,clipName} from './store'
import {clock,useFrame,useSpeed} from './clock'
import {Button,Icon,Modal,Footer,NumberBox,Select,Tabs,useResize,drag} from './common'
import {mirrorOutput} from './compositor'
import './grapheditor.css'

export function openGraph(id?:string,axis?:Axis){
 const q=state.snap&&(id||state.focus.length===1)&&findClip(getS(),id||state.focus[0])
 if(!q||q.track.locked||q.c.locked){toast(q?'请先解锁片段和所在轨道。':'请在时间线上单选一个片段。');return}
 set({source:undefined});popup('graph',{id:q.c.id,axis})
}
type Data={lanes:Lanes;rest:Record<Axis,number>}
type Span={from:number;to:number}
type Range={lo:number;hi:number}
type Options={axis:Axis;data:Data;clip:Clip;fs:number[];choose:(fs:number[])=>void;seek:(f:number)=>void;temp:(v:Data)=>void;save:(v:Data)=>void;current:number}
function dialogRange(d:Data,k:Axis){
 const l=d.lanes[k],values:number[]=l.length?[]:[d.rest[k]]
 for(let i=0;i<l.length;i++){
   const p=l[i],q=l[i+1]
   values.push(p.v)
   const w=q&&controls(k,p,q)
   if(w&&w!=='hold')values.push(p.v+w[0],q.v+w[1])
 }
 const a=Math.min(...values),b=Math.max(...values),m=Math.max(({x:.45,y:.45,rotation:60,scale:.55,db:24,opacity:.95})[k],(b-a)*1.32)
 return {lo:(a+b-m)/2,hi:(a+b+m)/2}
}
function update(d:Data,k:Axis,l:Knot[]):Data{
 return {...d,lanes:{...d.lanes,[k]:l}}
}
function withPoint(d:Data,k:Axis,f:number,v?:number){
 return update(d,k,put(d.lanes[k],k,f,v??sample(d.lanes[k],k,f,d.rest[k])))
}
function pairPath(d:Data){
 const F=[...new Set([...d.lanes.x,...d.lanes.y].map(a=>a.f))].sort((a,b)=>a-b)
 let l=d
 for(const k of ['x','y'] as const)for(const f of F)if(l.lanes[k][idx(l.lanes[k],f)]?.f!==f)l=withPoint(l,k,f)
 return l
}
function dragHandle(pts:Knot[],k:Axis,i:number,n:0|1,v:number,sync:boolean){
 const next=pts.slice(),a=pts[i],b=pts[i+1],h=controls(k,a,b)
 const arc:Arc=h==='hold'?[0,0]:[...h]
 const z=n?b:a
 arc[n]=limit(k,v)-z.v
 next[i]={...a,arc}
 const j=n?i+1:i-1
 if(sync&&pts[j]&&pts[j+1]){
   const u=pts[j],w=pts[j+1],c=controls(k,u,w)
   if(c!=='hold'){
     c[n?0:1]=limit(k,z.v-arc[n]*(w.f-u.f)/(b.f-a.f))-z.v
     next[j]={...u,arc:c}
   }
 }
 return next
}
function Surface({opt,show,expanded}:{opt:Options;show:boolean;expanded:boolean}){
 const {axis:k,data:d,seek,choose,current:f,fs}=opt
 const s=getS(),cv=useRef<HTMLCanvasElement>(null),parent=useRef<HTMLDivElement>(null)
 const box=useResize(parent)
 const ratio=Math.min(box.w/s.w,box.h/s.h)
 const w=Math.max(1,s.w*ratio),h=Math.max(1,s.h*ratio)
 useLayoutEffect(()=>mirrorOutput(src=>{
   const dst=cv.current
   if(!dst)return
   const r=Math.min(1,1220/src.width,680/src.height),a=Math.round(src.width*r),b=Math.round(src.height*r)
   if(dst.width!==a||dst.height!==b){dst.width=a;dst.height=b}
   dst.getContext('2d')!.drawImage(src,0,0,a,b)
 }),[])
 const p=useMemo(()=>show?pairPath(d):d,[d,show]),X=p.lanes.x,Y=p.lanes.y
 const at=(a:'x'|'y',t:number)=>sample(p.lanes[a],a,t,d.rest[a])*(a==='x'?w:h)
 const down=(e:React.PointerEvent,t:number,n?:0|1,i?:number)=>{
   e.stopPropagation()
   const svg=(e.target as SVGElement).closest('svg')!.getBoundingClientRect()
   const startX=at('x',t),startY=at('y',t)
   let last=d
   if(n==null){seek(t);choose([t])}
   else clock.stop()
   drag(e,ev=>{
     const x=ev.clientX-e.clientX,y=ev.clientY-e.clientY
     if(!x&&!y)return
     const change=(a:'x'|'y',v:number,b:number)=>{
       if(n!=null&&i!=null)return dragHandle(p.lanes[a],a,i,n,v,ev.shiftKey)
       return put(p.lanes[a],a,t,b)
     }
     const tx=(startX+(ev.shiftKey&&Math.abs(y)>Math.abs(x)?0:x))/w
     const ty=(startY+(ev.shiftKey&&Math.abs(y)<=Math.abs(x)?0:y))/h
     last=update(update(d,'x',change('x',(ev.clientX-svg.left)/w,tx)),'y',change('y',(ev.clientY-svg.top)/h,ty))
     opt.temp(last)
   },(_,cancel)=>cancel?opt.temp(d):opt.save(last),'move')
 }
 return <div className="gc-mirror" ref={parent}>
  <div style={{width:w,height:h,position:'relative'}}>
   <canvas width={s.w} height={s.h} ref={cv}/>
   {show&&<svg aria-label="画布运动路径" width={w} height={h} className="gc-spatial" onDoubleClick={e=>{
     const r=e.currentTarget.getBoundingClientRect()
     opt.save(withPoint(withPoint(p,'x',f,(e.clientX-r.left)/r.width),'y',f,(e.clientY-r.top)/r.height))
     choose([f])
   }}>
    {X.map((a,i)=>{
      const b=X[i+1],y=Y[i],q=Y[i+1]
      if(!b)return null
      const ea=controls('x',a,b),eb=controls('y',y,q)
      const u=ea==='hold'?[0,a.v-b.v]:ea,v=eb==='hold'?[0,y.v-q.v]:eb
      const ax=a.v*w,ay=y.v*h,bx=b.v*w,by=q.v*h,p1=(a.v+u[0])*w,p2=(b.v+u[1])*w,q1=(y.v+v[0])*h,q2=(q.v+v[1])*h
      const selected=fs.includes(a.f)||fs.includes(b.f)||f>=a.f&&f<b.f
      const path=`M${ax} ${ay} C${p1} ${q1} ${p2} ${q2} ${ea==='hold'?ax:bx} ${eb==='hold'?ay:by}`
      return <g key={i}>
        <path d={path} stroke="#000a" strokeWidth={4} fill="none"/><path d={path} stroke={selected?'#6af0cd':'#e8f3ff'} strokeWidth={1.6} fill="none"/>
        {selected&&expanded&&ea!=='hold'&&eb!=='hold'&&<>
          <path d={`M${ax} ${ay}L${p1} ${q1}M${bx} ${by}L${p2} ${q2}`} fill="none" stroke="#ffcd87"/>
          {([0,1] as const).map(n=><circle key={n} className="handle" cx={n?p2:p1} cy={n?q2:q1} r="5" onPointerDown={e=>down(e,n?b.f:a.f,n,i)}/>)}
        </>}
      </g>
    })}
    {X.map((p,i)=><circle key={p.f} className="waypoint" cx={p.v*w} cy={Y[i].v*h} r={expanded?5:4} fill={fs.includes(p.f)?'#67ebcb':'#e9f0ff'} onPointerDown={e=>down(e,p.f)}><title>第 {p.f} 帧</title></circle>)}
    <circle className="gc-live" cx={at('x',f)} cy={at('y',f)} r={expanded?8:6} onPointerDown={e=>down(e,f)}/>
   </svg>}
  </div>
 </div>
}
function steps(span:number,pieces:number){
 const order=Math.pow(10,Math.floor(Math.log10(Math.max(1e-8,span/pieces))))
 return ([1,2,2.5,5,10].find(v=>v*order>=span/pieces)||10)*order
}
function ticks(from:number,to:number,step:number){
 const first=Math.ceil(from/step)
 return Array.from({length:clamp(Math.floor(to/step)-first+1,0,100)},(_,i)=>(first+i)*step)
}
function Diagram({opt,span,range,setSpan,setRange,speed}:{opt:Options;span:Span;range:Range;setSpan:(v:Span)=>void;setRange:(v:Range)=>void;speed:boolean}){
 const {axis:k,data:d,clip:c,fs,seek,choose,current:f}=opt
 const l=d.lanes[k],{lo,hi}=range,{from,to}=span
 const [,factor,unit,color]=axes[k],view=useRef<HTMLDivElement>(null)
 const [rubber,M]=useState<number[]>()
 const {w,h}=useResize(view),W=Math.max(10,w-88),H=Math.max(10,h-43),left=67,top=29
 const x=(t:number)=>left+W*(t-from)/(to-from),y=(v:number)=>top+H*(hi-v)/(hi-lo)
 const getF=(x:number)=>clamp(Math.round(from+(to-from)*(x-left)/W),0,c.len-1)
 const getV=(y:number)=>limit(k,hi-(y-top)*(hi-lo)/H)
 const down=(e:React.PointerEvent,p:Knot,i:number,side?:0|1)=>{
   e.stopPropagation()
   const rect=view.current!.getBoundingClientRect()
   const sel=fs.includes(p.f)?fs:e.shiftKey?[...fs,p.f]:[p.f]
   if(side==null){seek(p.f);choose(sel)}else clock.stop()
   let previous=d,chosen=sel,changed=false
   drag(e,ev=>{
     const dx=ev.clientX-e.clientX,dy=ev.clientY-e.clientY
     if(!changed&&Math.abs(dx)+Math.abs(dy)<2)return
     changed=true
     if(side!=null){
       previous=update(d,k,dragHandle(l,k,i,side,getV(ev.clientY-rect.top),ev.shiftKey))
     }else{
       const q=moveKnots(l,k,sel,ev.ctrlKey?0:dx*(to-from)/W,ev.altKey?0:-dy*(hi-lo)/H,c.len)
       previous=update(d,k,q.pts);chosen=q.fs;choose(chosen);seek(p.f+q.delta)
     }
     opt.temp(previous)
   },(_,cancel)=>{
     if(cancel){opt.temp(d);choose(fs);return}
     if(changed)opt.save(previous)
     else if(side==null&&e.shiftKey&&fs.includes(p.f))choose(fs.filter(f=>f!==p.f))
   },side==null?'move':'ns-resize')
 }
 const pointer=(e:React.PointerEvent)=>{
   const r=e.currentTarget.getBoundingClientRect(),a=e.clientX-r.left,b=e.clientY-r.top
   if(e.button===1||e.altKey){
     drag(e,ev=>{
       const df=(e.clientX-ev.clientX)*(to-from)/W,start=clamp(from+df,0,Math.max(0,c.len-1-(to-from)))
       const dv=(ev.clientY-e.clientY)*(hi-lo)/H
       setSpan({from:start,to:start+(to-from)});setRange({lo:lo+dv,hi:hi+dv})
     },undefined,'grabbing')
   }else if(e.shiftKey&&b>=top){
     drag(e,ev=>M([a,b,ev.clientX-r.left,ev.clientY-r.top]),ev=>{
       const A=ev.clientX-r.left,B=ev.clientY-r.top
       const inside=l.filter(p=>(x(p.f)-a)*(x(p.f)-A)<=0&&(y(p.v)-b)*(y(p.v)-B)<=0)
       choose(inside.map(v=>v.f));M(undefined)
     },'crosshair')
   }else {
     const t=getF(a)
     seek(t);choose(l.some(p=>p.f===t)?[t]:[])
     drag(e,ev=>seek(getF(ev.clientX-r.left)))
   }
 }
 const pos=idx(l,f),loc=sample(l,k,f,d.rest[k])
 const paths=useMemo(()=>{
   let points='M'+x(0)+' '+y(l[0]?.v??d.rest[k])
   const handles:React.ReactNode[]=[],vel:number[][]=[]
   let vmax=0
   for(let i=0;i<l.length;i++){
     const a=l[i],b=l[i+1]
     if(!b||a.f>to||b.f<from)continue
     const q=controls(k,a,b),ax=x(a.f),ay=y(a.v),bx=x(b.f),by=y(b.v)
     if(speed){
       const all=Array.from({length:25},(_,j)=>derivative(a.v,b.v,q,j/24)*clock.fps*factor/(b.f-a.f))
       vmax=Math.max(vmax,...all.map(Math.abs));vel.push([ax,bx,...all])
     }
     if(q==='hold'){points+=` L${ax} ${ay} H${bx}V${by}`;continue}
     const tx=(bx-ax)/3,px=ax+tx,py=y(a.v+q[0]),qx=bx-tx,qy=y(b.v+q[1])
     points+=` L${ax} ${ay} C${px} ${py} ${qx} ${qy} ${bx} ${by}`
     if(fs.length?(fs.includes(a.f)||fs.includes(b.f)):i===clamp(pos,0,l.length-2)){
       handles.push(<g key={i}>
         <path d={`M${ax} ${ay}L${px} ${py}M${bx} ${by}L${qx} ${qy}`} stroke={color} opacity=".7" fill="none"/>
         <circle className="handle" cx={px} cy={py} r={5} onPointerDown={e=>down(e,a,i,0)}/>
         <circle className="handle" cx={qx} cy={qy} r={5} onPointerDown={e=>down(e,b,i,1)}/>
       </g>)
     }
   }
   const p=l.at(-1)
   if(p&&p.f<from)points=`M${x(from)} ${y(p.v)}`
   points+=` H${x(c.len-1)}`
   return {points,handles,vmax,vel}
 },[l,k,from,to,lo,hi,H,W,speed,pos,fs,d])
 const scaleX=Math.max(1,Math.ceil(steps(to-from,W/76)))
 return <div className="gc-diagram" ref={view} onWheel={e=>{
    const a=e.currentTarget.getBoundingClientRect(),z=e.deltaY>0?1.25:.8
    if(e.shiftKey){
      const mid=getV(e.clientY-a.top)
      if((hi-lo)*z>.0001&&(hi-lo)*z<20000)setRange({lo:(lo-mid)*z+mid,hi:(hi-mid)*z+mid})
      return
    }
    const total=Math.max(1,c.len-1),x0=clamp((e.clientX-a.left-left)/W,0,1)
    const delta=clamp((to-from)*z,Math.min(3,total),total),n=clamp(from+(to-from-delta)*x0,0,total-delta)
    setSpan({from:n,to:n+delta})
  }}>
   <svg width={w} height={h} aria-label={axes[k][0]+'动画曲线'} className="gc-plot" onPointerDown={pointer} onDoubleClick={e=>{
     const r=e.currentTarget.getBoundingClientRect(),t=getF(e.clientX-r.left)
     const v=e.clientY-r.top<top?undefined:getV(e.clientY-r.top)
     opt.save(withPoint(d,k,t,v));seek(t);choose([t])
   }}>
    <defs><clipPath id="gc-bounds"><rect x={left-6} y={top-6} width={W+12} height={H+12}/></clipPath></defs>
    <rect x={left} y={top} width={W} height={H} fill="#141b23" rx="3"/>
    {ticks(from,to,scaleX).map(t=><g key={t}><path d={`M${x(t)} 22v${H+7}`} stroke="#2a333c"/><text x={x(t)} y="15" textAnchor="middle">{t}</text></g>)}
    {ticks(lo*factor,hi*factor,steps((hi-lo)*factor,H/43)).map(v=><g key={v}>
      <path d={`M${left} ${y(v/factor)}h${W}`} stroke={v===0?'#54636e':'#2a333c'}/>
      <text x={left-12} y={y(v/factor)+4} textAnchor="end">{+v.toFixed(2)}{unit}</text>
    </g>)}
    <g clipPath="url(#gc-bounds)">
     {!!paths.vmax&&<g opacity=".77">
      <path d={`M${left} ${top+H/2}h${W}`} stroke="#e6a764" strokeDasharray="4 4"/>
      {paths.vel.map(([x0,x1,...a],i)=><polyline key={i} points={a.map((v,j)=>(x0+j*(x1-x0)/24)+','+(top+H*(.5-.45*v/paths.vmax))).join(' ')} stroke="#ffa955" strokeWidth="1.5" strokeDasharray="4 3" fill="none"/>)}
     </g>}
     <path className="gc-line" d={paths.points} stroke={color} fill="none" strokeWidth="2.1"/>
     {paths.handles}
     <path d={`M${x(f)} 0v${h}`} stroke="#ffbd74"/>
     <circle cx={x(f)} cy={y(loc)} r="3.5" fill="#ffbd74"/>
     {l.map((p,i)=>p.f>=from&&p.f<=to&&<rect key={p.f} data-f={p.f} className={'gc-point'+(fs.includes(p.f)?' selected':'')} fill={fs.includes(p.f)?color:'#17222c'} stroke={color} strokeWidth="1.8" x="-4.5" y="-4.5" width="9" height="9" transform={`translate(${x(p.f)} ${y(p.v)}) rotate(45)`} onPointerDown={e=>down(e,p,i)} onDoubleClick={e=>e.stopPropagation()}><title>F{p.f} · {+(p.v*factor).toFixed(3)}{unit}</title></rect>)}
    </g>
    {f>=from&&f<=to&&<path d={`M${x(f)-5} 17h10v6l-5 5 -5 -5Z`} fill="#ffbd74"/>}
    {rubber&&<rect x={Math.min(rubber[0],rubber[2])} y={Math.min(rubber[1],rubber[3])} width={Math.abs(rubber[0]-rubber[2])} height={Math.abs(rubber[1]-rubber[3])} fill="#59baf52e" stroke="#75cefc"/>}
   </svg>
   {speed&&<div className="gc-velocity">速度虚线 ±{+paths.vmax.toFixed(2)} {unit}/秒</div>}
  </div>
}

const storage:{copied?:{axis:Axis;knots:Knot[];fps:number}}={}
export function GraphEditor({id,axis}:{id:string;axis?:Axis}){
 const live=useProject(),[p]=useState(live),s=active(p)
 const c=findClip(s,id)!.c,a=mediaBy(p,c.asset),audio=a?.audio&&!c.freeze
 const list=props.filter(k=>k==='db'?audio:c.type!=='audio')
 const [cursor]=useState(()=>({at:clock.frame,repeat:clock.repeat}))
 const stale=live.id!==p.id||live.revision!==p.revision||live.active!==p.active
 const [k,K]=useState<Axis>(axis&&list.includes(axis)?axis:list.includes('scale')?'scale':list[0]||'db')
 const full={from:0,to:Math.max(1,c.len-1)}
 const [initial]=useState<Data>(()=>({lanes:unpack(c),rest:{x:c.x,y:c.y,rotation:c.rotation,scale:c.scale,opacity:c.opacity,db:c.db}}))
 const [d,D]=useState<Data>(initial),[span,T]=useState<Span>(full),[range,Y]=useState<Range>(()=>dialogRange(initial,k))
 const f=clamp(useFrame()-c.start,0,c.len-1),playing=!!useSpeed()
 const [fs,F]=useState<number[]>([]),[mode,B]=useState<'graph'|'spatial'>('graph')
 const [show,S]=useState(true),[speed,V]=useState(false),[busy,U]=useState(false),[message,N]=useState('')
 const [history]=useState(()=>({items:[initial],i:0}))
 const [copied,C]=useState(!!storage.copied)
 const [title,scale,unit,color]=axes[k],l=d.lanes[k],on=l.find(p=>p.f===f),loc=sample(l,k,f,d.rest[k]),i=idx(l,f)
 const draft=useMemo(()=>{
   const fresh={...c,...d.rest}
   try{return {...fresh,keys:pack(fresh,d.lanes)}}catch{return undefined}
 },[c,d])
 const seek=(at:number)=>clock.seek(c.start+clamp(at,0,c.len-1))
 useLayoutEffect(()=>{
   clock.setSequence({...s,in:c.start,out:end(c)});clock.repeat=true
   seek(f)
   return ()=>{
     clock.stop();clock.repeat=cursor.repeat;setDraft()
     if(state.snap){clock.setSequence(getS());clock.seek(cursor.at)}
   }
 },[])
 useLayoutEffect(()=>{clock.stop();setDraft(stale?undefined:draft)},[draft,stale])
 const fit=(v=d,axis=k)=>{T(full);Y(dialogRange(v,axis))}
 const updateView=(axis:Axis)=>{K(axis);F([]);Y(dialogRange(d,axis));if(axis!=='x'&&axis!=='y')B('graph')}
 const restore=(step:number)=>{
   const n=clamp(history.i+step,0,history.items.length-1)
   if(n===history.i)return
   history.i=n
   const saved=history.items[n]
   F([]);D(saved);Y(dialogRange(saved,k));N('')
 }
 const save=(v:Data,auto=false)=>{
   if(v===history.items[history.i]){D(v);return}
   try{pack({...c,...v.rest},v.lanes)}catch(e){D(history.items[history.i]);fail(e);return}
   history.items.splice(history.i+1)
   history.items.push(v);if(history.items.length>90)history.items.shift()
   history.i=history.items.length-1
   D(v)
   if(auto)Y(dialogRange(v,k))
   N('')
 }
 const remove=(ids:number[])=>{
   if(!ids.length)return
   const pts=l.filter(q=>!ids.includes(q.f))
   const v=update(d,k,pts)
   save(pts.length?v:{...v,rest:{...d.rest,[k]:loc}},true)
   F([])
 }
 const add=(t=f,v?:number)=>{save(withPoint(d,k,t,v),v!=null);F([t])}
 const selectAll=()=>F(l.map(p=>p.f))
 const select=(t:number)=>{seek(t);F(l.some(p=>p.f===t)?[t]:[])}
 const copy=()=>{
   const knots=l.filter(p=>!fs.length||fs.includes(p.f))
   if(!knots.length)return
   storage.copied={axis:k,knots:structuredClone(knots),fps:s.fps};C(true);N('已复制 '+knots.length+' 个'+title+'关键帧')
 }
 const paste=()=>{
   const data=storage.copied
   if(!data)return
   if(k!==data.axis&&!(['x','y'].includes(data.axis)&&['x','y'].includes(k))){N('请切换到“'+axes[data.axis][0]+'”再粘贴');return}
   const pts=data.knots.map(p=>({...p,f:Math.round((p.f-data.knots[0].f)*s.fps/data.fps)+f}))
   if(pts.at(-1)!.f>=c.len){N('剩余时长不足，请向前移动播放头');return}
   if(new Set(pts.map(q=>q.f)).size!==pts.length){N('粘贴帧重叠，请单独粘贴');return}
   let merged=l
   for(const p of pts)merged=put(merged,k,p.f,p.v)
   const map=new Map(pts.map(p=>[p.f,p]))
   save(update(d,k,merged.map(p=>map.get(p.f)??p)),true);F([...map.keys()])
 }
 const setPreset=(name:keyof typeof shapeNames)=>{
   if(l.length<2)return
   const ids=fs.length===1&&fs[0]===l.at(-1)!.f?[l[l.length-2].f]:fs
   save(update(d,k,shape(l,k,ids,name)),true)
 }
 const build=()=>{
   const a={f:0,v:l[0]?.v??loc},b={f:c.len-1,v:limit(k,a.v+({x:.24,y:-.24,rotation:45,scale:.3,opacity:-.5,db:-9})[k])}
   const pts=shape([a,b],k,[],'smooth')
   save(update(d,k,pts),true);select(0);F([0])
 }
 const toggle=()=>{if(!stale)clock.toggle()}
 const submit=async()=>{
  if(!draft||stale||busy)return
  clock.stop();U(true)
  try{
    await call('edit',{id:p.id,revision:p.revision,label:'调整独立动画曲线',ops:[{op:'set',id,patch:{...d.rest,keys:draft.keys}}]})
    cursor.at=c.start+f;set({focus:[id],modal:undefined})
  }catch(e){U(false);fail(e)}
 }
 const swap=(t:number)=>{
   const picked=fs.includes(f)?fs:[f],q=moveKnots(l,k,picked,t-f,0,c.len)
   if(!q.delta)return
   save(update(d,k,q.pts));F(q.fs);seek(f+q.delta)
 }
 useEffect(()=>{
   const handle=(e:KeyboardEvent)=>{
     if(e.isComposing||e.defaultPrevented||(e.target as HTMLElement)?.closest('input,textarea,select'))return
     const key=e.key.toLowerCase()
     if(e.ctrlKey){
       if(key==='z'||key==='y')restore(key==='y'||e.shiftKey?1:-1)
       else if(key==='a')selectAll()
       else if(key==='c')copy()
       else if(key==='v')paste()
       else if(key==='enter')void submit()
       else return
     }else if(key==='delete'||key==='backspace')remove(fs.length?fs:[f])
     else if(key==='arrowleft'||key==='arrowright')select(clamp(f+(e.shiftKey?10:1)*(key==='arrowright'?1:-1),0,c.len-1))
     else if(key==='home'||key==='end')select(key==='home'?0:c.len-1)
     else if(key===' ')toggle()
     else if(key==='f')fit()
     else if(key==='k')on?remove([f]):add()
     else return
     e.preventDefault()
   }
   window.addEventListener('keydown',handle);return ()=>window.removeEventListener('keydown',handle)
 })
 const opt:Options={axis:k,data:d,clip:c,fs,choose:F,seek,temp:D,save,current:f}
 const jump=(dir:number)=>{
    const p=dir<0?l.findLast(p=>p.f<f):l.find(p=>p.f>f)
    if(!p)return
    if(p.f<span.from||p.f>span.to)T(full)
    select(p.f)
 }
 const spatial=mode==='spatial',showPath=show&&['x','y'].includes(k)
 const handle=(side:'in'|'out')=>{
   const j=i-(side==='in'?1:0),n=side==='in'?1:0
   if(!on||!l[j]||!l[j+1])return
   const q=controls(k,l[j],l[j+1])
   if(q==='hold')return
   return <label>{side==='in'?'进':'出'}手柄<NumberBox label={side==='in'?'进入控制值':'离开控制值'} step={.1} value={(loc+q[n])*scale} min={bounds[k][0]*scale} max={bounds[k][1]*scale} onChange={v=>save(update(d,k,dragHandle(l,k,j,n,v/scale,false)),true)} unit={unit}/></label>
 }
 return <Modal wide="gc-modal" title="关键帧曲线" heading={<span className="gc-title ellipsis">{clipName(c)}</span>} footer={<Footer onOK={submit} ok="应用动画" busy={busy} disabled={stale||!draft||d===initial} left={<small className={message||stale?'gc-notice':''}>{stale?'工程已变化，请重新打开曲线编辑器':message||(spatial?'双击添加位置点 · 拖动圆环设置当前位置 · Shift 拖手柄联动两侧':'双击添加点 · Shift 框选 · 滚轮缩放 · Alt 拖动画布 · Shift 拖手柄平滑衔接')}</small>}/>}>
  <div className="gc-tools row">
    <Tabs small value={mode} onChange={m=>{B(m);if(m==='spatial'){if(!['x','y'].includes(k))updateView('x');S(true)}}} items={c.type==='audio'?[['graph','属性曲线',ChartSpline]]:[['graph','属性曲线',ChartSpline],['spatial','运动路径',Route]]}/>
    <Icon icon={Undo2} title="撤销  Ctrl Z" disabled={!history.i} onClick={()=>restore(-1)}/>
    <Icon icon={Redo2} title="重做  Ctrl Y" disabled={history.i>=history.items.length-1} onClick={()=>restore(1)}/>
    <i/><Icon icon={Copy} title="复制选中点或整条曲线  Ctrl C" disabled={!l.length} onClick={copy}/>
    <Icon icon={ClipboardPaste} title="从当前帧粘贴  Ctrl V" disabled={!copied} onClick={paste}/>
    <Icon icon={FlipHorizontal} title="反转当前属性的时间" disabled={!l.length} onClick={()=>{save(update(d,k,reverseKnots(l,c.len)));F([])}}/>
    <Icon icon={Trash2} title="删除选中点  Del" disabled={!fs.length&&!on} onClick={()=>remove(fs.length?fs:[f])}/>
    <span className="grow"/>
    {['x','y'].includes(k)&&<Icon icon={show?Eye:EyeOff} title="显示运动路径" active={show} onClick={()=>S(!show)}/>}
    <Icon icon={SkipBack} title="上个属性关键帧" disabled={!l.some(p=>p.f<f)} onClick={()=>jump(-1)}/>
    <Icon icon={ArrowLeft} title="前一帧" disabled={f<=0} onClick={()=>select(f-1)}/>
    <Icon icon={playing?Pause:Play} title="循环预览  空格" active={playing} disabled={stale} onClick={toggle}/>
    <Icon icon={ArrowRight} title="后一帧" disabled={f>=c.len-1} onClick={()=>select(f+1)}/>
    <Icon icon={SkipForward} title="下个属性关键帧" disabled={!l.some(p=>p.f>f)} onClick={()=>jump(1)}/>
    <time className="tc">{tc(f,s.fps)}</time>
  </div>
  <div className={'gc-grid'+(spatial?' spatial':'')}>
    <div className="gc-lanes">{list.map(j=>{
      const [name,z,u,color]=axes[j]
      return <button key={j} data-axis={j} className={j===k?'current':''} onClick={()=>updateView(j)}>
        <i style={{background:color}}/>{name}<span className="grow"/>
        <span className="tc">{+(sample(d.lanes[j],j,f,d.rest[j])*z).toFixed(1)}{u}</span><b>{d.lanes[j].length||'–'}</b>
      </button>
    })}</div>
    <Surface opt={opt} show={showPath} expanded={spatial}/>
    <div className="gc-controls">
      <div className="row"><strong style={{color}}>{title}</strong><small>{l.length} 个点</small><span className="grow"/>
        <Icon icon={Diamond} active={!!on} title={on?'移除此属性关键帧  K':'添加属性关键帧  K'} onClick={()=>on?remove([f]):add()}/>
      </div>
      <div className="gc-fields">
        <label>片内帧<NumberBox label="曲线定位" value={f} min={0} max={c.len-1} onChange={select} digits={0}/></label>
        <label>数值<NumberBox label={title+'曲线值'} step={.1} min={bounds[k][0]*scale} max={bounds[k][1]*scale} onChange={v=>add(f,v/scale)} value={loc*scale} unit={unit}/></label>
        {handle('in')||<label>移到帧<NumberBox label="移动选中点" disabled={!on} value={f} min={0} max={c.len-1} onChange={swap} digits={0}/></label>}
        {handle('out')||(on&&i>0?<label>移到帧<NumberBox label="移动选中点" disabled={!on} value={f} min={0} max={c.len-1} onChange={swap} digits={0}/></label>:<small>第 0 至 {c.len-1} 帧</small>)}
      </div>
      {!l.length?<Button className="sub" icon={Plus} onClick={build} disabled={c.len<2}>建立首尾动画</Button>:<div className="between">
        <button className="link" onClick={selectAll}>全选 {l.length} 点</button>
        <button className="link" onClick={()=>remove(l.map(p=>p.f))}>保留当前值并清除</button>
      </div>}
      <small>{c.rig||c.bindings?.length?'位置取自运镜与控制层变换之前。':k==='db'?'这里控制片段音量，轨道推子另行叠加。':spatial?'画面上只调整位置，时间由曲线控制。':'输入数值可在当前帧添加或更新关键帧。'}</small>
    </div>
  </div>
  <div className="gc-curve-head row">
    <small>{fs.length?'已选 '+fs.length+' 点':'全部区间'}</small>
    {Object.entries(shapeNames).map(([id,name])=><button key={id} disabled={l.length<2} onClick={()=>setPreset(id as keyof typeof shapeNames)}>{name}</button>)}
    <span className="grow"/>
    {!spatial&&<><button className={speed?'on':''} onClick={()=>V(!speed)}>速度参考</button>
      <Icon icon={Scan} title="适应全部  F" onClick={()=>fit()}/></>}
  </div>
  {spatial?<div className="gc-ruler">
     <input type="range" aria-label="路径时间" value={f} min={0} max={c.len-1} onChange={e=>select(+e.currentTarget.value)}/>
     {Array.from(new Set([...d.lanes.x,...d.lanes.y].map(p=>p.f))).map(t=><button key={t} style={{left:t/full.to*100+'%'}} title={'第 '+t+' 帧'} onClick={()=>select(t)}/>)}
    </div>:<Diagram opt={opt} speed={speed} range={range} span={span} setSpan={T} setRange={Y}/>}
 </Modal>
}
