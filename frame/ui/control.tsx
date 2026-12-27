
import React,{useState,useMemo,useRef,useLayoutEffect} from 'react'
import {Plus,Link2,Minus,Play,Pause,Undo,Redo,Trash2,ChevronsUp,ChevronsDown,Pencil,Eye,EyeOff,Diamond,ZoomIn,Crosshair,Hand,RotateCw,MousePointer2,Check,Group,Move,ArrowLeftRight,Scan,Route,ArrowUp,ArrowDown} from 'lucide-react'
import {type Clip,type Track,type Sequence,type Project,active,end,mediaBy,clamp,tc,curveNames,assert,uid,atKey,findClip} from '../core/model'
import {type Control,type Binding,type Pose,type Oscillation,projectPose,position,localXY,controlledKey,allowed,linked,fromLayer,atTime,fitTime,join,validBindings,channels,idle,center,motionPreset,presets,keyControl,growControl,fromKeyPath,newMod,modNames} from '../core/control'
import {asKeyframes,bakeRig} from '../core/rig'
import {surface} from '../core/layers'
import {set,state,getP,useProject,edit,close,popup,toast,clipName,fail} from './store'
import {Icon,Button,Modal,Select,Switch,Text,Tabs,NumberBox,drag,useResize} from './common'
import {mirrorOutput} from './compositor'
import {clock,useFrame,useSpeed} from './clock'
import './control.css'
import {Modulation} from './modulate'
type Setup={clips:Map<string,Clip>;id:string}
type Row={c:Clip;t:Track}
const line=(c:Clip)=>c.bindings||[]
const controlIds=(rows:Row[])=>new Map(rows.flatMap(({c})=>line(c).map(b=>[b.control.id,b.control] as const)))
const member=(q:Control,c:Clip)=>linked(c,q.id)
const hint='选中画面或文字片段。可选择多段，也可在窗口中增减关联图层。'
function build(clips:Map<string,Clip>,chosen:string[],sequence:Sequence,n:number,frame:number){
 const group=chosen.map(id=>clips.get(id)).filter((c):c is Clip=>!!c)
 if(!group.length)throw Error('请先选择要控制的图层')
 const start=Math.min(...group.map(c=>c.start)),stop=Math.max(...group.map(end))
 const keys=group.map(c=>controlledKey(sequence,c,clamp(frame-c.start,0,c.len-1)))
 const average=(key:'x'|'y')=>clamp(keys.reduce((v,k)=>v+k[key],0)/keys.length,-2,3)
 const q=idle(stop-start,'控制层 '+String(n+1).padStart(2,'0'),average('x'),average('y'))
 const next=new Map(clips)
 for(const c of group){
   if(line(c).length>=12)throw Error('每个片段可叠加 12 层控制。请先合并或移除其他控制层。')
   next.set(c.id,{...c,bindings:[...line(c),join(c,q,start)]})
 }
 return {clips:next,id:q.id}
}
function Slider({name,v,min,max,on,unit='',step=1}:{name:string;v:number;min:number;max:number;unit?:string;step?:number;on:(v:number,commit?:boolean)=>void}){
 const changing=useRef(false)
 return <div className="rig-dial"><span>{name}</span><input type="range" value={v} min={min} max={max} step={step} aria-label={name+'滑杆'} onPointerDown={()=>changing.current=false} onInput={e=>{on(+e.currentTarget.value,!changing.current);changing.current=true}} onPointerUp={()=>changing.current=false} onKeyDown={()=>changing.current=false}/><NumberBox label={name} value={v} min={min} max={max} unit={unit} step={step} onChange={on}/></div>
}
export function ControlDialog({id}:{id?:string}){
 const p=useProject(),s=active(p)
 const [rows]=useState(()=>s.tracks.flatMap(t=>t.clips.filter(c=>allowed(c,t)).map(c=>({c,t}))))
 const choices=state.focus.filter(id=>rows.some(x=>x.c.id===id))
 const pick=id&&rows.some(x=>x.c.id===id)?id:choices[0]||rows.find(x=>x.c.start<=clock.frame&&clock.frame<end(x.c))?.c.id
 if(!pick||!rows.length)return <Modal title="控制层">{hint}</Modal>
 return <ControlEditor rows={rows} chosen={choices.includes(pick)?choices:[pick]} p={p} s={s}/>
}
function ControlEditor({rows,chosen,p,s}:{rows:Row[];chosen:string[];p:Project;s:Sequence}){
 const [orig]=useState(()=>({version:p.revision,frame:clock.frame,left:clock.left,right:clock.right,repeat:clock.repeat,source:state.source,chosen}))
 const [initial]=useState<Setup>(()=>{
   const clips=new Map(rows.map(({c})=>[c.id,c]))
   const id=line(clips.get(chosen[0])!).at(-1)?.control.id
   if(id)return {clips,id}
   return build(clips,chosen,s,controlIds(rows).size,orig.frame)
 })
 const [model,T]=useState(initial),[past,U]=useState<Setup[]>([]),[future,R]=useState<Setup[]>([])
 const [tab,A]=useState('pose'),[bypass,B]=useState(false),[guides,G]=useState(true),[pick,P]=useState(orig.chosen[0]),[all,L]=useState(false)
 const [tool,J]=useState('move'),[msg,M]=useState(''),[busy,D]=useState(false),[copyFrom,C]=useState('')
 const at=useFrame(),speed=useSpeed()
 const stale=p.revision!==orig.version
 const {id,clips}=model
 const stage=useRef<HTMLDivElement>(null),image=useRef<HTMLCanvasElement>(null)
 const display=useResize(stage),width=Math.max(1,Math.min(display.w-30,(display.h-20)*s.w/s.h)),height=width*s.h/s.w
 const current=useMemo(()=>rows.map(({t,c})=>({t,c:clips.get(c.id)!})),[clips])
 const options=useMemo(()=>controlIds(current),[current])
 const group=useMemo(()=>current.filter(x=>linked(x.c,id)),[current,id])
 const q=options.get(id)
 const guide=group.find(x=>x.c.id===pick)?.c||group[0]?.c
 const reference=guide&&linked(guide,id)
 const start=reference?fromLayer(reference,guide):0,rate=reference?.rate||1
 const from=Math.min(...group.map(r=>r.c.start),...orig.chosen.map(k=>clips.get(k)!.start)),to=Math.max(...group.map(r=>end(r.c)),...orig.chosen.map(k=>end(clips.get(k)!)))
 const frame=q?Math.round(fitTime(q,(at-start)*rate)):0
 const key=q?position(q,frame,false):center()
 const match=q?.poses.find(x=>x.f===frame)
 const work=useMemo(()=>current.filter(({c})=>orig.chosen.includes(c.id)||!!linked(c,id)||c.start<=orig.frame&&end(c)>orig.frame||all&&c.start<=at&&end(c)>at),[current,id,orig,all,all?at:0])
 const draft=useMemo(()=>{
   const map=new Map<string,Clip>()
   for(const {c} of rows){
     const item=clips.get(c.id)!
     if(bypass&&linked(item,id))map.set(c.id,{...item,bindings:line(item).filter(b=>b.control.id!==id)})
     else if(c!==item)map.set(c.id,item)
   }
   return map
 },[clips,id,bypass])
 useLayoutEffect(()=>{
   set({source:undefined,draft:undefined})
   clock.repeat=true;clock.seek(clamp(orig.frame,from,to-1))
   const stop=mirrorOutput(pic=>{
     const cv=image.current
     if(!cv)return
     const k=Math.min(1,1640/Math.max(pic.width,pic.height)),w=Math.max(1,Math.round(pic.width*k)),h=Math.max(1,Math.round(pic.height*k))
     if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
     cv.getContext('2d')!.drawImage(pic,0,0,w,h)
   })
   return ()=>{stop();clock.stop();clock.left=orig.left;clock.right=orig.right;clock.repeat=orig.repeat;set({layers:undefined});clock.paint()}
 },[])
 useLayoutEffect(()=>{if(stale)return;clock.left=from;clock.right=to;set({layers:draft});clock.paint()},[draft,from,to,stale])
 const remember=()=>{U(list=>[...list.slice(-49),model]);R([]);M('')}
 const update=(next:Setup,save=true)=>{if(save)remember();clock.stop();T(next)}
 const revise=(changes:Partial<Control>,save=true)=>{
   if(!q)return
   const value={...q,...changes}
   const map=new Map(clips)
   for(const {c} of group)map.set(c.id,{...c,bindings:line(c).map(b=>b.control.id===id?{...b,control:value}:b)})
   update({id,clips:map},save)
 }
 const pose=(values:Partial<Pose>,save=true)=>{
   if(!q)return
   const next=keyControl(q,{...key,...values})
   if(next.poses.length>1000)return M('每层可使用 1,000 个控制关键帧')
   revise(next,save)
 }
 const go=(n:number)=>clock.seek(clamp(start+n/rate,from,to-1))
 const activate=(id:string)=>{
   B(false);T({...model,id})
   const c=current.find(({c})=>linked(c,id))?.c
   if(c){P(c.id);if(c.start>at||end(c)<=at)clock.seek(c.start)}
 }
 const alter=(c:Clip,bindings:Binding[])=>{
   const map=new Map(clips)
   map.set(c.id,{...c,bindings:bindings.length?bindings:undefined})
   update({id:bindings.some(b=>b.control.id===id)||group.length>1?id:bindings.at(-1)?.control.id||'',clips:map})
 }
 const attach=(c:Clip)=>{
   if(!q)return
   const on=member(q,c)
   if(!on&&line(c).length>=12)return M('每个图层最多可关联 12 个控制层')
   if(!on)P(c.id)
   alter(c,on?line(c).filter(b=>b!==on):[...line(c),join(c,q,start,rate)])
 }
 const drop=()=>{
   const map=new Map(clips)
   for(const {c} of group){const bindings=line(c).filter(b=>b.control.id!==id);map.set(c.id,{...c,bindings:bindings.length?bindings:undefined})}
   const next=Array.from(map.values()).flatMap(c=>line(c))[0]
   update({id:next?.control.id||'',clips:map})
 }
 const make=(whole:boolean)=>{
   try{
     const list=whole&&group.length?group.map(x=>x.c.id):orig.chosen
     const n=build(clips,list,s,options.size,clock.frame)
     update(n);A('pose');P(list[0]);B(false)
   }catch(e){M((e as Error).message)}
 }
 const reorder=(dir:number)=>{
   const map=new Map(clips)
   for(const {c} of group){
     const a=[...line(c)],i=a.findIndex(b=>b.control.id===id)
     if(i+dir<0||i+dir>=a.length)continue
     const [x]=a.splice(i,1);a.splice(i+dir,0,x)
     map.set(c.id,{...c,bindings:a})
   }
   update({id,clips:map})
 }
 const save=async(bake=false)=>{
   if(stale||busy)return
   clock.stop();D(true)
   try{
     const ops=rows.flatMap(({c})=>{
       const next=clips.get(c.id)!
       if(next===c&&(!bake||!linked(c,id)))return []
       const a=mediaBy(p,c.asset)||surface(s.w,s.h)
       assert(!next.bindings||validBindings(next.bindings),'请核对控制层参数，曲线值超出范围。')
       if(bake&&linked(next,id))return [{op:'set',id:c.id,patch:asKeyframes(s,next,a)}]
       if(next.bindings)bakeRig(s,next,a)
       return [{op:'set',id:c.id,patch:{bindings:next.bindings}}]
     })
     if(!ops.length){close();return}
     if(await edit(bake?'控制层转换为关键帧':'调整控制层',ops)){close();toast('已更新 '+ops.length+' 个片段')}
   }catch(e){M((e as Error).message)}finally{D(false)}
 }
 const cancel=()=>{if(busy)return;set({source:orig.source});clock.seek(orig.frame);close()}

 const active=q?position(q,(at-start)*rate):center()
 const move=(e:React.PointerEvent<HTMLDivElement>)=>{
   if(e.button!==0||!q||bypass||q.off)return
   const vx=q.px+active.x,vy=q.py+active.y,rect=e.currentTarget.getBoundingClientRect()
   const px=rect.left+rect.width*vx,py=rect.top+rect.height*vy
   const x=e.clientX-px,y=e.clientY-py
   const mode=e.altKey?'pivot':e.shiftKey?'rotate':tool
   const snap=(v:number)=>Math.abs(v-.5)<.008?.5:clamp(v,-2,3)
   clock.stop();remember()
   const apply=(x:number,y:number)=>revise({px:snap(x),py:snap(y)},false)
   if(mode==='pivot')apply((e.clientX-rect.left)/width,(e.clientY-rect.top)/height)
   drag(e,m=>{
     const dx=(m.clientX-e.clientX)/width,dy=(m.clientY-e.clientY)/height
     if(mode==='pivot')apply((m.clientX-rect.left)/width,(m.clientY-rect.top)/height)
     else if(mode==='rotate'){
       const a=Math.atan2(m.clientY-py,m.clientX-px)-Math.atan2(y,x)
       pose({rotation:clamp(key.rotation+Math.atan2(Math.sin(a),Math.cos(a))*180/Math.PI,-3600,3600)},false)
     }else if(mode==='zoom'){
       pose({scale:clamp(key.scale*Math.hypot(m.clientX-px,m.clientY-py)/Math.max(1,Math.hypot(x,y)),.01,12)},false)
     }else pose({x:clamp(key.x+dx,-3,3),y:clamp(key.y+dy,-3,3)},false)
   },(_,cancelled)=>{if(cancelled)T(model)},'move')
 }
 const ease=Object.entries(curveNames).find(([_,a])=>JSON.stringify(a[1])===JSON.stringify(key.ease))?.[0]||'linear'
 const path=useMemo(()=>{
   if(!q)return ''
   const count=Math.min(460,q.len)
   return Array.from({length:count},(_,i)=>position(q,i*(q.len-1)/Math.max(1,count-1))).map(pos=>(q.px+pos.x)*width+','+(q.py+pos.y)*height).join(' ')
 },[q,width,height])
 const mod=q?.motion
 const osc=(values:Partial<Oscillation>,r=true)=>{if(mod)revise({motion:{...mod,...values}},r)}
 const title=guide?line(guide).map(x=>x.control.name).join(' → '):''
 const memo=()=>{const r=past.at(-1);if(r){R(x=>[...x,model]);U(x=>x.slice(0,-1));update(r,false)}}
 const redo=()=>{const r=future.at(-1);if(r){U(x=>[...x,model]);R(x=>x.slice(0,-1));update(r,false)}}
 const pathSources=current.filter(({c})=>c.keys.length>=2)
 const source=clips.get(copyFrom)||pathSources[0]?.c
 const capture=()=>{
   if(!source||!q)return
   try{
     const value=fromKeyPath(source,q.name)
     if(!validBindings([join(source,value,0)]))throw Error('这条动画的位移或缩放跨度过大。')
     const fit=growControl(value,q.len)
     revise({poses:fit.poses,px:fit.px,py:fit.py,curved:false})
   }catch(e){M((e as Error).message)}
 }
 return <Modal title="控制层" wide="wide rig-dialog ctl-dialog" onCancel={cancel} heading={<small>{options.size} 组　·　已关联 {group.length} 个图层</small>}
  footer={<>
   <Button className="ghost" icon={Trash2} disabled={!q} onClick={drop}>移除此层</Button>
   <small title={msg||title} className={'ellipsis '+(msg?'red':'')}>{stale?'工程有变更，请重新打开。':msg||title||'各图层原动画保留。锁定片段不受影响。'}</small>
   <span className="grow"/>
   <Button disabled={busy} onClick={cancel}>取消</Button>
   <Button title="将关联片段的全部控制层和分层运镜烘焙到独立关键帧" disabled={busy||stale||!q||!!q.off||bypass} onClick={()=>save(true)}>全部转为关键帧</Button>
   <Button className="primary" disabled={busy||stale||bypass} onClick={()=>save()}>保存控制层</Button>
  </>}>
  <div className="ctl-main">
   <div className="ctl-stack">
    <div className="row"><strong className="grow">控制层</strong><Icon icon={Plus} title="为原选区新建控制层" onClick={()=>make(false)}/></div>
    <div className="ctl-nodes scroll">
     {Array.from(options.values()).map(z=><button key={z.id} title={z.name} className={id===z.id?'on':''} onClick={()=>activate(z.id)}>{z.off?<EyeOff size={14}/>:<Group size={14}/>}<span className="ellipsis">{z.name}</span></button>)}
     {!options.size&&<small>添加控制层后，在下方勾选要一起运动的图层。</small>}
    </div>
    <Button icon={Plus} className="smol" disabled={!q} onClick={()=>make(true)}>添加外层控制</Button>
    {q&&<div className="row"><Button title="对关联的图层优先计算" disabled={!group.some(x=>line(x.c).findIndex(b=>b.control.id===id)>0)} icon={ArrowUp} className="smol grow" onClick={()=>reorder(-1)}>向内</Button>
     <Button title="对关联的图层稍后计算" disabled={!group.some(x=>line(x.c).at(-1)!.control.id!==id)} icon={ArrowDown} className="smol grow" onClick={()=>reorder(1)}>向外</Button></div>}
    <div className="rig-sep between"><strong>关联图层</strong><small>{group.length} / {work.length}</small></div>
    <Switch checked={all} onChange={L}>列出播放头下的新图层</Switch>
    <div className="ctl-nodes members scroll">
     {work.slice(0,480).map(({c,t})=><div className={'row '+(pick===c.id?'on':'')} key={c.id}>
       <Switch title={'关联 '+clipName(c)} disabled={!q} checked={!!linked(c,id)} onChange={()=>attach(c)}/>
       <button title={clipName(c)} onClick={()=>{P(c.id);if(at<c.start||at>=end(c))clock.seek(c.start)}}><span className="ellipsis">{clipName(c)}</span><small className="ellipsis">{t.name}　·　{line(c).length} 层</small></button>
     </div>)}
     {work.length>480&&<small>当前显示前 480 个片段</small>}
    </div>
   </div>
   <div className="rig-left">
    <div className="rig-toolbar">
     <Icon title="撤销控制调整" icon={Undo} disabled={!past.length} onClick={memo}/>
     <Icon title="重做控制调整" icon={Redo} disabled={!future.length} onClick={redo}/>
     <div className="ctl-tools">
       {([['move',Move,'移动'],['rotate',RotateCw,'旋转'],['zoom',ZoomIn,'缩放'],['pivot',Crosshair,'轴心']] as const).map(([name,glyph,label])=><Icon key={name} title={label+'工具'} icon={glyph} active={tool===name} onClick={()=>J(name)}/>)}
     </div>
     <span className="grow"/>
     <Icon icon={Route} title="显示运动路径" active={guides} onClick={()=>G(!guides)}/>
     <Icon icon={bypass?EyeOff:Eye} title="旁通当前控制层" active={bypass} onClick={()=>B(!bypass)}/>
    </div>
    <div className="rig-stage ctl-stage" ref={stage}>
     <div style={{width,height}} onPointerDown={move}>
       <canvas ref={image} width={640} height={360}/>
       {q&&guides&&!bypass&&!q.off&&<svg viewBox={`0 0 ${width} ${height}`}>
         <polyline points={path} fill="none" stroke="#60f2bf" strokeDasharray="3 3"/>
         {q.poses.map(p=><circle key={p.f} r="3.4" cx={(q.px+p.x)*width} cy={(q.py+p.y)*height} stroke="#b2fce5" fill={frame===p.f?'#fff':'#193c36'}/>)}
         <path stroke="#ffda8a" strokeWidth={1.5} d={`M${q.px*width-9},${q.py*height}h18m-9,-9v18`}/>
         <g transform={`translate(${(q.px+active.x)*width},${(q.py+active.y)*height}) rotate(${active.rotation})`} stroke="#74f4cf" strokeWidth={1.5} fill="none">
          <circle r={18}/><circle r={4}/><path d="M0 -14V-37l-3 5m3 -5l3 5M14 0H37l-5 -3m5 3l-5 3"/>
         </g>
       </svg>}
     </div>
     <span>{bypass?'旁通当前控制层':q?.off?'此层已停用':({move:'拖动画面平移',rotate:'围绕圆心旋转',zoom:'沿半径缩放',pivot:'单击指定轴心'} as any)[tool]}</span>
    </div>
    <div className="rig-play">
     <Icon icon={speed?Pause:Play} title={speed?'暂停联动':'播放联动'} onClick={clock.toggle}/>
     <time className="tc">{tc(at,s.fps)}</time>
     <div className="rig-time">
      <input type="range" aria-label="联动时间" value={at} min={from} max={Math.max(from+1,to-1)} onChange={e=>clock.seek(+e.target.value)}/>
      {q?.poses.map(k=>({k,x:(start+k.f/rate-from)/Math.max(1,to-from-1)})).filter(v=>v.x>=0&&v.x<=1).map(({k,x})=><button key={k.f} className={frame===k.f?'on':''} aria-label={'控制关键帧 '+k.f} style={{left:x*100+'%'}} onClick={()=>go(k.f)}/>)}
     </div>
     <Icon icon={Diamond} active={!!match} disabled={!q||!!match&&q.poses.length===1} title={match?'移除控制关键帧':'添加控制关键帧'} onClick={()=>q&&(match?revise({poses:q.poses.filter(x=>x.f!==frame)}):pose({}))}/>
    </div>
    <div className="ctl-bottom">
     <div className="between"><small>{guides?'黄色十字为轴心，绿色圆环为当前控制位置。':'运动路径已隐藏。'}</small><small>Alt 轴心　Shift 旋转</small></div>
     <small className="ellipsis" title={title}>计算顺序　{title||'未关联'}</small>
    </div>
   </div>

   <div className="rig-side scroll">
    {!q?<p>当前没有选中控制层。使用左侧的加号建立一组，或直接保存移除结果。</p>:<>
     <div className="row"><Text label="控制层名称" limit={80} value={q.name} onCommit={v=>v.trim()&&revise({name:v.trim()})}/><Switch checked={!q.off} onChange={v=>revise({off:!v})}>启用</Switch></div>
     <Tabs small items={[[ 'pose','关键帧'],['mod','持续运动'],['expr','表达式'],['space','关联设置']]} value={tab} onChange={A}/>
     {tab==='pose'?<>
       <div className="rig-ease"><span>动画预设</span><Select label="控制层动画预设" value="" items={[[ '','应用到当前控制层'],...presets.map((label,i)=>[i,label] as [number,string])]} onChange={v=>{if(v!=='')revise(motionPreset(q,+v,s.fps*rate))}}/></div>
       <div className="between"><strong>当前姿态 · F {frame}</strong><button className="link" onClick={()=>pose(center(frame))}>复位此帧</button></div>
       <Slider name="水平偏移" v={key.x*100} min={-300} max={300} step={.1} unit="%" on={(v,r)=>pose({x:v/100},r)}/>
       <Slider name="垂直偏移" v={key.y*100} min={-300} max={300} step={.1} unit="%" on={(v,r)=>pose({y:v/100},r)}/>
       <Slider name="缩放" v={key.scale*100} min={1} max={1200} step={.5} unit="%" on={(v,r)=>pose({scale:v/100},r)}/>
       <Slider name="旋转" v={key.rotation} min={-3600} max={3600} step={.1} unit="°" on={(v,r)=>pose({rotation:v},r)}/>
       <Slider name="不透明度" v={key.opacity*100} min={0} max={100} unit="%" on={(v,r)=>pose({opacity:v/100},r)}/>
       <div className="rig-ease"><span>缓动</span><Select label="控制层缓动" items={Object.entries(curveNames).map(([key,a])=>[key,a[0]])} value={ease} onChange={v=>pose({ease:curveNames[v][1]})}/></div>
       <Switch checked={!!q.curved} onChange={curved=>revise({curved})}>平滑空间路径</Switch>
       <strong className="rig-sep">全程轴心</strong>
       <Slider name="轴心 X" v={q.px*100} min={-200} max={300} step={.1} unit="%" on={(v,r)=>revise({px:v/100},r)}/>
       <Slider name="轴心 Y" v={q.py*100} min={-200} max={300} step={.1} unit="%" on={(v,r)=>revise({py:v/100},r)}/>
       <button className="link" onClick={()=>revise({px:.5,py:.5})}>轴心置于画面中心</button>
       <small>偏移、缩放、旋转和不透明度会自动记录关键帧，图层原有动画仍可独立调整。</small>
     </>:tab==='mod'?<>
       <strong>叠加持续运动</strong>
       <Select label="持续运动类型" value={mod?.mode||''} items={[[ '','关闭'],...Object.entries(modNames)]} onChange={value=>revise({motion:value?newMod(value as Oscillation['mode'],s.fps*rate):undefined})}/>
       {mod&&<>
         <Slider name="周期" v={mod.period} min={1} max={Math.max(24,Math.min(600,q.len),mod.period)} step={1} unit="帧" on={(period,r)=>osc({period},r)}/>
         <Slider name="初相位" v={mod.phase} min={-360} max={360} unit="°" on={(phase,r)=>osc({phase},r)}/>
         <Slider name="衰减" v={mod.decay} min={0} max={30} step={.1} on={(decay,r)=>osc({decay},r)}/>
         {mod.mode==='noise'&&<Slider name="随机种子" v={mod.seed} min={0} max={999999} on={(seed,r)=>osc({seed},r)}/>}
         <strong className="rig-sep">振幅</strong>
         <Slider name="水平振幅" v={mod.x*100} min={-100} max={100} step={.1} unit="%" on={(v,r)=>osc({x:v/100},r)}/>
         <Slider name="垂直振幅" v={mod.y*100} min={-100} max={100} step={.1} unit="%" on={(v,r)=>osc({y:v/100},r)}/>
         <Slider name="缩放振幅" v={mod.scale*100} min={-95} max={95} step={.1} unit="%" on={(v,r)=>osc({scale:v/100},r)}/>
         <Slider name="转动振幅" v={mod.rotation} min={-720} max={720} step={.1} unit="°" on={(rotation,r)=>osc({rotation},r)}/>
         <Slider name="透明波动" v={mod.opacity*100} min={-100} max={100} unit="%" on={(v,r)=>osc({opacity:v/100},r)}/>
       </>}
       <small>运动叠加在姿态曲线上，衰减越大，越快恢复到基础姿态。使用相同的随机种子可重复生成一致的摆动。</small>
     </>:tab==='expr'?<Modulation key={q.id} q={q} s={s} p={p} frame={frame} start={start} rate={rate} revise={revise}/>:<>
       <strong>时间控制</strong>
       <div className="rig-ease"><span>总帧数</span><NumberBox value={q.len} min={1} max={1e8} label="控制层时长" unit="帧" onChange={n=>revise(growControl(q,Math.round(n)))}/></div>
       <div className="rig-ease"><span>结束后</span><Select label="控制层循环" items={[[ 'once','保持结束姿态'],['cycle','从头循环'],['ping','往返循环']]} value={q.repeat||'once'} onChange={v=>revise({repeat:v==='once'?undefined:v as 'cycle'|'ping'})}/></div>
       {guide&&reference&&<>
        <strong className="rig-sep ellipsis">当前图层　{clipName(guide)}</strong>
        <Slider name="时间偏移" v={reference.offset} min={Math.min(-q.len,reference.offset)} max={Math.max(q.len*2,reference.offset)} step={1} unit="帧" on={(offset,r)=>{
          const map=new Map(clips)
          map.set(guide.id,{...guide,bindings:line(guide).map(b=>b===reference?{...b,offset}:b)})
          update({clips:map,id},r)
        }}/>
        <Slider name="播放倍率" v={rate} min={Math.min(.1,rate)} max={Math.max(8,rate)} step={.05} unit="×" on={(rate,r)=>{
          const map=new Map(clips)
          map.set(guide.id,{...guide,bindings:line(guide).map(b=>b===reference?{...b,rate}:b)})
          update({clips:map,id},r)
        }}/>
        <small>选中左侧图层后，可以单独改变它的动画进度。偏移和倍率只作用于控制层，不改变原声和视频速度。</small>
       </>}
       <strong className="rig-sep">借用图层运动</strong>
       {source?<><Select value={source.id} label="运动来源" items={pathSources.map(({c})=>[c.id,clipName(c)])} onChange={C}/><Button icon={Route} onClick={capture}>提取为控制路径</Button>
        <small>将来源的位置、旋转和缩放关键帧按时间比例映射到本层。来源不随之后的调整改变。</small></>:<small>选用含两个以上关键帧的图层，可将跟踪路径带给其他图层。</small>}
     </>}
    </>}
   </div>
  </div>
 </Modal>
}
