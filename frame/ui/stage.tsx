import React,{useState,useMemo,useRef,useEffect,useLayoutEffect} from 'react'
import {Play,Pause,SkipBack,StepBack,StepForward,EyeOff,Eye,Plus,X,Lock,Unlock,ArrowUp,ArrowDown,Trash2,RotateCcw,Copy,Undo2,Redo2,Diamond,Save,Layers,LoaderCircle,Shapes,Sparkles,PenTool} from 'lucide-react'
import {active,clamp,findClip,mediaBy,tc,fpsText} from '../core/model'
import {type Program,type Element,type Pose,stageDimensions,retimeLayer,validStage,stretch,keyOn} from '../core/stage'
import {stagePresets,preset,presetParts,atmospheres,drawings,type Preset} from '../core/stage-presets'
import {Button,Modal,Icon,Switch,NumberBox,Text,Select,Tabs,drag} from './common'
import {state,set,use,useProject,run,close,fail,getS,pointTo,toast} from './store'
import {moveShapeKey} from '../core/morph'
import {LetterFields,LayerFields,DesignFields,MotionFields,type Patch,poseAt} from './stage-fields'
import {PreviewCard,StageView} from './stage-view'
import {clock} from './clock'
import './stage.css'
type Template={id:string;name:string;w:number;h:number;layers:number;duration:number;updated:number}
type Selection={doc:Program;i:number}
type History={past:Selection[];future:Selection[];stamp:number;label?:string}
type Section='particle'|'drawing'|'saved'
type Panel='style'|'animate'|'layer'|'letters'
const protect=(d:Program)=>d.layers.some(x=>x.locked)
function visualFrame(k:Preset,fps:number,n:number){
 const time=({blow:.3,paper:.66} as Record<string,number>)[k]
 return clamp(Math.floor(time?time*fps:n*.4),0,n-1)
}
export function StageDialog({id}:{id?:string}){
 const p=useProject(),[base]=useState(p),seq=active(base)
 const c=id?findClip(seq,id)?.c:undefined,existing=c&&mediaBy(base,c.asset)?.art
 const [start]=useState(c?.start??(seq.in!=null&&seq.out!=null?seq.in:clock.frame))
 const [initial]=useState<Program>(()=>{
   const size=stageDimensions(seq.w,seq.h,0),frames=clamp(seq.in!=null&&seq.out!=null?seq.out-seq.in:Math.round(seq.fps*4),1,21600)
   return existing||preset('snow',{...size,frames,fps:seq.fps})
 })
 const [selection,R]=useState<Selection>({doc:initial,i:0})
 const history=useRef<History>({past:[],future:[],stamp:0})
 const live=useRef(selection)
 const {doc:d,i}=selection,row=d.layers[i]
 const [section,A]=useState<Section>(row.type==='emitter'?'particle':'drawing'),[panel,S]=useState<Panel>('style')
 const [edit,E]=useState(false),[write,W]=useState(false),[show,V]=useState(true),[bg,G]=useState('dark')
 const [message,M]=useState(''),[saved,H]=useState<Template[]>([]),[remove,F]=useState('')
 const [playing,B]=useState(false),[frame,P]=useState(existing&&c?clamp(Math.round((c.offset+(clock.frame-c.start)*c.speed/seq.fps)*initial.fps),0,initial.frames-1):Math.floor(initial.frames*.4))
 const [job,J]=useState(''),tasks=use('tasks')
 const task=tasks.find(t=>t.id===job),busy=!!job
 const stale=p.id!==base.id||p.revision!==base.revision
 const locked=row.locked,valid=validStage(d),pose=poseAt(row,frame)
 const canvasEdit=edit&&row.type==='shape'&&row.glyph==='path'&&panel==='style'&&!row.locked
 const bar=useRef<HTMLDivElement>(null),fields=useRef<HTMLDivElement>(null),layers=useRef<HTMLDivElement>(null)
 const past=history.current.past,future=history.current.future
 const refs=useRef({d,frame});refs.current={d,frame}
 const full=!c||!!existing&&!c.freeze&&c.offset===0&&Math.abs(c.len-Math.round(existing.frames/initial.fps*seq.fps/c.speed))<=1
 const point=(sel:Selection)=>{
   const next={doc:sel.doc,i:clamp(sel.i,0,sel.doc.layers.length-1)}
   live.current=next;R(next);P(x=>clamp(x,0,next.doc.frames-1))
 }
 const commit=(doc:Program,label?:string,index=i)=>{
   if(busy)return
   const now=performance.now(),hist=history.current
   if(!validStage(doc)){M('参数超出范围，请减少图层、重复数量或粒子密度。');return}
   if(!label||hist.label!==label||now-hist.stamp>500){
      hist.past.push(live.current)
      if(hist.past.length>90)hist.past.shift()
   }
   hist.label=label;hist.stamp=now;hist.future.length=0;M('')
   point({doc,i:index})
 }
 const update:Patch=(patch,label)=>{
   if(row.locked)return
   const next={...row,...patch} as Element
   commit({...d,layers:d.layers.map((v,j)=>j===i?next:v)},label&&i+'-'+label)
 }
 const undo=(redo=false)=>{
   B(false);E(false)
   const hist=history.current,prior=(redo?hist.future:hist.past).pop()
   if(!prior)return
   hist.label=undefined
   ;(redo?hist.past:hist.future).push(live.current)
   point(prior)
 }
 const selectLayer=(index:number)=>{
   E(false);history.current.label=undefined
   point({i:index,doc:d})
   const item=d.layers[index]
   if(frame<item.first||frame>=item.first+item.len)P(item.first)
 }
 const prefer=(item:Element)=>item.type==='shape'?A('drawing'):A('particle')
 const jump=(n:number)=>{B(false);P(clamp(Math.round(n),0,d.frames-1))}
 const toggle=()=>{if(!playing&&frame>=d.frames-1)P(0);B(!playing)}
 useEffect(()=>{
    if(!playing||busy)return
    const start=performance.now(),at=refs.current.frame
    let raf=0
    const tick=(now:number)=>{
       const {d}=refs.current
       P((at+Math.floor(Math.max(0,now-start)*d.fps/1000))%d.frames)
       raf=requestAnimationFrame(tick)
    }
    raf=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(raf)
 },[playing,busy])
 useEffect(()=>{if(fields.current)fields.current.scrollTop=0},[i,panel,row.type])
 useLayoutEffect(()=>{
   const child=layers.current?.querySelector<HTMLElement>('.art-row.active')
   if(child)child.scrollIntoView({block:'nearest',inline:'nearest'})
 },[i,d.layers.length])
 const toggleKey=()=>{
   if(locked||frame<row.first||frame>=row.first+row.len)return
   const on=row.keys.find(x=>x.f===pose.f)
   if(on&&row.keys.length===1)return
   update({keys:on?row.keys.filter(k=>k!==on):keyOn(row,pose.f)})
 }
 useEffect(()=>{
   const key=(e:KeyboardEvent)=>{
     if(e.defaultPrevented||busy||e.isComposing||(e.target as HTMLElement)?.closest('input,select,textarea'))return
     if(e.ctrlKey&&['z','y'].includes(e.key.toLowerCase()))undo(e.key.toLowerCase()==='y'||e.shiftKey)
     else if(e.key===' ')toggle()
     else if(e.key==='ArrowLeft'||e.key==='ArrowRight')jump(frame+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1))
     else if(e.key==='Home')jump(0)
     else if(e.key==='End')jump(d.frames-1)
     else if(e.key.toLowerCase()==='k')toggleKey()
     else return
     e.preventDefault()
   }
   window.addEventListener('keydown',key)
   return ()=>window.removeEventListener('keydown',key)
 })
 const applyPreset=(doc:Program,stack:boolean,f?:number)=>{
   if(stack?doc.layers.length+d.layers.length>32:protect(d)){
     M(stack?'最多 32 个图层。':'有锁定图层，请先解锁或使用叠加。');return
   }
   B(false);E(false);S('style')
   const next=stack?{...d,layers:[...doc.layers,...d.layers]}:doc
   commit(next,undefined,0);P(f??Math.floor(next.frames*.4))
 }
 const load=(kind:Preset,stack=false)=>applyPreset(preset(kind,d),stack,visualFrame(kind,d.fps,d.frames))
 const modify=(op:'up'|'down'|'remove'|'copy'|'lock'|'hide',index=i)=>{
   const layers=d.layers.slice(),x=layers[index]
   let at=index
   if(op==='up'||op==='down'){
    at=clamp(index+(op==='up'?-1:1),0,layers.length-1)
    if(x.locked||layers[at].locked)return
    layers[index]=layers[at];layers[at]=x
   }else if(op==='remove'){
     if(layers.length===1||x.locked)return
     layers.splice(index,1)
   }else if(op==='copy'){
     if(layers.length>=32)return
     layers.splice(index,0,{...x,locked:false,name:x.name.slice(0,70)+' 副本'})
   }else if(op==='lock')layers[index]={...x,locked:!x.locked}
   else layers[index]={...x,hidden:!x.hidden}
   E(false)
   commit({...d,layers},undefined,op==='hide'||op==='lock'?i:at)
 }
 const refresh=async(action:string,id?:string,value?:Program)=>{
   const list=await run<Template[]>('art-presets',{action,id,value})
   if(list){H(list);F('')}
   if(action==='save'&&list){A('saved');M('已存入本机，可在其他工程使用。')}
 }
 useEffect(()=>{void refresh('list')},[])
 const recall=async(id:string,stack:boolean)=>{
   const src=await run<Program>('art-presets',{action:'read',id})
   if(!src)return
   const count=stack||!full?d.frames:clamp(Math.round(src.frames*d.fps/src.fps),1,21600)
   const dst={...stretch(src,count),w:d.w,h:d.h,fps:d.fps}
   applyPreset(dst,stack)
 }
 const submit=async()=>{
   if(!valid||busy||stale||!d.layers.some(v=>!v.hidden))return
   B(false)
   const token=await run<string>('art',{project:p.id,revision:p.revision,id,start,program:d})
   if(token)J(token)
 }
 useEffect(()=>{
   if(!task||!job)return
   if(task.state==='done'){
     close()
     if(state.snap?.project.id===base.id){
       const hit=findClip(getS(),task.result?.clip)
       if(hit)pointTo(hit.c)
     }
   }else if(task.state==='error'||task.state==='cancelled'){
     J('');M(task.detail)
   }
 },[task?.state,job])
 const cancel=()=>{
    if(busy){if(!stale)void run('task',{id:job,action:'cancel'});return}
    close()
 }
 const scale=1/Math.max(1,d.frames-1)
 const xOf=(n:number)=>n*100*scale+'%'
 const moveCursor=(e:React.PointerEvent,element:HTMLElement)=>{
    const rect=element.getBoundingClientRect()
    const display=(x:number)=>jump((x-rect.x)/rect.width/scale)
    display(e.clientX);drag(e,v=>display(v.clientX),undefined,'crosshair')
 }
 const moveKey=(e:React.PointerEvent,index:number,k:Pose)=>{
   e.stopPropagation();B(false)
   const layer=d.layers[index]
   const start=layer.first+k.f
   selectLayer(index);P(start)
   if(layer.locked)return
   const rect=e.currentTarget.parentElement!.getBoundingClientRect()
   const x=e.clientX,keys=layer.keys.filter(q=>q!==k)
   drag(e,v=>{
      const at=clamp(k.f+Math.round((v.clientX-x)/rect.width/scale),0,layer.len-1)
      if(keys.some(q=>q.f===at))return
      const patch={...layer,keys:[...keys,{...k,f:at}].sort((a,b)=>a.f-b.f)}
      commit({...d,layers:d.layers.map((r,j)=>j===index?patch:r)},'move-key-'+index+'-'+k.f,index)
      P(layer.first+at)
   })
 }
 const moveShape=(e:React.PointerEvent,index:number,from:number)=>{
   e.stopPropagation();B(false)
   const layer=d.layers[index]
   if(layer.type!=='shape')return
   if(index!==i)selectLayer(index)
   P(layer.first+from)
   if(layer.locked)return
   const rect=e.currentTarget.parentElement!.getBoundingClientRect(),x=e.clientX
   drag(e,v=>{
     const to=clamp(from+Math.round((v.clientX-x)/rect.width/scale),0,layer.len-1)
     if(to!==from&&layer.morph?.some(k=>k.f===to))return
     const patch={...layer,...moveShapeKey(layer,from,to)}
     commit({...d,layers:d.layers.map((r,j)=>j===index?patch:r)},'move-shape-'+index+'-'+from,index)
     P(layer.first+to)
   })
 }
 const typed=row.type==='shape'
 const pages:[Panel,string][]=[['style','参数'],['animate','动画']]
 if(typed)pages.push(['letters','文字'])
 pages.push(['layer','图层'])
 const duration=(n:number)=>{
   const count=clamp(Math.round(n*d.fps),1,21600)
   B(false);commit(stretch(d,count),'duration')
   P(Math.round(frame*(count-1)/Math.max(1,d.frames-1)))
 }
 const quality=[...new Set([Math.min(seq.w,seq.h),2160,1080,720,540,Math.min(d.w,d.h)])].filter(x=>x<=Math.min(seq.w,seq.h)||x===Math.min(d.w,d.h)).sort((a,b)=>b-a)
 return <Modal title="动态图形" wide="art-dialog" onCancel={cancel} heading={<div className="row art-heading">
  <Text label="动效名称" value={d.name} limit={72} onCommit={v=>commit({...d,name:v.trim()||d.name})}/>
  <Icon title="撤销动效调整" icon={Undo2} disabled={busy||!past.length} onClick={()=>undo()}/>
  <Icon title="重做动效调整" icon={Redo2} disabled={busy||!future.length} onClick={()=>undo(true)}/>
  <span className="grow"/>
  <Button icon={Save} size={14} className="smol" onClick={()=>refresh('save',undefined,live.current.doc)}>存为预设</Button>
 </div>} footer={<>
   {!busy&&<><span className="subtle">时长</span><NumberBox label="动效时长" min={1/d.fps} max={21600/d.fps} digits={3} value={d.frames/d.fps} unit="秒" step={1/d.fps} disabled={!full||protect(d)} onChange={duration}/>
   <Select value={Math.min(d.w,d.h)} items={quality.map(n=>[n,n+'p'])} label="动效分辨率" onChange={x=>commit({...d,...stageDimensions(seq.w,seq.h,+x)})}/>
   <small>{d.w} × {d.h} · {fpsText(d.fps)} fps · {d.frames} 帧</small></>}
   {busy&&<><LoaderCircle className="spin" size={16}/><progress max={1} value={task?.progress||0}/><span>{task?.detail||'准备动效'}</span></>}
   <span className="grow"/>
   {!busy&&<small className={message||stale?'warn':'subtle'}>{stale?'工程已修改，请另存预设后再打开。':message||(!full?'保留时间线的裁切入点和时长。':id?'保留原动效素材与旧版本。':'透明图层将添加到 '+tc(start,seq.fps))}</small>}
   <Button onClick={cancel}>{busy?'停止生成':'取消'}</Button>
   {!busy&&<Button className="primary" onClick={submit} disabled={stale||!valid||!d.layers.some(x=>!x.hidden)}>{id?'应用动效':'添加到时间线'}</Button>}
 </>}>
 <div className="art-layout" inert={busy}>
  <section className="art-shelf">
    <Tabs small items={[[ 'particle','粒子' ],['drawing','图形'],['saved','我的']]} value={section} onChange={A}/>
    {section!=='saved'?<>
     <div className="art-cards scroll" key={section}>
      {(Object.keys(section==='particle'?atmospheres:drawings) as Preset[]).map(k=>
       <div className={'art-card'+(d.name===stagePresets[k]?' chosen':'')} key={k}>
        <button title={'载入 '+stagePresets[k]} onClick={()=>load(k)}><PreviewCard kind={k}/><span>{stagePresets[k]}</span></button>
        <Icon title={'叠加 '+stagePresets[k]} icon={Plus} size={12} onClick={()=>load(k,true)}/>
       </div>)}
     </div>
     <small>点击替换，按 ＋ 叠加到上方</small>
    </>:<div className="art-stored scroll">
       {!saved.length&&<div className="art-empty"><Save size={24}/>还没有本机预设<small>「存为预设」会保存当前所有图层和关键帧。</small></div>}
       {saved.map(item=><div key={item.id}>
        <strong className="ellipsis">{item.name}</strong>
        <small>{item.layers} 层 · {item.duration.toFixed(2)} 秒 · {item.w} × {item.h}</small>
        {remove===item.id?<div className="row"><Button className="smol danger" onClick={()=>refresh('remove',item.id)}>确认移除</Button><Button className="smol" onClick={()=>F('')}>保留</Button></div>:<div className="row">
         <Button className="smol sub" onClick={()=>recall(item.id,false)}>使用</Button><Button className="smol" onClick={()=>recall(item.id,true)}>叠加</Button><span className="grow"/><Icon icon={Trash2} size={13} title="移除预设" onClick={()=>F(item.id)}/>
        </div>}
       </div>)}
    </div>}
  </section>
  <section className="art-middle">
    <div className="art-bar row">
      <Icon icon={Eye} title="显示辅助线" active={show} onClick={()=>V(!show)}/>
      <Select value={bg} label="动效预览底色" items={['dark','grid','light','monitor'].map((x,i)=>[x,['深色底','透明网格','浅色底','时间线静帧'][i]])} onChange={G}/>
      <span className="grow"/>
      <span className="subtle">{canvasEdit?'拖节点或圆柄，点线条加点':locked?'图层已锁定':playing?'循环预览':'拖动画布移动当前层'}</span>
    </div>
    <StageView d={d} f={frame} row={row} write={write} edit={canvasEdit} guide={show} playing={playing} update={update} bg={bg}/>
    <div className="art-bar art-controls row">
      <time className="tc">{tc(frame,d.fps)}</time>
      <span className="grow"/>
      <Icon title="回到第一帧" icon={SkipBack} onClick={()=>jump(0)} size={14}/>
      <Icon title="动效上一帧" icon={StepBack} onClick={()=>jump(frame-1)} size={15}/>
      <Icon title={playing?'暂停动效':'播放动效'} icon={playing?Pause:Play} size={17} onClick={toggle}/>
      <Icon title="动效下一帧" icon={StepForward} onClick={()=>jump(frame+1)} size={15}/>
      <Icon title="关键帧  K" icon={Diamond} active={row.keys.some(k=>k.f+row.first===frame)} disabled={row.locked} size={14} onClick={toggleKey}/>
      <span className="grow"/>
      <span className="subtle">F {frame} / {d.frames-1}</span>
    </div>
    <div className="art-row-actions row">
      <Layers size={14}/><strong>图层　{d.layers.length}</strong><span className="grow"/>
      <Icon title="上移图层" icon={ArrowUp} size={14} disabled={locked||!i||d.layers[i-1].locked} onClick={()=>modify('up')}/>
      <Icon title="下移图层" icon={ArrowDown} size={14} disabled={locked||i===d.layers.length-1||d.layers[i+1].locked} onClick={()=>modify('down')}/>
      <Icon title="复制图层" icon={Copy} size={14} disabled={d.layers.length===32} onClick={()=>modify('copy')}/>
      <Icon title="移除图层" icon={Trash2} size={14} disabled={locked||d.layers.length<=1} onClick={()=>modify('remove')}/>
    </div>
    <div className="art-layer-scroll scroll" ref={layers}>
      <div className="art-row art-ruler"><span>时间 · 帧</span><div ref={bar} onPointerDown={e=>moveCursor(e,e.currentTarget)}>{Array.from({length:5},(_,j)=><span key={j}>{Math.round((d.frames-1)*j/4)}</span>)}<i style={{left:xOf(frame)}}/></div></div>
      {d.layers.map((a,index)=><div key={index} className={'art-row'+(index===i?' active':'')}>
        <div className="art-row-meta">
         <Icon icon={a.hidden?EyeOff:Eye} size={13} title={a.hidden?'显示图层':'隐藏图层'} active={a.hidden} onClick={()=>modify('hide',index)}/>
         <Icon icon={a.locked?Lock:Unlock} size={12} title={a.locked?'解锁图层':'锁定图层'} active={a.locked} onClick={()=>modify('lock',index)}/>
         <button className="ellipsis" title={a.name} onClick={()=>selectLayer(index)}>{a.name}</button>
        </div>
        <div className={'art-row-lane'+(a.type==='shape'&&a.glyph==='path'&&a.morph?.length?' with-shapes':'')} onPointerDown={e=>{selectLayer(index);moveCursor(e,e.currentTarget)}}>
         <b style={{left:xOf(a.first),right:xOf(d.frames-a.first-a.len)}}/>
         {a.keys.map(k=><button key={k.f} title={'动效关键帧 '+(k.f+a.first)} className={k.f+a.first===frame?'here':''} style={{left:xOf(k.f+a.first)}} onPointerDown={e=>moveKey(e,index,k)}/>)}
         {a.type==='shape'&&a.glyph==='path'&&a.morph?.map(k=><button key={'s'+k.f} title={'形状关键帧 '+(k.f+a.first)} className={'art-shape-key'+(k.f+a.first===frame?' here':'')} style={{left:xOf(k.f+a.first)}} onPointerDown={e=>moveShape(e,index,k.f)}/>)}
         <i style={{left:xOf(frame)}}/>
        </div>
      </div>)}
    </div>
  </section>
  <section className="art-aside">
   <div className="row art-row-title">{row.type==='emitter'?<Sparkles size={15}/>:<Shapes size={15}/>}<b className="ellipsis grow">{row.name}</b><small>{row.keys.length} 变换{row.type==='shape'&&row.glyph==='path'&&row.morph?' · '+row.morph.length+' 形状':''}</small></div>
   <Tabs small items={pages} value={!typed&&panel==='letters'?'style':panel} onChange={S}/>
   <div className="scroll art-fields" ref={fields}>
     {locked?<div className="art-empty"><Lock size={24}/><small>该层已锁定。</small><Button onClick={()=>modify('lock')}>解锁图层</Button></div>:
     panel==='animate'?<MotionFields row={row} update={update} f={frame} seek={jump} write={write} toggle={W}/>:
     panel==='letters'&&row.type==='shape'?<LetterFields row={row} update={update} f={frame} seek={jump} go={()=>S('animate')}/>:
     panel==='layer'?<LayerFields row={row} update={update} f={frame} d={d} seek={jump}/>:<DesignFields row={row} update={update} f={frame} seek={jump} edit={canvasEdit} changePoint={()=>{B(false);E(!edit)}}/>}
   </div>
  </section>
 </div>
 </Modal>
}
