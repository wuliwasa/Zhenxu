import React,{useRef,useMemo,useState,useLayoutEffect} from 'react'
import {Camera,Undo,Eye,Diamond,ChevronLeft,ChevronRight,Play,Pause,RotateCcw,Grid2x2,Trash2,Plus,ChevronsUp,ChevronsDown,Maximize2,Scan,Box,Layers} from 'lucide-react'
import {active,mediaBy,clamp,end,uid,tc,curveNames,type Sequence,type Clip,type Track,type Project,findClip} from '../core/model'
import {bakeRig,asKeyframes,poseAt,params,withPose,limits,moves,presetPath,type LayerRig,type Path,type Pose,startingDepth,center,rigEligible,rigLayers,fillAmount,validRig} from '../core/rig'
import {useProject,set,state,getP,getS,close,edit,toast,fail} from './store'
import {Button,Modal,Icon,Select,Switch,NumberBox,drag,useResize} from './common'
import {clock,useFrame,useSpeed} from './clock'
import {mirrorOutput} from './compositor'
import './rig.css'
type Options={t:Track;c:Clip}
type Row={id:string;on:boolean;distance:number;enlarge:number;soft:number;rate:number;offset:number}
type Setup={path:Path;rows:Row[];preset:number}
const label={x:'横移',y:'升降',z:'推拉',yaw:'偏航',pitch:'俯仰',roll:'滚转',lens:'镜头倍率'}
export function RigDialog({id}:{id?:string}){
 const p=useProject(),s=active(p)
 const options=s.tracks.flatMap(t=>t.clips.filter(c=>rigEligible(t,c)))
 const anchor=options.find(x=>x.id===id)||(!id?options.find(x=>state.focus.includes(x.id))||options.find(x=>x.start<=clock.frame&&clock.frame<end(x)):undefined)
 if(!anchor)return <Modal title="分层运镜">请先选择未锁定的画面片段。可以选择多层视频、图片或图形。</Modal>
 return <Rig key={anchor.id} p={p} s={s} anchor={anchor}/>
}
function init(options:Options[],anchor:Clip,selected:string[]){
 const old=anchor.rig
 const any=selected.length>1
 const base=options.filter(({c})=>c===anchor||(old?c.rig?.path.link===old.path.link:any?selected.includes(c.id):!c.rig))
 const ids=new Set(base.map(x=>x.c.id))
 const start=Math.min(...base.map(x=>x.c.start)),stop=Math.max(...base.map(x=>end(x.c)))
 const path=old?.path||presetPath(stop-start,1)
 return {path,preset:old?-1:1,rows:options.map(({c},i)=>{
    const existing=c.rig?.path.link===old?.path.link?c.rig:undefined
    return {id:c.id,on:ids.has(c.id),distance:existing?.distance??startingDepth(i,options.length),enlarge:existing?.enlarge||1,soft:existing?.soft||0,
     offset:existing?.offset??(old?(c.start-anchor.start)*old.rate+old.offset:c.start-start),rate:existing?.rate||old?.rate||1}
 })}
}
function Slider({name,v,low,high,step,suffix,change}:{name:string;v:number;low:number;high:number;step:number;suffix:string;change:(v:number,remember?:boolean)=>void}){
 const drag=useRef(false)
 return <div className="rig-dial"><span>{name}</span><input aria-label={name+'滑杆'} type="range" min={low} max={high} value={v} step={step} onPointerDown={()=>{drag.current=false}} onInput={e=>{change(+e.currentTarget.value,!drag.current);drag.current=true}} onPointerUp={()=>drag.current=false} onKeyDown={()=>drag.current=false}/><NumberBox label={name} value={v} min={low} max={high} step={step} digits={2} unit={suffix} onChange={change}/></div>
}
function Rig({p,s,anchor}:{p:Project;s:Sequence;anchor:Clip}){
 const [original]=useState({f:clock.frame,in:clock.left,out:clock.right,loop:clock.repeat,selection:state.focus,source:state.source,version:p.revision})
 const [options]=useState(()=>rigLayers(s,anchor,clamp(original.f,anchor.start,end(anchor)-1),original.selection))
 const [initial]=useState(()=>init(options,anchor,original.selection))
 const [setup,T]=useState<Setup>(initial),[current,C]=useState(anchor.id)
 const [past,U]=useState<Setup[]>([]),[msg,M]=useState(''),[bypass,B]=useState(false),[grid,G]=useState(false)
 const [off,O]=useState(!!anchor.rig?.off)
 const [saving,S]=useState(false)
 const stage=useRef<HTMLDivElement>(null),image=useRef<HTMLCanvasElement>(null)
 const area=useResize(stage),stale=p.revision!==original.version
 const fitW=Math.max(1,Math.min(area.w-20,(area.h-16)*s.w/s.h)),fitH=fitW*s.h/s.w
 const start=Math.min(...options.map(x=>x.c.start)),stop=Math.max(...options.map(x=>end(x.c)))
 const focus=setup.rows.find(x=>x.id===anchor.id)!,data=setup.path,poses=data.poses
 const at=useFrame(),speed=useSpeed()
 const frame=clamp(Math.round(focus.offset+(at-anchor.start)*focus.rate),0,data.length-1)
 const pose=poseAt(poses,frame),prev=poses.findLast(x=>x.f<frame),next=poses.find(x=>x.f>frame),hit=poses.find(x=>x.f===frame)
 const member=setup.rows.find(x=>x.id===current)!,clip=options.find(x=>x.c.id===current)!.c
 const linked=setup.rows.filter(r=>r.on)
 const haveRig=linked.some(row=>options.find(z=>z.c.id===row.id)?.c.rig)
 const draft=useMemo(()=>{
   const map=new Map<string,Clip>()
   for(const [i,row] of setup.rows.entries()){
     if(!row.on)continue
     const {distance,enlarge,soft,offset,rate}=row
     const rig={distance,enlarge,soft,offset,rate,path:setup.path,off}
     map.set(row.id,{...options[i].c,rig:bypass?undefined:rig})
   }
   return map
 },[setup,options,bypass,off])
 useLayoutEffect(()=>{
   set({source:undefined})
   clock.left=start;clock.right=stop;clock.repeat=false;clock.seek(clamp(original.f,anchor.start,end(anchor)-1))
   const un=mirrorOutput(source=>{
     const dst=image.current
     if(!dst)return
     const z=Math.min(1,1560/Math.max(source.width,source.height)),w=Math.max(1,Math.round(source.width*z)),h=Math.max(1,Math.round(source.height*z))
     if(w!==dst.width||h!==dst.height){dst.width=w;dst.height=h}
     dst.getContext('2d')!.drawImage(source,0,0,w,h)
   })
   return ()=>{clock.stop();clock.left=original.in;clock.right=original.out;clock.repeat=original.loop;set({layers:undefined});clock.paint();un()}
 },[])
 useLayoutEffect(()=>{if(!stale){set({layers:draft});clock.paint()}},[draft,stale])
 const update=(delta:Partial<Setup>,remember=true)=>{
    M('')
    if(remember)U(q=>[...q.slice(-59),setup])
    T({...setup,...delta})
 }
 const row=(id:string,patch:Partial<Row>,remember=true)=>update({rows:setup.rows.map(x=>x.id===id?{...x,...patch}:x)},remember)
 const patch=(values:Partial<Pose>,remember=true)=>{
    if(speed)clock.stop()
    const q=withPose(poses,{...pose,...values})
    if(q.length>320){M('每组运镜最多 320 个机位关键帧。');return}
    update({path:{...data,poses:q},preset:-1},remember)
 }
 const setPoint=(q:number)=>clock.seek(clamp(anchor.start+Math.round((q-focus.offset)/focus.rate),start,stop-1))
 const preset=(index:number)=>update({path:presetPath(data.length,index,data.link),preset:index})
 const move=(evt:React.PointerEvent)=>{
   if(evt.button!==0)return
   clock.stop();U(q=>[...q.slice(-59),setup])
   drag(evt,e=>{
     const x=(e.clientX-evt.clientX)/fitW,y=(e.clientY-evt.clientY)/fitH
     patch(evt.altKey?{yaw:clamp(pose.yaw-x*32,-20,20),pitch:clamp(pose.pitch+y*28,-20,20)}:{x:clamp(pose.x-x,-.75,.75),y:clamp(pose.y-y,-.75,.75)},false)
   },(_,cancel)=>{if(cancel)T(setup)},'move')
 }
 const fill=()=>{
   const a=mediaBy(p,clip.asset),r=draft.get(clip.id)?.rig
   if(!a||!r){M('请先勾选图层并退出原片对照。');return}
   const amount=fillAmount(s,clip,a,r)
   if(!amount){M('这个角度无法稳定铺满，请减小偏移或角度。');return}
   row(clip.id,{enlarge:amount});M('已按外框取样，透明区域和蒙版需要另行复核。')
 }
 const save=async(mode:'rig'|'remove'|'bake')=>{
   if(saving||stale)return
   S(true)
   try{
     const ops=Array.from(draft.values()).map(c=>{
       if(mode==='remove')return {op:'set',id:c.id,patch:{rig:undefined}}
       const a=mediaBy(p,c.asset)!
       if(!a||!c.rig||!validRig(c.rig))throw Error('请核对图层、镜头和参数范围')
       if(mode==='bake')return {op:'set',id:c.id,patch:asKeyframes(s,c,a)}
       bakeRig(s,c,a)
       return {op:'set',id:c.id,patch:{rig:c.rig}}
     })
     if(await edit(mode==='remove'?'移除分层运镜':mode==='bake'?'运镜转为关键帧':'应用分层运镜',ops)){
        set({source:undefined});close();toast(mode==='bake'?'已转为各图层的动画与透视关键帧':'已更新 '+ops.length+' 个画面图层')
     }
   }catch(e){M((e as Error).message)}finally{S(false)}
 }
 const cancel=()=>{if(saving)return;clock.seek(original.f);set({source:original.source});close()}
 const easing=Object.entries(curveNames).find(([_,a])=>JSON.stringify(a[1])===JSON.stringify(pose.ease))?.[0]||'linear'
 const blocked=!!stale||saving||!linked.length
 const knob=(name:typeof params[number])=>{
    const m=['x','y','z'].includes(name)?100:1,lens=name==='lens'
    const step=m===100?.5:lens?.01:.2
    return <Slider key={name} name={label[name]} v={pose[name]*m} low={limits[name][0]*m} high={limits[name][1]*m} step={step} suffix={m===100?'%':lens?'×':'°'} change={(v,r)=>patch({[name]:v/m},r)}/>
 }
 return <Modal title="分层运镜" wide="xl rig-dialog" onCancel={cancel} heading={<small>透视摄像机　·　{linked.length} 个图层　·　{poses.length} 个机位关键帧</small>} footer={<>
   {haveRig&&<Button className="ghost" icon={Trash2} onClick={()=>save('remove')} disabled={blocked}>移除运镜</Button>}
   <small title={msg} className="ellipsis">{stale?'工程已有变化，请重新打开镜头设置。':msg||'保留各图层原有关键帧。转为关键帧后可以分层精修。'}</small>
   <span className="grow"/>
   <Button onClick={cancel} disabled={saving}>取消</Button>
   <Button disabled={blocked||bypass||off} onClick={()=>save('bake')}>转为关键帧</Button>
   <Button disabled={blocked||bypass} className="primary" onClick={()=>save('rig')}>{off?'保存并停用':'应用运镜'}</Button>
 </>}>
 <div className="rig-main">
  <div className="rig-left">
   <div className="rig-toolbar">
     <Icon icon={Undo} title="撤销上一步运镜调整" disabled={!past.length} onClick={()=>{T(past.at(-1)!);U(past.slice(0,-1))}}/>
     <Icon icon={RotateCcw} title="还原打开时的参数" onClick={()=>update(initial)}/>
     <Button className={'smol '+(bypass?'active':'')} icon={Eye} onClick={()=>B(!bypass)}>{bypass?'返回运镜':'原构图'}</Button>
     <span className="grow"/><small>拖动平移　Alt 拖动转向</small>
     <Icon icon={Grid2x2} title="九宫格参考线" active={grid} onClick={()=>G(!grid)}/>
   </div>
   <div ref={stage} className="rig-stage">
     <div style={{width:fitW,height:fitH}} onPointerDown={move} className={grid?'gridshow':''}>
       <canvas width={640} height={360} ref={image}/>
       {(bypass||off)&&<span>{bypass?'原始构图':'运镜已停用'}</span>}
     </div>
   </div>
   <div className="rig-play">
     <Icon icon={speed?Pause:Play} title={speed?'暂停运镜':'播放运镜'} onClick={clock.toggle}/>
     <time className="tc">{tc(at,s.fps)}</time>
     <div className="rig-time">
       <input aria-label="运镜时间" type="range" min={0} max={Math.max(1,data.length-1)} value={frame} onChange={e=>setPoint(+e.target.value)}/>
       {poses.map(q=><button key={q.f} aria-label={'机位 '+q.f} title={'机位 '+q.f} style={{left:100*q.f/Math.max(1,data.length-1)+'%'}} className={q.f===frame?'on':''} onClick={()=>setPoint(q.f)}/>)}
     </div>
     <Icon title="上个机位" icon={ChevronLeft} disabled={!prev} onClick={()=>prev&&setPoint(prev.f)}/>
     <Icon title={hit?'删除本帧机位':'添加本帧机位'} active={!!hit} disabled={!!hit&&poses.length<2} icon={Diamond} onClick={()=>hit?update({path:{...data,poses:poses.filter(v=>v.f!==hit.f)},preset:-1}):patch({})}/>
     <Icon title="下个机位" icon={ChevronRight} disabled={!next} onClick={()=>next&&setPoint(next.f)}/>
   </div>
   <div className="rig-layers">
     <div className="between"><strong>参与运镜的图层</strong><small>负值在近处，正值在远处。图层顺序不变。</small></div>
     <div className="rig-list scroll">
     {options.map(({t,c},i)=>{
       const item=setup.rows[i]
       return <div key={c.id} className={'rig-row '+(current===c.id?'chosen':'')} onClick={()=>C(c.id)}>
        <Switch checked={item.on} onChange={on=>row(c.id,{on})}><span className="ellipsis" title={c.name}>{t.name} · {c.name}</span></Switch>
        <small>{item.distance<-.05?'近景':item.distance>.33?'远景':'中景'}</small>
        <input aria-label={'图层距离 '+(i+1)} type="range" min={-.45} max={3} step={.01} value={item.distance} disabled={!item.on} onPointerDown={()=>{C(c.id);U(q=>[...q.slice(-59),setup])}} onChange={e=>row(c.id,{distance:+e.target.value},false)}/>
        <NumberBox label={'图层纵深 '+(i+1)} min={-.45} max={3} step={.05} value={item.distance} disabled={!item.on} onChange={distance=>row(c.id,{distance})}/>
       </div>
     })}</div>
   </div>
  </div>
  <div className="rig-side scroll">
    <div className="between"><strong className="row"><Camera size={16}/> 摄像机</strong><Switch checked={!off} onChange={v=>O(!v)}>启用</Switch></div>
    <Select label="运镜预设" value={setup.preset} items={[...setup.preset<0?[[-1,'自定义运动'] as [number,string]]:[],...moves.map(([name],i)=>[i,name] as [number,string])]} onChange={v=>preset(+v)}/>
    <div className="between"><small>第 {frame} 帧　{hit?'机位关键帧':'调节参数自动加帧'}</small><button className="link" onClick={()=>patch(center(frame))}>机位归零</button></div>
    {params.map(knob)}
    <div className="rig-ease"><span>过渡</span><Select label="机位插值" value={easing} items={Object.entries(curveNames).map(([id,a])=>[id,a[0]])} onChange={v=>patch({ease:curveNames[v]?.[1]})}/></div>
    <div className="between rig-sep"><strong className="row"><Layers size={16}/> 图层</strong><button className="link" onClick={fill}>取样铺满画布</button></div>
    <span className="ellipsis subtle" title={clip.name}>{clip.name}</span>
    <Slider name="预放大" v={member.enlarge*100} low={10} high={400} step={1} suffix="%" change={(v,r)=>row(member.id,{enlarge:v/100},r)}/>
    <Slider name="虚焦" v={member.soft} low={0} high={50} step={.2} suffix="px" change={(soft,r)=>row(member.id,{soft},r)}/>
    <small>机位在勾选图层间联动，纵深、放大与虚焦可分开调整。取样铺满只测算外框，透明和蒙版区域请看合成画面。</small>
  </div>
 </div>
 </Modal>
}
