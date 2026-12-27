
import React,{useEffect,useRef,useState} from 'react'
import {Film,Sparkles,ArrowDown,Axis3D,Box,Boxes,Camera,Check,Circle,Copy,Diamond,Eye,EyeOff,FileBox,Focus,Grid3X3,Hand,Lightbulb,LoaderCircle,Lock,Move,Orbit,Pause,Play,Plus,Redo2,Rotate3D,Scale3d,Scan,SkipBack,StepBack,StepForward,Trash2,Type,Undo2,Unlock,Upload,X,type LucideIcon} from 'lucide-react'
import {active,clamp,findClip,mediaBy,tc,uid,fpsText} from '../core/model'
import {atPose,cameraId,change3d,checkWorld,lightTypes,modelLimit,move3d,patch3d,rescaleWorld,row3d,solids,worldLabel,worldSize,type Kind3D,type Thing,type Light3D,type Resources,type ModelRef,type World,type WorldKey} from '../core/world'
import {examine,type GeoInfo} from '../core/scene-model'
import {gallery,galleries,makePlate} from '../core/plate-kit'
import {fromReel,type PlateReel} from '../core/plate-clips'
import {plateReady} from '../core/plates'
import {makeField} from '../core/particle-kit'
import {fieldStyles,supportsSource} from '../core/field3d'
import {startWorld,newThing,sequences3,light3d} from '../core/world-kit'
import type {MatchLaunch} from '../core/registration-kit'
import {call,run,use,popup,useProject,set,state,close,getS,pointTo,toast} from './store'
import {Modal,Button,Icon,Text,Select,NumberBox,drag,Tabs} from './common'
import {clock} from './clock'
import {Controls3D} from './world-controls'
import {WorldView} from './world-view'
import './world.css'

type Pick={doc:World;id:string}
type Hist={past:Pick[];next:Pick[];time:number;group?:string}
const first=(doc:World):Pick=>({doc,id:(doc.nodes.find(x=>x.kind==='text')||doc.nodes.find(x=>x.kind!=='empty')||doc.nodes[0]).id})
const icons:Partial<Record<Kind3D,LucideIcon>>={text:Type,model:FileBox,particles:Sparkles,sphere:Circle,empty:Axis3D}
const describe=(err:any)=>String(err?.message||err||'无法完成三维合成').replace(/^Error invoking remote method .*?: Error: /,'').slice(-380)

