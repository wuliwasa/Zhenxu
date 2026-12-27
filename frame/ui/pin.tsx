import React,{useLayoutEffect,useRef,useState} from 'react'
import {Scan,ArrowLeft,ArrowRight,Diamond,Trash2,StepBack,StepForward,RotateCcw,Undo,Eye,Plus,Box,Grid2x2} from 'lucide-react'
import {type Clip,type Asset,type Sequence,active,findClip,mediaBy,tc,clamp,atKey,dimensions,fades,curveNames} from '../core/model'
import {type Pin,type Quad,quadAt,flat,projection,validPins,homography,projectPoint,changePin} from '../core/pin'
import {commitPlane,type PlaneResult} from '../core/plane'
import {surface} from '../core/layers'
import {use,useProject,run,running,fail,state,close,set,setDraft,gotoFrame,edit,toast} from './store'
import {Icon,Button,Modal,Select,Footer,NumberBox,Switch,drag,useResize} from './common'
import {mirrorOutput} from './compositor'
import {clock} from './clock'
import './pin.css'
const names=['左上','右上','右下','左下']
export function PinDialog({id}:{id:string}){
 const p=useProject(),s=active(p),row=findClip(s,id),a=row?.c.adjustment?surface(s.w,s.h):mediaBy(p,row?.c.asset)
 if(!row||!a||row.c.type!=='video'||row.c.locked||row.track.locked)return <Modal title="四角透视">请选择未锁定的画面片段。</Modal>
 if(row.track.hidden||row.c.hidden)return <Modal title="四角透视">请先显示轨道和画面片段，再调节角点。</Modal>
 return <PinEdit key={id} c={row.c} a={a} s={s}/>
}
function PinEdit({c,a,s}:{c:Clip;a:Asset;s:Sequence}){
 const ref=useRef<HTMLDivElement>(null),area=useResize(ref),canvas=useRef<HTMLCanvasElement>(null)
 const [original]=useState(clock.frame),[start]=useState(c)
 const [f,F]=useState(clock.frame>=c.start&&clock.frame<c.start+c.len?clock.frame-c.start:0)
 const [pins,P]=useState<Pin[]>(c.pins||[]),[index,I]=useState(0),[peek,B]=useState(false),[grid,G]=useState(true)
 const [msg,M]=useState(''),[undo,U]=useState<Pin[][]>([]),[auto,A]=useState(!!c.pins?.length&&c.pins.length>1)
 const [tilt,T]=useState([0,0,2.8])
 const p=useProject(),tasks=use('tasks')
 const z=s.tracks.findIndex(t=>t.clips.some(x=>x.id===c.id))
 const backs=s.tracks.slice(z+1).filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(x=>!x.hidden&&!x.freeze&&x.start<c.start+c.len&&x.start+x.len>c.start&&mediaBy(p,x.asset)?.kind==='video').map(x=>({clip:x,label:t.name+' · '+x.name})))
 const [bg,S]=useState(backs.find(x=>x.clip.start<=c.start+f&&c.start+f<x.clip.start+x.clip.len)?.clip.id||backs[0]?.clip.id||'')
 const [job,J]=useState(''),[sent,V]=useState(''),[loading,L]=useState(false)
 const task=tasks.find(t=>t.id===job),pending=loading||!!task&&running(task),plane=task?.result?.plane as PlaneResult|undefined
 const back=backs.find(x=>x.clip.id===bg)?.clip
 const available=back&&back.start<=c.start+f&&back.start+back.len>c.start+f
 const [origin]=useState(()=>JSON.stringify(c))
 const stale=start!==c&&JSON.stringify(c)!==origin
 const q=quadAt(pins,f),cur=pins.find(k=>k.f===f),prev=pins.findLast(k=>k.f<f),next=pins.find(k=>k.f>f)
 const w=Math.max(1,Math.min(area.w-40,(area.h-40)*s.w/s.h)),h=w*s.h/s.w,d=dimensions(c,a,s.w,s.h),k=atKey(c,f),fd=fades(c,f)
 const radius=k.rotation*Math.PI/180,co=Math.cos(radius),sn=Math.sin(radius)
 const cx=(k.x+fd.slide)*w,cy=k.y*h,bw=d.w*w/s.w*k.scale*fd.zoom,bh=d.h*h/s.h*k.scale*fd.zoom
 const pos=(i:number,j:number)=>[cx+(i-.5)*bw*co-(j-.5)*bh*sn,cy+(i-.5)*bw*sn+(j-.5)*bh*co]
 const xy=[0,2,4,6].map(i=>pos(q[i],q[i+1]))
 const H=homography(q),line=(x:number,y:number)=>{const [u,v]=projectPoint(H,x,y);return pos(u,v).join(',')}
 useLayoutEffect(()=>{
  set({source:undefined})
  const un=mirrorOutput(src=>{
    const view=canvas.current
    if(!view)return
    const z=Math.min(1,1560/Math.max(src.width,src.height)),w=Math.round(src.width*z),h=Math.round(src.height*z)
    if(view.width!==w||view.height!==h){view.width=w;view.height=h}
    view.getContext('2d')!.drawImage(src,0,0,w,h)
  })
  return ()=>{un();setDraft()}
 },[])
 useLayoutEffect(()=>{
    if(stale)return
    const draft={...c,rig:undefined,pins:pins.length?pins:undefined}
    if(peek){draft.opacity*=.44;draft.keys=draft.keys.map(k=>({...k,opacity:k.opacity*.44}))}
    set({draft});clock.seek(c.start+f)
 },[c,pins,f,peek,stale])
 const record=()=>U(rows=>[...rows.slice(-29),pins])
 const update=(list:Pin[],remember=true)=>{
   if(list.length&&!validPins(list,c.len)){M('角点过近或运动中会翻面，请调整位置或增加过渡帧。');return}
   M('')
   if(remember)record()
   P(list)
 }
 const move=(q:Quad,remember=true)=>{
   const frame=auto||pins.length>1?f:pins[0]?.f??0
   update(changePin(pins,frame,q,pins.find(x=>x.f===frame)?.ease),remember)
 }
 const setVal=(i:number,v:number)=>{const a=q.slice();a[i]=clamp(v,0,1);move(a)}
 const startMove=(e:React.PointerEvent,i:number)=>{
   if(e.button!==0)return
   I(i);record()
   drag(e,p=>{
    const dx=p.clientX-e.clientX,dy=p.clientY-e.clientY
    const du=(dx*co+dy*sn)/bw,dv=(-dx*sn+dy*co)/bh
    const a=q.slice()
    if(p.shiftKey){
      const x=q.filter((_,i)=>i%2===0),y=q.filter((_,i)=>i%2===1)
      const tx=clamp(du,-Math.min(...x),1-Math.max(...x)),ty=clamp(dv,-Math.min(...y),1-Math.max(...y))
      for(let j=0;j<8;j++)a[j]=clamp(a[j]+(j%2?ty:tx),0,1)
    }else{
      a[2*i]=clamp(q[2*i]+du,0,1);a[2*i+1]=clamp(q[2*i+1]+dv,0,1)
    }
    move(a,false)
   },(_,cancel)=>{if(cancel)P(pins)},'crosshair')
 }
 const posFrame=(v:number)=>{F(clamp(Math.round(v),0,c.len-1));M('')}
 const setPlane=(i:number,v:number,remember=true)=>{
   const a=tilt.slice();a[i]=v;T(a);move(projection(d.w/d.h,a[0],a[1],a[2]),remember)
 }
 const cancelTask=()=>{if(pending&&job)void run('task',{id:job,action:'cancel'})}
 const solve=async()=>{
    M('');J('');L(true);V(JSON.stringify(pins))
    const x=await run('plane',{id:c.id,bg,at:f,quad:q,revision:p.revision,sequence:s.id})
    J(x||'');L(false)
 }
 const load=()=>{
    if(!plane||plane.revision!==p.revision||plane.sequence!==s.id||plane.source!==bg||sent!==JSON.stringify(pins)){M('图层或角点已改变，请重新跟踪。');return}
    try{const list=commitPlane(c,pins,plane);update(list);A(true);B(false);V('applied');posFrame(plane.missed[0]??plane.anchor)}catch(e){fail(e)}
 }
 const cancel=()=>{cancelTask();gotoFrame(original);close()}
 const save=async()=>{
   if(stale)return
   const r=await edit(pins.length?'修改四角透视':'清除四角透视',{op:'set',id:c.id,patch:{pins:pins.length?pins:undefined}})
   if(r){gotoFrame(c.start+f,[c.id],true);close()}
 }
 const label=Object.keys(curveNames).find(name=>JSON.stringify(curveNames[name][1])===JSON.stringify(cur?.ease))
 const insert=()=>{A(true);update(changePin(pins,f,q))}
 return <Modal title="四角透视" wide="pin-box wide" heading={<small className="ellipsis">{c.name}{c.rig&&!c.rig.off?' · 暂停该层运镜，先编辑层内透视':''}</small>} onCancel={cancel} footer={<Footer ok="应用透视" disabled={stale||pending} onCancel={cancel} onOK={save} left={<><Button className="smol" icon={Undo} disabled={!undo.length} onClick={()=>{M('');P(undo.at(-1)!);U(undo.slice(0,-1))}}>退一步</Button><Button className="smol" icon={RotateCcw} onClick={()=>{update([]);T([0,0,2.8]);A(false)}}>清除透视</Button><small className="pin-status">{stale?'片段已变化，请重开工具。':msg}</small><span className="grow"/></>}/>}>
 <div className="pin-root">
  <div className="pin-left">
   <div className="pin-stage" ref={ref}>
     <div className="pin-pic" style={{width:w,height:h}}>
       <canvas width="960" height="540" ref={canvas}/>
       <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className="pin-grid">
        <polygon points={xy.map(x=>x.join(',')).join(' ')} vectorEffect="non-scaling-stroke" stroke="#58ebcf" strokeWidth={1.5} fill="none"/>
        {grid&&[.25,.5,.75].map(d=><path key={d} d={`M${line(d,0)} L${line(d,1)} M${line(0,d)} L${line(1,d)}`} stroke="#fffd" strokeDasharray="3 4" strokeWidth=".8" fill="none"/>)}
       </svg>
       {xy.map(([x,y],i)=><button title={names[i]+'角点'} className={'pin-knob'+(index===i?' active':'')} key={i} style={{left:x,top:y}} onPointerDown={e=>startMove(e,i)} onKeyDown={e=>{
         if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return
         e.preventDefault();I(i)
         const horizontal=e.key==='ArrowLeft'||e.key==='ArrowRight',n=i*2+(horizontal?0:1)
         setVal(n,q[n]+(e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1)*(e.shiftKey?10:1)/(horizontal?d.w:d.h))
       }}>{i+1}</button>)}
     </div>
   </div>
   <div className="pin-play">
    <div className="pin-keys">
     {plane?.missed.map(x=><i key={x} className="plane-low" style={{left:100*x/Math.max(1,c.len-1)+'%'}}/>)}
     {pins.map(k=><button key={k.f} title={tc(c.start+k.f,s.fps)} className={k.f===f?'selected':''} onClick={()=>posFrame(k.f)} style={{left:100*k.f/Math.max(1,c.len-1)+'%'}}><Diamond size={12} fill="currentColor"/></button>)}
    </div>
    <input type="range" aria-label="定位透视帧" min={0} max={c.len-1} step={1} value={f} onChange={e=>posFrame(+e.target.value)}/>
    <div className="row"><Icon title="上一透视帧" icon={ArrowLeft} onClick={()=>posFrame(f-1)}/><time className="tc">{tc(c.start+f,s.fps)}</time><Icon title="下一透视帧" icon={ArrowRight} onClick={()=>posFrame(f+1)}/><span className="grow"/><Switch checked={grid} onChange={G}>网格</Switch><Switch checked={peek} onChange={B}>半透明对位</Switch></div>
   </div>
  </div>
  <div className="pin-side scroll">
    <div className="between"><h3>四角定位</h3><button className="link" onClick={()=>{T([0,0,2.8]);move(flat())}}>恢复矩形</button></div>
    <div className="pin-nums">
     {names.map((name,i)=><div key={name} className={'row'+(index===i?' active':'')}><button onClick={()=>I(i)}>{i+1}　{name}</button>{[0,1].map(j=><NumberBox key={j} label={name+(j?' Y':' X')} value={q[2*i+j]*100} min={0} max={100} unit="%" step={.1} onChange={v=>setVal(2*i+j,v/100)}/>)}</div>)}
    </div>
    <p className="hint">拖动四角贴合下层，按住 Shift 整体移动。坐标相对图层的原始边框。</p>
    <div className="between"><h3>透视关键帧</h3><Switch checked={pins.length>1||auto} disabled={pins.length>1} onChange={A}>自动加帧</Switch></div>
    <div className="row"><Icon title="上个关键帧" icon={StepBack} disabled={!prev} onClick={()=>posFrame(prev!.f)}/>
    <Button icon={cur?Trash2:Diamond} className="smol grow" onClick={()=>cur?update(pins.filter(k=>k!==cur)):insert()}>{cur?'删除此帧':'添加关键帧'}</Button>
    <Icon title="下个关键帧" icon={StepForward} disabled={!next} onClick={()=>posFrame(next!.f)}/></div>
    <div className="between"><small>共 {pins.length} 帧</small><Select label="透视插值" value={label||'custom'} disabled={!cur} items={[...Object.entries(curveNames).map(([k,[n]])=>[k,n] as [string,string]),...(!label?[['custom','自定义'] as [string,string]]:[])]} onChange={k=>update(changePin(pins,f,q,curveNames[k][1]))}/></div>
    {!c.adjustment&&<section className="pin-solve">
     <div className="between"><h3>平面跟踪</h3>{pending&&<small>{Math.round((task?.progress||0)*100)}%</small>}</div>
     {!backs.length?<small>将要跟踪的视频放在下方轨道，两个画面应在时间上重叠。</small>:<>
      <Select label="跟踪背景" value={bg} disabled={pending} items={backs.map(x=>[x.clip.id,x.label])} onChange={v=>{S(v);J('')}}/>
      <small>{!available?'播放头尚未进入两个图层的重叠区。':'把四角贴合下层的同一平面，再自动跟踪重叠区。优先选择有纹理、无遮挡的参考帧。'}</small>
      {pending?<Button className="smol" onClick={cancelTask}>停止跟踪</Button>:<Button icon={Scan} className="smol" disabled={stale||!available} onClick={solve}>{plane?'重新跟踪':'跟踪下层平面'}</Button>}
      {task?.state==='error'&&<small className="pin-status">{task.detail}</small>}
      {plane&&<>
       <small>{plane.count} 个采样位置 · {plane.keys.length} 个透视关键帧 · 平均置信度 {Math.round(100*plane.mean)}%</small>
       {plane.missed.length>0&&<><small className="pin-status">{plane.missed.length} 个采样位置需复核{plane.truncated?'，其中 '+plane.truncated+' 处碰到图层边界':''}。失去纹理会沿用上次的位置。</small><button className="link" onClick={()=>posFrame(plane.missed.find(x=>x>f)??plane.missed[0])}>下一处需复核</button></>}
       {sent==='applied'?<small className="accent">已载入，可逐帧调整后再应用。</small>:<Button className="smol sub" onClick={load}>载入跟踪结果</Button>}
      </>}
     </>}
    </section>}
    <h3>生成空间倾斜</h3>
    <div className="row">{[['左倾',-34,0],['右倾',34,0],['俯拍',0,42],['仰拍',0,-42]].map(([name,x,y])=><button className="btn smol grow" key={name} onClick={()=>{T([+y,+x,2.8]);move(projection(d.w/d.h,+y,+x,2.8))}}>{name}</button>)}</div>
    {['俯仰','偏航','距离'].map((label,i)=><div className="row pin-slider" key={i}><span>{label}</span><input className="grow" type="range" aria-label={'空间'+label} min={i===2?1.2:-78} max={i===2?10:78} step={i===2?.1:1} value={tilt[i]} onPointerDown={record} onChange={e=>setPlane(i,+e.target.value,false)}/><NumberBox label={label} value={tilt[i]} min={i===2?1.2:-78} max={i===2?10:78} step={i===2?.1:1} unit={i===2?'×':'°'} onChange={v=>setPlane(i,v)}/></div>)}
    <p className="hint">倾斜参数从矩形重新生成当前角点。多个关键帧之间按四角位置插值。</p>
  </div>
 </div></Modal>
}
