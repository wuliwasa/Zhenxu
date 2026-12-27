
import React,{useState,useRef,useLayoutEffect,useEffect} from 'react'
import {Circle,Square,PenTool,ChevronUp,ChevronDown,Trash2,Eye,EyeOff,Plus,Copy,StepBack,StepForward,Diamond,Undo2,Redo2,Move,Minus,Maximize,ScanLine,Redo,ZoomIn,ZoomOut} from 'lucide-react'
import {type Clip,type Asset,active,findClip,mediaBy,clamp,curveNames,tc,makeClip} from '../core/model'
import {type Roto,type Knot,type Pose,layer,operations,contour,pt,cubic,circle,rectangle,svgPath,insertNode,moveKnot,setContour,validRoto,fromMask,dot} from '../core/roto'
import {surface} from '../core/layers'
import {useMovement,type OutlineTrack} from '../core/outline-flow'
import {edit,useProject,use,run,running,close,gotoFrame,toast,set,fail} from './store'
import {drag,Icon,Button,Switch,Modal,Footer,Tabs,NumberBox,Text,Select} from './common'
import {PathArea,FramePicker,sourceAt} from './tracking'
import {Outline} from './contour'
import './roto.css'

type State={layers:Roto[];index:number;convert:boolean}
const pc=(v:number)=>v*100+'%'
const pos=(k:Knot,j=0)=>({left:pc(k[j]),top:pc(k[j+1])})
type View='contour'|'matte'|'clean'
function Coverage({layers,f,view,ratio}:{layers:Roto[];f:number;view:View;ratio:number}){
 const ref=useRef<HTMLCanvasElement>(null),tool=useRef<Outline|null>(null)
 useLayoutEffect(()=>{
   if(!ref.current||!layers.some(m=>!m.off))return
   const g=ref.current.getContext('2d')!,w=Math.min(1440,Math.round(880*ratio)),h=Math.max(1,Math.round(w/ratio))
   ref.current.width=w;ref.current.height=h;tool.current??=new Outline()
   const src=tool.current.render(layers,w,h,f)
   g.fillStyle=view==='matte'?'black':'rgba(2,7,10,.67)'
   g.fillRect(0,0,w,h)
   if(view!=='matte')g.globalCompositeOperation='destination-out'
   g.drawImage(src,0,0)
 },[layers,f,view,ratio])
 return !layers.some(m=>!m.off)?null:<canvas ref={ref} className="rt-cover"/>
}
export function RotoDialog({id}:{id:string}){
 const p=useProject(),s=active(p),hit=findClip(s,id),a=hit?.c.adjustment?surface(s.w,s.h):mediaBy(p,hit?.c.asset)
 if(!a||!hit||hit.c.type!=='video'||hit.c.locked||hit.track.locked)return <Modal title="分层蒙版">请先选择未锁定的画面片段。</Modal>
 return <Editor key={id} c={hit.c} a={a} fps={s.fps}/>
}
function Editor({c,a,fps}:{c:Clip;a:Asset;fps:number}){
 const [origin]=useState(()=>JSON.stringify(c)),stale=origin!==JSON.stringify(c)
 const [f,F]=useState(sourceAt(c)),[node,N]=useState(-1),[view,V]=useState<View>('contour')
 const [stamp,S]=useState<State>({layers:c.roto||[],index:0,convert:false})
 const [past,P]=useState<State[]>([]),[future,R]=useState<State[]>([])
 const [ghost,G]=useState(false),[auto,A]=useState(false),[draft,D]=useState<Knot[]|undefined>(),[busy,B]=useState(false)
 const [zoom,Z]=useState(1),[pan,H]=useState([0,0])
 const {layers,index,convert}=stamp
 const m=layers[index] as Roto|undefined
 const p=useProject(),tasks=use('tasks')
 const [job,J]=useState(''),[sent,T]=useState(''),[loading,L]=useState(false)
 const [direction,U]=useState('both'),[flex,X]=useState(false)
 const task=tasks.find(q=>q.id===job),pending=loading||!!task&&running(task)
 const result=task?.result?.outline as OutlineTrack|undefined
 const solve=async()=>{
    L(true);J('');T(JSON.stringify([index,m]))
    const id=await run('roto',{id:c.id,revision:p.revision,sequence:p.active,at:f,layer:m,direction,flex})
    J(id||'');L(false)
 }
 const stop=()=>{if(job&&pending)void run('task',{id:job,action:'cancel'})}
 const cancel=()=>{stop();close()}
 const useTrack=()=>{
    if(!result||!m||stale||sent!==JSON.stringify([index,m]))return toast('此轮廓已更改，请重新跟踪',true)
    try{
       patch({keys:useMovement(m,result,c.len)})
       go(result.warnings[0]??result.anchor);A(true);T('used');N(-1);V('contour')
    }catch(e){fail(e)}
 }
 const keys=m?.keys||[],target=keys.find(k=>k.f===f)
 const prev=keys.findLast(k=>k.f<f),next=keys.find(k=>k.f>f)
 const now=target||prev||next
 const nodes=m?contour(m.keys,f):[]
 const active=nodes[node]
 const ratio=a.w*(1-c.crop.l-c.crop.r)/(a.h*(1-c.crop.t-c.crop.b))
 const go=(v:number)=>F(clamp(v,0,c.len-1))
 const change=(v:State,record=true)=>{
    if(record){P(q=>[...q.slice(-59),stamp]);R([])}
    S(v)
 }
 const restore=(redo=false)=>{
    if(draft){if(!redo)D(draft.length?draft.slice(0,-1):undefined);return}
    const data=redo?future:past,last=data.at(-1)
    if(last){(redo?P:R)(q=>[...q,stamp]);(redo?R:P)(q=>q.slice(0,-1));S(last);N(-1)}
 }
 const patch=(value:Partial<Roto>,save=true)=>{
    change({...stamp,layers:layers.map((row,i)=>i===index?{...row,...value}:row)},save)
 }
 const poses=(nodes:Knot[])=>auto||keys.length>1?setContour(keys,f,nodes):[{...keys[0],nodes}]
 const add=(shape:Knot[],name:string)=>{
    const value=layer(name+' '+(layers.length+1),shape,'add',f)
    change({...stamp,layers:[...layers,value],index:layers.length});N(-1);V('contour');D(undefined)
 }
 const adopt=()=>{
    try{
       const value=fromMask(c,true)
       change({layers:[...layers,value],index:layers.length,convert:true});N(-1);V('contour')
    }catch(e){toast((e as Error).message,true)}
 }
 const choose=(i:number)=>{S({...stamp,index:i});N(-1);D(undefined);V('contour')}
 const copy=()=>{
    if(m){change({...stamp,layers:[...layers,{...m,name:(m.name+' 副本').slice(0,60)}],index:layers.length});N(-1)}
 }
 const remove=()=>{
    change({...stamp,layers:layers.filter((_,i)=>i!==index),index:Math.max(0,index-1)})
    N(-1)
 }
 const reorder=(j:number)=>{
    const ordered=[...layers];ordered.splice(j,0,...ordered.splice(index,1))
    change({...stamp,layers:ordered,index:j})
 }
 const insert=(i:number)=>{
    if(nodes.length>=96)return toast('每层可编辑 3 至 96 个点',true)
    patch({keys:keys.map(k=>({...k,nodes:insertNode(k.nodes,i)}))});N(i+1)
 }
 const drop=(i:number)=>{
    if(nodes.length<=3)return toast('闭合轮廓至少需要三个顶点',true)
    patch({keys:keys.map(k=>({...k,nodes:k.nodes.filter((_,j)=>j!==i)}))});N(-1)
 }
 const smooth=(i:number,clear=false)=>{
    const a=nodes[i],l=nodes[(i+nodes.length-1)%nodes.length],r=nodes[(i+1)%nodes.length]
    const k=clear?dot(a[0],a[1]):cubic(a[0],a[1],(r[0]-l[0])/6,(r[1]-l[1])/6)
    patch({keys:poses(nodes.map((x,j)=>i===j?k:x))})
 }
 const viewScale=(v:number)=>{Z(v);if(v===1)H([0,0])}
 const handleDrag=(e:React.PointerEvent,i:number,j=0)=>{
    if(e.button!==0||!m||draft)return
    e.stopPropagation()
    const bounds=(e.currentTarget as HTMLElement).closest('.track-picture')!.getBoundingClientRect()
    N(i)
    const project=(event:PointerEvent)=>{
       let dx=(event.clientX-e.clientX)/bounds.width,dy=(event.clientY-e.clientY)/bounds.height
       if(event.shiftKey){if(Math.abs(dx*bounds.width)>Math.abs(dy*bounds.height))dy=0;else dx=0}
       if(i===-1)return nodes.map(k=>moveKnot(k,dx,dy))
       const next=[...nodes],p=nodes[i]
       if(j===0&&!event.altKey)next[i]=moveKnot(p,dx,dy)
       else{
          const slot=j||4,b=[...p] as Knot
          b[slot]+=dx;b[slot+1]+=dy
          if(!j||!event.altKey){const r=6-slot;b[r]=2*p[0]-b[slot];b[r+1]=2*p[1]-b[slot+1]}
          next[i]=b
       }
       return next
    }
    let moved=false
    drag(e,v=>{
       if(!moved&&Math.hypot(v.clientX-e.clientX,v.clientY-e.clientY)<2)return
       moved=true;patch({keys:poses(project(v))},false)
    },(v,cancel)=>{
       if(cancel||!moved){S(stamp);return}
       patch({keys:poses(project(v))})
    },i<0?'move':'crosshair')
 }
 const draw=(e:React.PointerEvent<HTMLDivElement>)=>{
    if(e.button===1||e.button===0&&(e.ctrlKey||e.metaKey)){
       drag(e,v=>H([pan[0]+v.clientX-e.clientX,pan[1]+v.clientY-e.clientY]),undefined,'grabbing');return
    }
    if(e.button!==0)return
    if(!draft){N(-1);return}
    if(draft.length>=96)return toast('轮廓最多 96 个点',true)
    const r=e.currentTarget.getBoundingClientRect()
    const x=clamp((e.clientX-r.left)/r.width,0,1),y=clamp((e.clientY-r.top)/r.height,0,1)
    D([...draft,dot(x,y)])
    drag(e,v=>D([...draft,cubic(x,y,(v.clientX-e.clientX)/r.width,(v.clientY-e.clientY)/r.height)]),(_,cancel)=>{if(cancel)D(draft)},'crosshair')
 }
 const finish=()=>{if(draft&&draft.length>=3)add(draft,'钢笔')}
 const scale=(percent:number)=>{
    const middle=[0,1].map(i=>nodes.reduce((n,k)=>n+k[i]/nodes.length,0))
    patch({keys:poses(nodes.map(p=>p.map((v,i)=>middle[i%2]+(v-middle[i%2])*percent) as Knot))})
 }
 const toggle=()=>{
    if(target){if(keys.length>1)patch({keys:keys.filter(k=>k.f!==f)})}
    else{patch({keys:setContour(keys,f)});A(true)}
 }
 useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement).matches('textarea,input[type=text],input[type=number]')||e.isComposing)return
      if(e.ctrlKey||e.metaKey){
         if(['z','y'].includes(e.key.toLowerCase())){e.preventDefault();restore(e.shiftKey||e.key.toLowerCase()==='y')}
         return
      }
      if(draft&&e.key==='Enter'){e.preventDefault();finish();return}
      if(draft&&e.key==='Escape'){e.preventDefault();e.stopPropagation();D(undefined);return}
      if((e.target as HTMLElement).matches('input,select'))return
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();go(f+(e.shiftKey?10:1)*(e.key==='ArrowRight'?1:-1))}
      if(e.key==='Delete'&&active&&!draft){e.preventDefault();drop(node)}
    }
    window.addEventListener('keydown',key,true);return ()=>window.removeEventListener('keydown',key,true)
 })
 const commit=async()=>{
    if(stale)return toast('原片段已变动，请重新打开分层蒙版。',true)
    if(!validRoto(layers,c.len))return toast('请检查轮廓范围及关键帧数量。',true)
    B(true)
    const patch={roto:layers.length?layers:undefined,...(convert?{mask:makeClip(undefined,0,fps).mask}:{})}
    try{if(await edit('调整分层蒙版',{op:'set',id:c.id,patch})){close();gotoFrame(c.start+f,[c.id]);set({right:'inspector'})}}finally{B(false)}
 }
 const marks=draft||nodes,matte=view==='matte',locked=!!draft,full=layers.length>=8
 const ease=JSON.stringify(now?.ease)
 const zoomed={'--rt-mag':zoom,'--rt-shift-x':pan[0]+'px','--rt-shift-y':pan[1]+'px'} as React.CSSProperties

 return <Modal title="分层蒙版" onCancel={cancel} wide="wide tracking-dialog roto-dialog" heading={<small className="ellipsis">裁剪后画面 · {a.name}</small>} footer={<Footer ok="应用分层蒙版" onCancel={cancel} busy={busy} disabled={locked||stale||pending} onOK={commit}
   left={<div className="row subtle rt-tip">{stale?'片段已变更，请重新打开':draft?'单击落点，按住拖出切线。单击首点或按 Enter 闭合。':'拖动轮廓可整体移动，双击顶点可平滑。按住 Alt 拖动可单独调节手柄。'}</div>}/>}>
 <div className="path-layout rt-layout" style={zoomed}>
  <div className="path-left">
   <div className="row rt-bar">
    <Icon icon={Undo2} disabled={!past.length&&!draft} title="撤销轮廓修改" onClick={()=>restore()}/>
    <Icon icon={Redo2} disabled={!future.length||locked} title="重做轮廓修改" onClick={()=>restore(true)}/>
    <i/>
    <Tabs small items={[[ 'contour','边线'],['matte','黑白'],['clean','净图']]} value={view} onChange={V}/>
    <span className="grow"/>
    <Switch checked={ghost} onChange={G} title="显示前后关键帧的轮廓">叠影</Switch>
    <i/>
    <Icon icon={ZoomOut} disabled={zoom<=1} title="缩小视图" onClick={()=>viewScale(zoom-.5)}/>
    <button title="复位视图" className="tc" onClick={()=>viewScale(1)}>{zoom*100}%</button>
    <Icon icon={ZoomIn} disabled={zoom>=5} title="放大视图 · 按 Ctrl 拖动平移" onClick={()=>viewScale(zoom+.5)}/>
   </div>
   <PathArea c={c} a={a} f={f} poly start={draw}>
    {view!=='clean'&&<Coverage layers={layers} f={f} view={view} ratio={ratio}/>}
    {(view==='contour'||draft)&&<>
     <svg className="rt-ink" viewBox="0 0 1000 1000" preserveAspectRatio="none">
       {ghost&&[prev,next].map((k,i)=>k&&<path key={i} d={svgPath(k.nodes)} stroke={i?'#fdaf68':'#8f9eff'} strokeDasharray="4 3"/>)}
       {layers.map((row,i)=>!row.off&&index!==i&&<path key={i} d={svgPath(contour(row.keys,f))} stroke="#b6bcbe9a" strokeDasharray="3 4"/>)}
       {!!marks.length&&<path d={svgPath(marks)} className={draft?'rt-pen':'rt-shape'} stroke={draft?'#ffd458':'#61ffc4'} strokeWidth="1.6" strokeDasharray={draft?'6 3':''} fill={draft?'none':'#51ffc00a'} onPointerDown={e=>{if(!draft&&!e.ctrlKey)handleDrag(e,-1)}}/>}
       {active&&!draft&&[2,4].map(j=><line key={j} x1={active[0]*1000} y1={active[1]*1000} x2={active[j]*1000} y2={active[j+1]*1000} stroke="#ffe087"/>)}
     </svg>
     {!draft&&nodes.map((k,i)=>{
       const mid=insertNode(nodes,i)[i+1]
       return <button key={'mid'+i} className="rt-mid" aria-label={'在第 '+(i+1)+' 段插入点'} title="保持形状，在全部关键帧插入顶点" style={pos(mid)} onPointerDown={e=>e.stopPropagation()} onClick={()=>insert(i)}>+</button>
     })}
     {marks.map((k,i)=><button key={i} className={'rt-dot'+(draft&&i===0?' first':!draft&&i===node?' active':'')} style={pos(k)} aria-label={'轮廓顶点 '+(i+1)}
        onPointerDown={e=>{if(draft){e.stopPropagation();if(i===0)finish()}else handleDrag(e,i)}}
        onContextMenu={e=>{e.preventDefault();if(!draft)drop(i)}} onDoubleClick={()=>{if(!draft)smooth(i)}}/>)}
     {active&&!draft&&[2,4].map(j=>Math.hypot(active[j]-active[0],active[j+1]-active[1])>.00005?<button key={j} className="rt-lever" style={pos(active,j)} aria-label={j===2?'入切线':'出切线'} onPointerDown={e=>handleDrag(e,node,j)}/>:null)}
    </>}
    {!m&&!draft&&<span className="rt-intro">从右侧添加轮廓</span>}
   </PathArea>
   <div className="rt-ticks">
    {keys.map(k=><button key={k.f} title={'跳到轮廓帧 '+(k.f+1)} aria-label={'轮廓帧 '+(k.f+1)} style={{left:pc(k.f/Math.max(1,c.len-1))}} className={k.f===f?'on':''} onClick={()=>go(k.f)}/>)}
    {result?.warnings.map(at=><span key={at} style={{left:pc(at/Math.max(1,c.len-1))}}/>)}
    <i style={{left:pc(f/Math.max(1,c.len-1))}}/>
   </div>
   <FramePicker c={c} f={f} on={go}/>
   <div className="row rt-key">
    {m&&!locked&&<>
      <Icon title="前一轮廓帧" icon={StepBack} disabled={!prev} onClick={()=>go(prev!.f)}/>
      <Icon title={target?'删除轮廓帧':'添加轮廓帧'} icon={Diamond} active={!!target} disabled={!!target&&keys.length===1} onClick={toggle}/>
      <Icon title="后一轮廓帧" icon={StepForward} disabled={!next} onClick={()=>go(next!.f)}/>
      <span className="subtle">{keys.length} 帧</span>
      <Select label="轮廓插值" value={Object.entries(curveNames).find(([,v])=>JSON.stringify(v[1])===ease)?.[0]||'custom'} items={[...Object.entries(curveNames).map(([k,v])=>[k,v[0]] as [string,string]),['custom','自定义']]}
       onChange={v=>{if(v!=='custom')patch({keys:keys.map(x=>x===now?{...x,ease:curveNames[v][1]}:x)})}}/>
      <span className="grow"/>
      <Switch title="多关键帧时始终开启" checked={auto||keys.length>1} disabled={keys.length>1} onChange={A}>自动加帧</Switch>
    </>}
    {!m&&!locked&&<small>可在任意帧开始。打开自动加帧，在新位置修改轮廓即可制作动画。</small>}
    {locked&&<small>已落 {draft!.length} 点 · 每层最多 96 个顶点，包含曲线手柄。</small>}
   </div>
  </div>
  <aside className="path-controls scroll rt-controls">
   <div className="between"><strong>轮廓列表</strong><small>先上后下　{layers.length} / 8</small></div>
   <div className="row rt-new">
    <Button className="smol" size={13} icon={Circle} disabled={locked||full} onClick={()=>add(circle(),'椭圆')}>椭圆</Button>
    <Button className="smol" size={13} icon={Square} disabled={locked||full} onClick={()=>add(rectangle(),'矩形')}>矩形</Button>
    <Button className={'smol'+(locked?' primary':'')} size={13} icon={PenTool} disabled={full} onClick={()=>{D(draft?undefined:[]);V('contour');N(-1)}}>{draft?'取消':'钢笔'}</Button>
   </div>
   {draft?<Button className="primary smol" disabled={draft.length<3} onClick={finish}>闭合轮廓</Button>:<>
    {c.mask.shape!=='none'&&!convert&&<Button className="smol" disabled={full} onClick={adopt}>转入现有基础蒙版{c.mask.path?.length?'和轨迹':''}</Button>}
    {convert&&<small>应用时将基础蒙版改为路径。羽化按相近宽度换算。</small>}
    <div className="rt-list scroll">
      {layers.map((row,i)=><div key={i} className={'row'+(index===i?' chosen':'')}>
        <Icon className="tiny" size={14} title={(row.off?'显示':'隐藏')+row.name} icon={row.off?EyeOff:Eye} onClick={()=>change({...stamp,layers:layers.map((z,k)=>k===i?{...z,off:!z.off}:z)})}/>
        <button className="ellipsis" onClick={()=>choose(i)}>{row.name}</button>
        <small>{row.inverse?'反 · ':''}{operations[row.mode]}</small>
      </div>)}
      {!m&&<small>用钢笔勾勒物体，也可以叠加矩形和椭圆。将下一层设为减去即可挖空。</small>}
    </div>
    {m&&<>
     <div className="row tight">
       <Text label="轮廓名称" value={m.name} limit={48} onCommit={name=>patch({name:name.trim()||'蒙版'})}/>
       <Icon title="上移轮廓" className="tiny" icon={ChevronUp} size={15} disabled={!index} onClick={()=>reorder(index-1)}/>
       <Icon title="下移轮廓" className="tiny" icon={ChevronDown} size={15} disabled={index>=layers.length-1} onClick={()=>reorder(index+1)}/>
       <Icon icon={Copy} title="复制轮廓" className="tiny" size={14} disabled={full} onClick={copy}/>
       <Icon icon={Trash2} title="移除轮廓" className="tiny" size={14} onClick={remove}/>
     </div>
     <div className="row"><Select label="轮廓运算" value={m.mode} items={Object.entries(operations)} onChange={v=>patch({mode:v as Roto['mode']})}/><Switch checked={m.inverse} onChange={inverse=>patch({inverse})}>反选</Switch></div>
     <div className="between">不透明度<NumberBox label="轮廓不透明度" unit="%" value={m.opacity*100} min={0} max={100} onChange={v=>patch({opacity:v/100})}/></div>
     <div className="between">羽化<NumberBox label="轮廓羽化" value={m.feather*100} unit="%" min={0} max={20} step={.1} onChange={v=>patch({feather:v/100})}/></div>
     <hr/>
     {a.kind==='video'&&!c.freeze&&!c.adjustment&&c.len>1&&<>
       <div className="row"><Select label="轮廓跟踪方向" value={direction} disabled={pending} items={[[ 'both','双向'],['before','向前'],['after','向后']]} onChange={U}/><Switch checked={flex} disabled={pending} onChange={X}>局部形变</Switch></div>
       <Button className="smol" icon={ScanLine} disabled={stale||!!m.off} onClick={pending?stop:solve}>{pending?'取消跟踪 · '+Math.round((task?.progress||0)*100)+'%':result?'重新跟踪轮廓':'跟踪轮廓'}</Button>
       {result&&<>
          <small>{result.samples} 个采样位置 · {result.keys.length} 帧 · 平均置信度 {Math.round(100*result.confidence)}%。{result.warnings.length>0?'低置信度或失跟已标红，失跟时沿用最近位置。':''}</small>
          {result.warnings.length>0&&<button className="link" onClick={()=>go(result.warnings.find(t=>t>f)??result.warnings[0])}>复核跟踪 · {result.warnings.length} 处</button>}
          {sent!=='used'&&<Button className="primary smol" disabled={sent!==JSON.stringify([index,m])} onClick={useTrack}>采用轨迹 · 替换范围内关键帧</Button>}
       </>}
       {!pending&&!result&&<small>{task?.state==='error'?task.detail:'从当前帧跟踪轮廓内的细节。请选择清晰、有纹理的区域。'}</small>}
       <hr/>
     </>}
     <div className="between"><strong>{active?'顶点 '+(node+1):'调整轮廓'}</strong><div className="row tight"><Icon title="轮廓缩小 5%" icon={Minus} className="tiny" onClick={()=>scale(.95)} size={14}/><Icon title="轮廓放大 5%" icon={Plus} className="tiny" onClick={()=>scale(1.05)} size={14}/></div></div>
     <div className="row rt-new">
       <Button className="smol" disabled={!active} onClick={()=>smooth(node)}>平滑</Button>
       <Button className="smol" disabled={!active} onClick={()=>smooth(node,true)}>折角</Button>
       <Button className="smol" disabled={!active||nodes.length<=3} onClick={()=>drop(node)}>删点</Button>
     </div>
     <small>点击线段中点可在所有关键帧插入顶点。删除顶点也会同步到其它帧。</small>
    </>}
   </>}
  </aside>
 </div>
 </Modal>
}