export function WorldDialog({id:clipId,particles=false,plates,reel,match}:{match?:MatchLaunch;id?:string;particles?:boolean;plates?:string[];reel?:PlateReel}){
 const p=useProject(),[base]=useState(p)
 const [library]=useState(()=>base.media.filter(plateReady))
 const seq=active(base),c=clipId?findClip(seq,clipId)?.c:undefined
 const existing=c?mediaBy(base,c.asset):undefined,original=existing?.world?.world
 const [scope]=useState(()=>{
    if(reel)return reel.items.map(v=>v.a)
    const linked=original?.nodes.flatMap(n=>n.plate?[n.plate.source]:[])||[]
    const picks=(plates||(linked.length?linked:state.assets)).map(k=>base.media.find(a=>a.id===k)).filter(plateReady)
    return (picks.length||plates?.length||linked.length?picks:library).slice(0,8)
 })
 const shown=useRef(-1)
 const region=seq.in!=null&&seq.out!=null
 const [begin]=useState(match?.at??reel?.at??c?.start??(region?seq.in!:clock.frame))
 const [initial]=useState(()=>{
   if(match)return match.doc
   if(original)return original
   const s=worldSize(seq.w,seq.h)
   const scene=startWorld(s.w,s.h,seq.fps,reel?.len??clamp(region?seq.out!-seq.in!:Math.round(seq.fps*3),1,18000))
   if(reel)return fromReel(scene,reel)
   if(plates&&scope.length)return gallery(scene,scope,scope.length>1?3:0)
   if(plates){
      scene.name='空白场景';scene.nodes=[newThing('empty',scene.frames)]
      scene.camera=[{...scene.camera[0],yaw:0,pitch:0,distance:1800}]
   }
   if(particles){
      scene.name='三维粒子'
      scene.camera=[{...scene.camera[0],yaw:0,pitch:0,distance:1800}]
      scene.nodes=[makeField(scene,3)]
   }
   return scene
 })
 const [selection,S]=useState<Pick>(()=>first(initial)),live=useRef(selection)
 const {doc:d,id}=selection
 const {n,light,cam,keys}=row3d(d,id)
 const [playing,B]=useState(false)
 const [frame,F]=useState(match?match.draft.f:c&&original?clamp(Math.round((c.offset+(clock.frame-c.start)*c.speed/seq.fps)*d.fps),0,d.frames-1):Math.floor(d.frames*.45))
 const [grid,G]=useState(false),[bg,C]=useState(match?'monitor':'dark'),[full,R]=useState(false),[mode,M]=useState('move')
 const [large,A]=useState(false),[auto,D]=useState(true)
 const [loading,P]=useState(!!existing?.world?.models.length),[status,T]=useState('正在载入三维合成')
 const [message,W]=useState(plates&&!scope.length?'素材库没有可用画面，请先导入照片或视频。':''),[job,J]=useState(''),[sending,H]=useState(false),[confirm,Q]=useState(false)
 const [files,U]=useState<Resources>(new Map()),[info,I]=useState(new Map<string,GeoInfo>())
 const history=useRef<Hist>({past:[],next:[],time:0})
 const [kind,K]=useState<Kind3D>('text')
 const lane=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null)
 const tasks=use('tasks'),task=tasks.find(x=>x.id===job),busy=!!job||sending
 const editable=!match&&!reel&&(!c||!!original&&!c.freeze&&c.offset===0&&Math.abs(c.len-Math.round(original.frames*seq.fps/original.fps/c.speed))<=1)
 const stale=p.revision!==base.revision||p.id!==base.id
 const protectedNodes=d.nodes.some(v=>v.locked)
 const dirty=initial!==d
 const key=keys.find(k=>k.f===frame)
 const guards=loading||busy
 useEffect(()=>{
    let left=false
    if(existing?.world?.models.length){
      void call<[string,Uint8Array][]>('world-models',{project:base.id,asset:existing.id}).then(data=>{if(!left)U(new Map(data))}).catch(e=>{if(!left)W(describe(e))}).finally(()=>{if(!left)P(false)})
    }
    return ()=>{left=true}
 },[])
 const point=(sel:Pick)=>{
    live.current=sel;S(sel);Q(false);B(false)
    F(v=>clamp(v,0,sel.doc.frames-1))
 }
 const edit=(doc:World,group?:string,index=live.current.id)=>{
    if(guards)return
    try{checkWorld(doc)}catch(e){W(describe(e));return}
    const h=history.current,now=performance.now()
    if(!group||group!==h.group||now-h.time>480){
       h.past.push(live.current)
       if(h.past.length>90)h.past.shift()
    }
    h.time=now;h.group=group;h.next.length=0
    W('');point({doc,id:index})
 }
 const undo=(next=false)=>{
    if(guards)return
    const h=history.current,pick=(next?h.next:h.past).pop()
    if(!pick)return
    h.group=undefined
    ;(next?h.past:h.next).push(live.current)
    W('');point(pick)
 }
 const select=(index:string)=>{
    if(guards)return
    history.current.group=undefined
    W('');point({doc:live.current.doc,id:index})
 }
 const play=()=>{if(!playing&&frame>=d.frames-1)F(0);B(!playing)}
 const jump=(f:number)=>{B(false);F(clamp(Math.round(f),0,d.frames-1))}
 useEffect(()=>{
    if(!playing||busy)return
    const t=performance.now(),from=frame
    let ref=0,current=from,deadline=t+1000/d.fps
    const video=d.nodes.some(q=>q.plate)
    function next(now:number){
       if(video){
          if(now+.25>=deadline&&shown.current===current){
             current=(current+1)%d.frames
             deadline=Math.max(deadline+1000/d.fps,now+180/d.fps)
             F(current)
          }
       }else F((from+Math.floor(Math.max(0,now-t)*d.fps/1000))%d.frames)
       ref=requestAnimationFrame(next)
    }
    ref=requestAnimationFrame(next)
    return ()=>cancelAnimationFrame(ref)
 },[playing,busy,d.fps,d.frames])
 useEffect(()=>{
    const el=lane.current?.querySelector<HTMLElement>('.w3-lane.chosen')
    if(el&&lane.current){
       const box=lane.current.getBoundingClientRect(),p=el.getBoundingClientRect()
       if(p.y<box.y||p.bottom>box.bottom)el.scrollIntoView({block:'nearest'})
    }
 },[id])
 const toggle=()=>{
    if(n?.locked||key&&keys.length===1)return
    edit(key?change3d(d,id,keys.filter(k=>k!==key)):patch3d(d,id,frame,{}))
 }
 const append=(item:Thing)=>{
    if(d.nodes.length>=36){W('每个场景最多 36 个物体和文字节点');return}
    edit({...d,nodes:[...d.nodes,item]},undefined,item.id)
 }
 const add=(kind:Kind3D)=>{
    if(kind==='particles'){append(makeField(d,0));return}
    const item=newThing(kind,d.frames,d.nodes.length%12,{x:Math.round(Math.min(260,d.w/d.h*200)),y:-135,z:120,scale:Math.min(.7,d.w/d.h*.8)})
    if(kind==='empty')Object.assign(item.keys[0],{x:0,y:0,z:0,scale:1})
    if(kind==='text'){item.name='立体字';item.text!.text='立体字'}
    append(item)
 }
 const addLight=()=>{
    const lamp=light3d({x:740,y:800,z:840,intensity:1},'#fff4e1','灯光 '+(d.lights.length+1),false)
    lamp.kind='spot'
    edit({...d,lights:[...d.lights,lamp]},undefined,lamp.id)
 }
 const copy=()=>{
   if(!n&&!light)return
   const name=(n||light)!.name.slice(0,108)+' 副本'
   if(n)append({...n,id:uid(),name,locked:false,field:n.field?{...n.field,reveal:false}:undefined,keys:n.keys.map(k=>({...k,x:clamp(k.x+72,-50000,50000),y:clamp(k.y-48,-50000,50000)}))})
   if(light){
      const lamp={...light,id:uid(),name,shadow:false}
      edit({...d,lights:[...d.lights,lamp]},undefined,lamp.id)
   }
 }
 const remove=()=>{
    if(n&&(n.locked||d.nodes.length===1))return
    if(n&&d.nodes.some(q=>q.field?.source===id)){W('先更换使用本节点的粒子来源。');return}
    if(n&&d.nodes.some(q=>q.parent===id)){W('先为子节点选择其他父节点，再移除。');return}
    if(cam)return
    const doc={...d,nodes:d.nodes.filter(q=>q.id!==id),lights:d.lights.filter(q=>q.id!==id)}
    edit(doc,undefined,first(doc).id)
 }
 const addFile=async(file?:File)=>{
    if(!file||guards)return
    try{
      const type=file.name.split('.').at(-1)?.toLowerCase()
      if(type!=='glb'&&type!=='obj')throw Error('请选择内嵌资源的 GLB 或 OBJ 模型')
      if(!file.size||file.size>modelLimit)throw Error('单个模型最大 128 MB')
      if([...files.values()].reduce((v,t)=>v+t.length,0)+file.size>432*1024**2)throw Error('保留的模型版本较多，请先生成本次合成，再重新打开编辑。')
      P(true);B(false)
      const key=uid(),data=new Uint8Array(await file.arrayBuffer()),ref:ModelRef={kind:type,key,name:file.name.slice(0,216),bytes:data.length,rate:1,loop:true,offset:0,paint:type==='obj',clip:-1}
      const about=examine(ref,data)
      if(about.clips.length)ref.clip=0
      const item=newThing('model',d.frames,7,{scale:Math.min(1,d.w/d.h)})
      item.name=file.name.replace(/\.[^.]+$/,'').slice(0,80).trim()||'三维模型'
      item.file=ref
      const scene={...d,nodes:[...d.nodes,item]}
      checkWorld(scene)
      if(scene.name==='空白场景')scene.name=item.name.slice(0,66)
      U(new Map(files).set(key,data));edit(scene,undefined,item.id)
    }catch(e){W(describe(e))}finally{P(false)}
 }
 const cancel=()=>{
    if(busy){if(job)void run('task',{id:job,action:'cancel'});return}
    if(dirty&&!confirm){B(false);Q(true);return}
    if(dirty&&confirm){Q(false);return}
    if(match&&!stale){popup('register',{id:match.draft.id,draft:{...match.draft,f:frame}});return}
    close()
 }
 const apply=async()=>{
    if(guards||status||stale)return
    H(true);B(false);Q(false)
    try{
       const doc=live.current.doc
       const models=checkWorld(doc).map(m=>[m.key,files.get(m.key)])
       const token=await call<string>('world',{project:base.id,revision:base.revision,id:clipId,start:begin,scene:doc,models})
       J(token)
    }catch(e){W(describe(e))}finally{H(false)}
 }
 useEffect(()=>{
    if(!job||!task)return
    if(task.state==='done'){
       close()
       if(state.snap?.project.id===base.id){
          const clip=findClip(getS(),task.result?.clip)
          if(clip){pointTo(clip.c);set({right:'inspector',inspectTab:'main',assets:[task.result?.asset]})}
          if(task.result?.message)toast(task.result.message)
       }
    }else if(task.state==='cancelled'||task.state==='error'){W(task.detail);J('')}
 },[job,task?.state])

 useEffect(()=>{
    const down=(e:KeyboardEvent)=>{
       if(e.isComposing||e.defaultPrevented||guards||confirm||(e.target as HTMLElement)?.closest('input,textarea,select'))return
       const k=e.key.toLowerCase()
       if((e.ctrlKey||e.metaKey)&&!e.altKey){
         if(k==='z'||k==='y')undo(k==='y'||e.shiftKey)
         else if(k==='d')copy()
         else if(e.key==='Enter')void apply()
         else return
       }else if(k===' ')play()
       else if(k==='home')jump(0)
       else if(k==='end')jump(d.frames-1)
       else if(k==='arrowleft')jump(frame-(e.shiftKey?10:1))
       else if(k==='arrowright')jump(frame+(e.shiftKey?10:1))
       else if(k==='delete')remove()
       else if(k==='k')toggle()
       else return
       e.preventDefault();e.stopPropagation()
    }
    window.addEventListener('keydown',down,true)
    return ()=>window.removeEventListener('keydown',down,true)
 })
 const pos=(f:number)=>100*f/Math.max(1,d.frames-1)+'%'
 const seek=(e:React.PointerEvent)=>{
   const bounds=e.currentTarget.getBoundingClientRect()
   const at=(x:number)=>jump((x-bounds.left)/bounds.width*(d.frames-1))
   at(e.clientX);drag(e,ev=>at(ev.clientX),undefined,'crosshair')
 }
 const dragKey=(e:React.PointerEvent,row:string,k:WorldKey)=>{
    e.stopPropagation()
    select(row);jump(k.f)
    const group=row3d(d,row)
    if(group.n?.locked)return
    const box=e.currentTarget.parentElement!.getBoundingClientRect()
    const token=performance.now()+'key'
    let moved=false
    drag(e,ev=>{
       const v=clamp(k.f+Math.round((ev.clientX-e.clientX)*(d.frames-1)/box.width),0,d.frames-1)
       if(v===k.f&&!moved||group.keys.some(q=>q!==k&&q.f===v))return
       moved=true;F(v);edit(move3d(d,row,k.f,v),token,row)
    })
 }
 const range=(e:React.PointerEvent,q:Thing,side:'first'|'last')=>{
    e.stopPropagation();select(q.id)
    if(q.locked)return
    const b=e.currentTarget.parentElement!.getBoundingClientRect(),group=performance.now()+'span'
    drag(e,ev=>{
       const f=clamp(Math.round((ev.clientX-b.x)/b.width*(d.frames-1)),side==='first'?0:q.first,side==='last'?d.frames-1:q.last)
       F(f)
       edit({...d,nodes:d.nodes.map(v=>v===q?{...v,[side]:f}:v)},group,q.id)
    })
 }
 const length=(seconds:number)=>{
    const doc=rescaleWorld(d,seconds*d.fps)
    edit(doc)
    F(Math.round(frame*(doc.frames-1)/Math.max(1,d.frames-1)))
 }
 const width=worldSize(seq.w,seq.h)
 const sizes=[...new Set([Math.min(width.w,width.h),2160,1440,1080,720,540,360,Math.min(d.w,d.h)])].filter(q=>q<=Math.min(width.w,width.h)||q===Math.min(d.w,d.h)).sort((a,b)=>b-a)
 const screenPreset=scope.length?galleries.indexOf(d.name as any):-1
 const built=screenPreset>=0?100+screenPreset:sequences3.indexOf(d.name as any)
 const presets=(index:number)=>{
    if(protectedNodes)return
    if(index>=100){
       try{
         const base=startWorld(d.w,d.h,d.fps,d.frames)
         const world=reel?fromReel(base,reel,index-100):gallery(base,scope,index-100)
         edit(world,undefined,world.nodes[0].id)
       }catch(e){W(describe(e))}
       return
    }
    const world=startWorld(d.w,d.h,d.fps,d.frames,index)
    if(index===-1){world.nodes=[newThing('empty',d.frames)];world.name='空白场景';world.transparent=true;world.camera=[{...world.camera[0],distance:1800,yaw:0,pitch:0}]}
    edit(world,undefined,first(world).id)
 }
 const rows=[
  {id:cameraId,name:'主相机',keys:d.camera,glyph:Camera} as {id:string;name:string;keys:WorldKey[];glyph:LucideIcon;item?:Thing;lamp?:Light3D},
  ...d.nodes.map(item=>({id:item.id,name:item.name,keys:item.keys,item,lamp:undefined,glyph:item.plate?Film:icons[item.kind]||Box})),
  ...d.lights.map(lamp=>({id:lamp.id,name:lamp.name,keys:lamp.keys,item:undefined,lamp,glyph:Lightbulb}))
 ]
 const hierarchy=(q?:Thing)=>{
    let v=q,depth=0
    while(v?.parent&&depth<12){depth++;v=d.nodes.find(t=>t.id===v!.parent)}
    return Math.min(45,depth*11)
 }
 const choose=(doc:World,r:string)=>edit(doc,undefined,r)
 return <Modal title="三维合成" wide="world-dialog" onCancel={cancel} heading={<div className="w3-heading row">
   <Text label="合成名称" limit={84} value={d.name} onCommit={name=>edit({...d,name:name.trim()||d.name})}/>
   <Icon title="撤销三维修改" icon={Undo2} disabled={!history.current.past.length||guards} onClick={()=>undo()}/>
   <Icon title="重做三维修改" icon={Redo2} disabled={!history.current.next.length||guards} onClick={()=>undo(true)}/>
   <span className="grow"/>
   {match&&<small className="subtle">平面跟随 · {d.camera.length} 帧</small>}
   <small className="subtle">{d.w} × {d.h} · {fpsText(d.fps)} fps</small>
   <Icon title={large?'还原面板':'放大视窗'} icon={Scan} active={large} onClick={()=>A(!large)}/>
 </div>} footer={confirm?<>
   <span>放弃这次三维修改？已写入时间线的版本会保留。</span><span className="grow"/>
   <Button className="danger" onClick={close}>放弃修改</Button><Button className="primary" onClick={()=>Q(false)}>继续编辑</Button>
 </>:<>
   {!busy&&<><span className="subtle">时长</span><NumberBox label="三维时长" value={d.frames/d.fps} unit="秒" disabled={!editable||protectedNodes} min={1/d.fps} max={18000/d.fps} step={1/d.fps} digits={3} onChange={length}/>
    <Select label="三维分辨率" items={sizes.map(k=>[k,k+'p'])} value={Math.min(d.w,d.h)} onChange={v=>edit({...d,...worldSize(seq.w,seq.h,+v)})}/>
    <small>{d.frames} 帧</small></>}
   {busy&&<><LoaderCircle className="spin" size={16}/><progress max={1} value={task?.progress||0}/><span>{task?.detail||'准备合成'}</span></>}
   <span className="grow"/>
   {!busy&&<small className={message||stale?'warn':'subtle'}>{message||(stale?'工程已变更，请重新打开。':loading?'正在检查内嵌模型':status?'等待场景就绪':clipId?'保留源文件和旧版本。':reel?'沿用 '+reel.items.length+' 段原片时间，原轨保留 · '+tc(begin,seq.fps):'添加独立视频轨 · '+tc(begin,seq.fps))}</small>}
   <Button onClick={cancel}>{busy?'停止生成':match&&!dirty?'返回标记':'取消'}</Button>
   {!busy&&<Button className="primary" icon={Check} size={15} onClick={apply} disabled={guards||stale||!!status||!d.nodes.some(q=>q.kind!=='empty'&&!q.off)}>{clipId?'应用三维修改':'添加到时间线'}</Button>}
 </>}>
  <div className={'w3-shell'+(large?' w3-large':'')} inert={busy||confirm}>
    <section className="w3-left">
      <div className="w3-cap row"><Boxes size={16}/><strong className="grow">场景</strong><small>{d.nodes.length} 个节点</small></div>
      <div className="w3-library row">
        <Select label="场景预设" disabled={protectedNodes} value={built>=0?built:d.name==='空白场景'?-1:''} items={[[ '', '自定义场景'],[-1,'空白场景'],...sequences3.map((s,i):[number,string]=>[i,s]),...(scope.length?galleries.map((s,i):[number,string]=>[100+i,s+' · 影像']):[])]} onChange={x=>{if(x!=='')presets(+x)}}/>
        <Icon icon={Undo2} disabled={built<0&&d.name!=='空白场景'||protectedNodes} title="重置为原预设" size={14} onClick={()=>presets(built)}/>
      </div>
      <div className="w3-library row">
        <Select label="新建物体" items={Object.entries(solids).filter(([k])=>k!=='model')} value={kind} onChange={v=>K(v as Kind3D)}/>
        <Icon icon={Plus} title="添加物体" disabled={d.nodes.length>=36} onClick={()=>add(kind)}/>
      </div>
      <div className="w3-library row">
        <Select label="添加粒子" disabled={d.nodes.length>=36} value="" items={[['','添加粒子…'],...fieldStyles.flatMap((name,i)=>d.nodes.some(supportsSource)||![7,8].includes(i)?[[i,name] as [number,string]]:[])]} onChange={v=>{if(v!==''){try{append(makeField(d,+v,id))}catch(e){W(describe(e))}}}}/>
        <Icon icon={Sparkles} title="添加三维粒子" disabled={d.nodes.length>=36} size={15} onClick={()=>add('particles')}/>
      </div>
      {!!library.length&&<div className="w3-library row">
        <Select label="添加影像" value="" disabled={d.nodes.length>=36||d.nodes.filter(q=>q.plate).length>=8} items={[[ '', '添加影像…'],...library.map((a,i)=>[a.id,(i+1)+'  '+a.name] as [string,string])]} onChange={v=>{const a=library.find(q=>q.id===v);if(a)append(makePlate(a,d))}}/>
        <Icon icon={Film} title={'用当前范围建多屏画廊 · '+scope.length+' 份'} size={15} disabled={protectedNodes||!scope.length} onClick={()=>presets(103)}/>
      </div>}
      <div className="row w3-insert">
       <input type="file" accept=".glb,.obj" aria-label="模型文件" hidden ref={input} onChange={e=>{void addFile(e.target.files?.[0]);e.currentTarget.value=''}}/>
       <Button icon={Upload} size={14} className="smol" title="导入内嵌贴图的 GLB 2.0 模型或 OBJ 几何" onClick={()=>input.current?.click()} disabled={loading||d.nodes.length>=36}>导入模型</Button>
       <Button icon={Lightbulb} size={14} className="smol" onClick={addLight} disabled={d.lights.length>=8}>加灯</Button>
      </div>
      <div className="scroll w3-tree">
        {rows.map(({id:r,name,item,lamp,glyph:Glyph})=>{
           const node=item||lamp
           return <div className={'w3-item row'+(id===r?' chosen':'')} key={r}>
             <button className="w3-name row" style={{paddingLeft:6+hierarchy(item)}} onClick={()=>select(r)} title={name} aria-pressed={id===r}><Glyph size={14}/><span className="ellipsis">{name}</span></button>
             {item&&<Icon title={(item.locked?'解锁':'锁定')+name} size={12} icon={item.locked?Lock:Unlock} active={item.locked} onClick={()=>choose({...d,nodes:d.nodes.map(v=>v===item?{...v,locked:!v.locked}:v)},r)}/>}
             {node&&<Icon title={(node.off?'显示':'隐藏')+name} size={13} disabled={item?.locked} icon={node.off?EyeOff:Eye} onClick={()=>choose(item?{...d,nodes:d.nodes.map(v=>v===item?{...v,off:!v.off}:v)}:{...d,lights:d.lights.map(t=>t===lamp?{...t,off:!t.off}:t)},r)}/>}
           </div>
        })}
      </div>
      <div className="w3-item-ops row">
        <Button icon={Copy} size={14} className="smol" disabled={cam} onClick={copy}>复制节点</Button>
        <span className="grow"/>
        <Icon icon={Trash2} title="删除节点" disabled={cam||n?.locked||!!n&&d.nodes.length<=1} onClick={remove}/>
      </div>
      <div className="w3-guide"><b>视窗操作</b><span>右键环绕 · 滚轮推拉</span><span>Ctrl 拖动调整深度</span><span>Shift 微调 · K 关键帧</span></div>
    </section>

    <section className="w3-mid">
      <div className="w3-tools row">
        {([['move','移动物体',Move],['spin','旋转物体',Rotate3D],['scale','缩放物体',Scale3d],['orbit','环绕相机',Orbit],['pan','平移相机',Hand]] as const).map(([value,label,glyph])=><Icon key={value} title={label} active={mode===value} icon={glyph} onClick={()=>M(value)}/>)}
        <span className="grow"/>
        <Icon title="网格与轴心" active={grid} icon={Grid3X3} onClick={()=>G(!grid)}/>
        <Icon title="静止时以原尺寸渲染" icon={Focus} active={full} onClick={()=>R(!full)}/>
        <Select label="视窗底图" value={bg} items={[[ 'dark','深色'],['light','浅色'],['checks','棋盘格'],['monitor',match?'同步底片':'参考帧']]} onChange={C}/>
      </div>
      {loading?<div className="w3-clue grow"><LoaderCircle size={24} className="spin"/>读取三维模型</div>:<WorldView sync={match?.at} shown={shown} auto={auto} d={d} id={id} frame={frame} playing={playing} bg={bg} grid={grid} full={full} models={files} mode={mode} onStatus={T} geometry={I} select={select} update={edit}/>}
      <div className="w3-nav row">
        <Icon title="回到首帧" icon={SkipBack} onClick={()=>jump(0)}/>
        <Icon title="三维上一帧" icon={StepBack} onClick={()=>jump(frame-1)}/>
        <Icon title={playing?'暂停三维预览':'播放三维预览'} icon={playing?Pause:Play} active={playing} onClick={play}/>
        <Icon title="三维下一帧" icon={StepForward} onClick={()=>jump(frame+1)}/>
        <span className="w3-time">{tc(frame,d.fps)}</span>
        <span className="grow"/>
        <button type="button" className={'w3-auto'+(auto?' on':'')} aria-label="自动记录关键帧" title={auto?'修改参数时记录到当前帧。点此改成全段调整。':'修改数值时同步调整同一节点的整段动画。点此改成自动记录。'} aria-pressed={auto} onClick={()=>D(!auto)}><Diamond size={12}/>{auto?'自动记录':'全段调整'}</button>
        <NumberBox label="三维当前帧" min={0} max={d.frames-1} digits={0} unit="帧" value={frame} onChange={jump}/>
        <Icon title={key?'移除本帧关键帧':'记录本帧关键帧'} active={!!key} disabled={n?.locked||!!key&&keys.length<=1} icon={Diamond} onClick={toggle}/>
      </div>
      <div className="w3-ruler w3-lane"><span>时间 · 帧</span>
       <div className="w3-path" onPointerDown={seek}>{[0,.25,.5,.75,1].map(t=><span style={{left:t*100+'%'}} key={t}>{Math.round((d.frames-1)*t)}</span>)}<i className="w3-cursor" style={{left:pos(frame)}}/></div>
      </div>
      <div className="scroll w3-ticks" ref={lane}>
       {rows.map(({id:v,name,item,keys:list,lamp})=><div className={'w3-lane'+(v===id?' chosen':'')} key={v}>
         <button className="ellipsis" aria-label={'动画轨 '+name} onClick={()=>select(v)}>{name}</button>
         <div className={'w3-path '+(item?'node':lamp?'lamp':'cam')} onPointerDown={e=>{select(v);seek(e)}}>
           <b className={item?.off||lamp?.off?'mute':''} style={{left:pos(item?.first||0),right:pos(d.frames-1-(item?.last??d.frames-1))}}/>
           {item&&!item.locked&&(['first','last'] as const).map(side=><span key={side} title={(side==='first'?'入点':'出点')+' · '+item[side]} style={{left:pos(item[side])}} className={'w3-edge '+side} onPointerDown={e=>range(e,item,side)}/>)}
           {list.map(k=><button key={k.f} aria-label={name+' 第'+k.f+'帧'} title={'第 '+k.f+' 帧 · '+worldLabel(k)} className={'w3-key'+(k.f===frame?' on':'')} style={{left:pos(k.f)}} onPointerDown={e=>dragKey(e,v,k)}/>)}
           <i className="w3-cursor" style={{left:pos(frame)}}/>
         </div>
       </div>)}
      </div>
    </section>
    <Controls3D auto={auto} d={d} id={id} frame={frame} update={edit} toggle={toggle} info={n?.file?info.get(n.file.key):undefined}/>
  </div>
 </Modal>
}
