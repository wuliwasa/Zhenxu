import React,{useState,useEffect,useRef,useLayoutEffect} from 'react'
import {ScanFace,Eye,EyeOff,ArrowLeft,ArrowRight,Crosshair,Trash2,Plus,Diamond,Undo2,Redo2,LocateFixed,RotateCcw} from 'lucide-react'
import {type Clip,type Asset,clamp,active,findClip,mediaBy,makeClip} from '../core/model'
import {fxNames,type EffectKind,type Effect} from '../core/looks'
import {type AreaPoint,type Area,type Regions,validRegions,areaPoint,insertPoint,plainRegions,defaultArea,boundArea,simplify} from '../core/regions'
import type {AnalysisPath} from '../core/trackpoint'
import {use,call,run,fail,useProject,toast,close,edit,running,gotoFrame,set} from './store'
import {Icon,Button,Select,Modal,NumberBox,Switch,drag,Text} from './common'
import {sourceAt,PathArea,FramePicker} from './tracking'
import {shade} from './shader'
import './regions.css'

const pct=(x:number)=>x*100+'%'
const inRange=(a:Area,f:number)=>a.lo<=f&&a.hi>f
function EffectSample({c,a,f,e}:{c:Clip;a:Asset;f:number;e:Effect}){
 const ref=useRef<HTMLCanvasElement>(null),p=useProject()
 useLayoutEffect(()=>{
   const canvas=ref.current!,box=canvas.parentElement!,source=box.querySelector<HTMLImageElement>('img')
   let frame=0
   const draw=()=>{
     cancelAnimationFrame(frame)
     frame=requestAnimationFrame(()=>{
       const img=box.querySelector<HTMLImageElement>('img')
       if(!img||!img.complete||!img.naturalWidth)return
       const w=img.naturalWidth,h=img.naturalHeight
       if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
       const clip=makeClip(a,0,active(p).fps,{len:c.len,effects:[{...e,off:false}]})
       const sample=shade(img,clip,p,w,h,Math.min(w,h),f)
       const g=canvas.getContext('2d')!
       g.clearRect(0,0,w,h);g.drawImage(sample||img,0,0,w,h)
     })
   }
   if(source?.complete)draw()
   box.addEventListener('load',draw,true)
   return ()=>{cancelAnimationFrame(frame);box.removeEventListener('load',draw,true)}
 },[p,a,c,e,f])
 return <canvas className="region-sample" ref={ref}/>
}
function KeyStrip({area,f,len,review,go}:{area?:Area;f:number;len:number;review?:number[];go:(v:number)=>void}){
 const ref=useRef<HTMLCanvasElement>(null)
 useLayoutEffect(()=>{
   const el=ref.current!,g=el.getContext('2d')!
   const paint=()=>{
    const d=window.devicePixelRatio||1,w=el.clientWidth,h=el.clientHeight
    el.width=Math.max(1,Math.round(w*d));el.height=Math.max(1,Math.round(h*d))
    g.scale(d,d)
    const x=(t:number)=>4+(w-8)*t/Math.max(1,len-1)
    if(area){
      g.fillStyle='#213b3b';g.fillRect(x(area.lo)-3,1,x(area.hi-1)-x(area.lo)+6,h-2)
      g.strokeStyle='#68d7ba';g.lineWidth=1.4;g.beginPath()
      let prev=-10
      for(const [k] of area.keys){const u=x(k);if(u-prev<1)continue;g.moveTo(u,6);g.lineTo(u,h-6);prev=u}
      g.stroke()
    }
    g.fillStyle='#f8b469'
    for(const k of review||[])g.fillRect(x(k)-1,0,2,5)
    g.fillStyle='white';g.fillRect(x(f)-1,0,2,h)
   }
   paint()
   const obs=new ResizeObserver(paint);obs.observe(el);return ()=>obs.disconnect()
 },[area,f,len,review])
 return <canvas ref={ref} className="area-keys" title="绿线为当前轨迹关键帧，橙点为复核位置。点击或拖动跳转。" onPointerDown={e=>{
    const r=e.currentTarget.getBoundingClientRect()
    const jump=(ev:PointerEvent|React.PointerEvent)=>go(Math.round(clamp((ev.clientX-r.left-4)/Math.max(1,r.width-8),0,1)*(len-1)))
    jump(e);drag(e,jump)
 }}/>
}
export function RegionsDialog({id,i}:{id:string;i?:number}){
 const p=useProject(),s=active(p),hit=findClip(s,id),a=mediaBy(p,hit?.c.asset)
 if(!hit||!a||a.kind==='audio'||hit.c.adjustment||hit.track.locked||hit.c.locked||a.offline||a.changed)return <Modal title="局部特效">请选择未锁定、原片在线的画面片段。</Modal>
 return <AreaEditor key={id+':'+i} c={hit.c} a={a} i={i}/>
}
type Draft={r:Regions;kind:EffectKind;amount:number;id?:string}
function AreaEditor({c,a,i}:{c:Clip;a:Asset;i?:number}){
 const p=useProject(),s=active(p),tasks=use('tasks'),existing=i==null?undefined:c.effects?.[i]
 const [rev]=useState({revision:p.revision,sequence:s.id,clip:c.id}),stale=rev.revision!==p.revision||rev.sequence!==s.id
 const [f,F]=useState(sourceAt(c)),[show,S]=useState(true),[lines,L]=useState(true),[busy,B]=useState(false),[hz,H]=useState(0)
 const [d,D]=useState<Draft>(()=>({r:existing?.regions??plainRegions(),kind:existing?.kind??'mosaic',amount:existing?.amount??.79,id:existing?.regions?.areas.find(x=>inRange(x,f))?.id||existing?.regions?.areas[0]?.id}))
 const past=useRef<Draft[]>([]),next=useRef<Draft[]>([])
 const [job,J]=useState(''),task=tasks.find(t=>t.id===job),pending=!!job&&(!task||running(task)),locked=pending||busy||stale
 const [status,T]=useState('')
 const {r,id,amount,kind}=d
 const area=r.areas.find(a=>a.id===id),inside=area&&inRange(area,f),point=area?areaPoint(area,f):undefined
 const scene:Effect={...existing,off:false,kind,amount,regions:r}
 const change=(patch:Partial<Draft>,prev=d)=>{
   past.current=[...past.current.slice(-39),prev];next.current=[];D({...prev,...patch})
 }
 const update=(patch:Partial<Regions>)=>change({r:{...r,...patch}})
 const modify=(q:Area)=>update({areas:r.areas.map(x=>x.id===q.id?q:x)})
 const pick=(id:string)=>{
    const x=r.areas.find(v=>v.id===id)
    D({...d,id})
    if(x&&!inRange(x,f))F(x.keys[0][0])
 }
 const add=(k:AreaPoint=[f,.5,.5,.25,.34])=>{
    if(r.areas.length>=1200){toast('一个效果最多可有 1200 段轨迹',true);return}
    const q=defaultArea(c.len,k,'手绘区域 '+(r.areas.length+1))
    change({id:q.id,r:{...r,areas:[...r.areas,q]}});L(true)
 }
 const draw=(e:React.PointerEvent<HTMLDivElement>)=>{
   if(e.button!==0||locked||r.areas.length>=1200)return
   const b=e.currentTarget.getBoundingClientRect()
   const coord=(v:React.PointerEvent|PointerEvent)=>[clamp((v.clientX-b.left)/b.width,0,1),clamp((v.clientY-b.top)/b.height,0,1)]
   const [x,y]=coord(e),q=defaultArea(c.len,[f,x,y,.18,.24],'手绘区域 '+(r.areas.length+1))
   let latest:Draft|undefined
   L(true)
   drag(e,v=>{
     const [nx,ny]=coord(v)
     if(Math.abs(nx-x)+Math.abs(ny-y)<.009&&!latest)return
     const k:AreaPoint=[f,(nx+x)*.5,(ny+y)*.5,Math.max(.012,Math.abs(nx-x)/(1+r.pad)),Math.max(.012,Math.abs(ny-y)/(1+r.pad))]
     latest={...d,id:q.id,r:{...r,areas:[...r.areas,{...q,keys:[k]}]}}
     D(latest)
   },(_,cancel)=>{if(cancel)D(d);else if(latest)change(latest);else add(q.keys[0])},'crosshair')
 }
 const adjust=(e:React.PointerEvent,q:Area,size=false)=>{
   e.stopPropagation()
   if(e.button!==0||locked)return
   const b=(e.currentTarget.closest('.track-picture') as HTMLElement).getBoundingClientRect()
   const [,x,y,w,h]=areaPoint(q,f),initial={...d,id:q.id}
   let latest:Draft|undefined
   D(initial)
   drag(e,v=>{
     const dx=(v.clientX-e.clientX)/b.width,dy=(v.clientY-e.clientY)/b.height
     const k:AreaPoint=size?[f,x,y,clamp(w+dx*2/(1+r.pad),.012,4),clamp(h+dy*2/(1+r.pad),.012,4)]:[f,clamp(x+dx,0,1),clamp(y+dy,0,1),w,h]
     latest={...initial,r:{...r,areas:r.areas.map(v=>v===q?insertPoint(q,k):v)}};D(latest)
   },(_,cancel)=>{if(cancel)D(d);else if(latest)change(latest)},size?'nwse-resize':'move')
 }
 const analyze=async(face:boolean)=>{
   B(true);T('')
   try{
     if(face)J(await call('face-areas',{...rev,hz}))
     else if(point&&inside){
       const [,x,y,w,h]=point
       J(await call('track',{...rev,at:f,hz:60,box:{x:clamp(x,0,1),y:clamp(y,0,1),w:clamp(w,.015,.82),h:clamp(h,.015,.82)}}))
     }
   }catch(e){fail(e)}finally{B(false)}
 }
 useEffect(()=>{
   if(!task||running(task))return
   J('');T(task.result?.message||task.detail)
   if(stale||task.state!=='done')return
   const found:Regions|undefined=task.result?.regions,path:AnalysisPath|undefined=task.result?.path
   if(found?.areas.length){
     const preserved=r.areas.filter(a=>a.method!=='face')
     const focus=found.areas.find(x=>inRange(x,f))||found.areas[0]
     const nr={...found,shape:r.shape,pad:r.areas.length?r.pad:found.pad,feather:r.feather,outside:r.outside,areas:[...preserved,...found.areas]}
     if(!validRegions(nr,c.len)){toast('区域轨迹已达上限，请分割片段后处理',true);return}
     change({id:focus.id,r:nr});L(true)
     if(!inRange(focus,f))F(focus.keys[0][0])
   }else if(path&&area&&point){
     const keys=simplify(path.points.map(q=>[q.f,q.x,q.y,point[3],point[4]]),.012)
     if(!keys.length)return
     const target=boundArea({...area,keys,method:area.method==='face'?'face':'track'},area.lo,area.hi)
     const review=[...new Set([...(r.review||[]),...path.points.filter(x=>x.confidence<.6&&inRange(area,x.f)).map(x=>x.f)])].sort((a,b)=>a-b).slice(0,1200)
     const updated={...r,areas:r.areas.map(v=>v===area?target:v),review,source:r.source??{hash:a.hash,first:c.offset,step:c.speed/s.fps}}
     if(validRegions(updated,c.len))change({r:updated})
     else toast('跟踪路径数据超出范围',true)
   }
 },[task?.id,task?.state])
 const cancel=()=>{if(pending)void run('task',{id:job,action:'cancel'});close()}
 const save=async(global=false)=>{
   if(locked)return
   if(!global&&!validRegions(r,c.len)){toast('区域参数有误，请检查轨迹范围。',true);return}
   const effects=[...(c.effects??[])]
   if(global)delete scene.regions
   if(i==null)effects.push(scene);else effects[i]=scene
   B(true)
   try{
     if(await edit(global?'恢复全画面效果':'应用局部特效',{op:'set',id:c.id,patch:{effects}})){
       close();set({right:'inspector',inspectTab:'effects'});gotoFrame(c.start+f);toast(global?'已恢复全画面效果':'已加入效果列表，可继续编辑或撤销')
     }
   }finally{B(false)}
 }
 const before=area?.keys.findLast(k=>k[0]<f),after=area?.keys.find(k=>k[0]>f),key=area?.keys.find(k=>k[0]===f)
 const review=r.review||[],enabled=r.areas.filter(a=>!a.off),visible=enabled.filter(x=>inRange(x,f))
 const jump=()=>{const n=review.find(v=>v>f)??review[0];F(n);const q=visibleAt(n);if(q)D({...d,id:q.id})}
 const visibleAt=(v:number)=>enabled.find(q=>inRange(q,v))
 const remove=()=>{const areas=r.areas.filter(x=>x!==area);change({r:{...r,areas},id:(areas.find(a=>inRange(a,f))||areas[0])?.id})}
 const number=(j:number,label:string)=><NumberBox label={'区域'+label} min={j<3?-200:.01} max={j<3?300:400} unit={label+' %'} digits={2} value={point![j]*100} onChange={n=>{const k=point!.slice() as AreaPoint;k[j]=n/100;modify(insertPoint(area!,k))}}/>
 const masks=lines&&visible.map(q=>{
    const [,x,y,u,v]=areaPoint(q,f),w=u*(1+r.pad),h=v*(1+r.pad)
    return <div key={q.id} className={'local-box'+(q===area?' selected':'')} title={q.name} style={{left:pct(x-w/2),top:pct(y-h/2),width:pct(w),height:pct(h),borderRadius:r.shape==='ellipse'?'50%':0}} onPointerDown={e=>adjust(e,q)}>
        {q===area&&<><i/><b onPointerDown={e=>adjust(e,q,true)}/></>}
    </div>
 })
 const doUndo=(undo=true)=>{
   const [src,dst]=undo?[past,next]:[next,past],item=src.current.pop()
   if(item){dst.current.push(d);D(item);T('')}
 }
 return <Modal title="局部特效" onCancel={cancel} wide="wide tracking-dialog regions-dialog" heading={<span className="ellipsis subtle">{a.name}　·　原片坐标</span>} footer={<>
    <Icon icon={Undo2} title="撤销区域修改" disabled={locked||!past.current.length} onClick={()=>doUndo()}/>
    <Icon icon={Redo2} title="重做区域修改" disabled={locked||!next.current.length} onClick={()=>doUndo(false)}/>
    {existing?.regions&&<Button className="smol" disabled={locked} icon={RotateCcw} onClick={()=>save(true)}>改为全画面</Button>}
    <span className="grow"/>
    {pending&&<Button onClick={()=>run('task',{id:job,action:'cancel'})}>停止计算</Button>}
    <Button onClick={cancel}>取消</Button><Button className="primary" disabled={locked||!enabled.length||i==null&&(c.effects?.length||0)>=12} onClick={()=>save()}>应用局部特效</Button>
 </>}>
 <div className="path-layout">
  <div className="path-left">
    <div className="row">
     <Button icon={Plus} className="smol" disabled={locked} onClick={()=>add()}>新增区域</Button>
     <span className="subtle ellipsis">当前帧 {visible.length} 个 · 共 {r.areas.length} 段</span>
     <span className="grow"/>
     <Switch checked={lines} onChange={L}>边框</Switch>
     <Switch checked={show} onChange={S}>效果预览</Switch>
    </div>
    <PathArea c={c} a={a} f={f} start={draw}>
      {show&&enabled.length>0&&<EffectSample c={c} a={a} f={f} e={scene}/>}
      {masks}
    </PathArea>
    <KeyStrip area={area} f={f} len={c.len} review={review} go={F}/>
    <FramePicker c={c} f={f} on={F}/>
    <div className="row tight local-navigation">
     <Icon icon={ArrowLeft} title="上一位置关键帧" disabled={!before} onClick={()=>before&&F(before[0])}/>
     <Button className={'smol'+(key?' local-on':'')} icon={Diamond} disabled={locked||!area||key&&area.keys.length===1} onClick={()=>area&&modify(key?{...area,keys:area.keys.filter(k=>k!==key)}:insertPoint(area,point!))}>{key?'删除位置帧':'记录位置帧'}</Button>
     <Icon icon={ArrowRight} title="下一位置关键帧" disabled={!after} onClick={()=>after&&F(after[0])}/>
     <small>{area?area.keys.length+' 帧':''}</small><span className="grow"/>
     {review.length>0&&<button className="link amber" onClick={jump}>下一处复核 · {review.length}</button>}
    </div>
    <div className="subtle region-tip">{pending?<><progress max={1} value={task?.progress??0}/> {task?.detail||'准备分析'}</>:stale?<span className="red">工程已变更，请重新打开。</span>:status||'在空白处拖出区域。拖动中心移动，拖动右下角缩放。位置与大小随时间插值。此处只预览当前效果。'}</div>
  </div>
  <fieldset className="path-controls scroll" disabled={locked}>
    <div className="row"><strong>人脸区域</strong><span className="grow"/><small>本机处理</small></div>
    <div className="row local-actions">
     {a.kind==='video'&&!c.freeze&&<Select value={hz} label="人脸采样" items={[[0,'逐帧'],[12,'12 次/秒'],[6,'6 次/秒']]} onChange={x=>H(+x)}/>}
     <Button className="smol grow" icon={ScanFace} onClick={()=>analyze(true)}>{r.areas.some(x=>x.method==='face')?'重新检测人脸':'检测所有人脸'}</Button>
    </div>
    <small>只定位，不辨认身份。重检会替换自动人脸轨迹。小脸、侧脸和遮挡可能漏检，请逐帧复核。</small>
    <hr/>
    <div className="row local-actions"><Select label="局部效果" value={kind} items={Object.entries(fxNames)} onChange={v=>change({kind:v as EffectKind,amount:v==='cover'||v==='negative'||v==='mirror'?1:v==='mosaic'?.79:.55})}/>
      <NumberBox label="局部强度" unit="%" value={amount*100} min={1} max={100} onChange={v=>change({amount:v/100})}/></div>
    <div className="row local-actions"><Select label="区域轮廓" value={r.shape} items={[['ellipse','椭圆'],['rect','矩形']]} onChange={v=>update({shape:v as Regions['shape']})}/><Switch title="区域之外生效" checked={r.outside} onChange={outside=>update({outside})}>反选</Switch></div>
    <div className="row tight"><NumberBox label="扩大范围" value={r.pad*100} min={0} max={200} unit="扩大 %" onChange={x=>update({pad:x/100})}/><NumberBox label="区域羽化" value={r.feather*100} min={0} max={20} step={.2} unit="羽化 %" onChange={x=>update({feather:x/100})}/></div>
    {r.outside&&<small className="amber">所有区域之外生效。没有活动区域的帧将处理整幅画面。</small>}
    <hr/>
    {area?<><div className="row tight">
      <Select value={area.id} items={r.areas.map(a=>[a.id,(a.off?'已隐藏 · ':'')+a.name+'　'+(a.lo+1)+'–'+a.hi])} label="选择区域" onChange={pick}/>
      <Icon title={area.off?'显示区域':'隐藏区域'} icon={area.off?EyeOff:Eye} onClick={()=>modify({...area,off:!area.off})}/>
      <Icon title="删除区域" icon={Trash2} onClick={remove}/>
    </div>
    <div className="row tight"><Text label="区域名称" value={area.name} onCommit={v=>modify({...area,name:v.trim()||area.name})} limit={80}/><Icon title="定位首帧" icon={LocateFixed} onClick={()=>F(area.lo)}/></div>
    <div className="row tight">{number(1,'X')}{number(2,'Y')}</div>
    <div className="row tight">{number(3,'宽')}{number(4,'高')}</div>
    <div className="row tight"><Button className="smol grow" disabled={f>=area.hi} onClick={()=>modify(boundArea(area,f,area.hi))}>从当前帧开始</Button><Button className="smol grow" disabled={f<area.lo} onClick={()=>modify(boundArea(area,area.lo,f+1))}>到当前帧结束</Button></div>
    <div className="between"><button className="link" onClick={()=>modify({...area,lo:0,hi:c.len})}>覆盖整个片段</button><small>F {area.lo+1} – {area.hi}</small></div>
    {!inside&&<button className="link amber" onClick={()=>F(area.keys[0][0])}>当前帧不在范围内，跳到区域</button>}
    {a.kind==='video'&&!c.freeze&&c.len>=2&&<Button className="smol" icon={Crosshair} disabled={!inside||area.off} title="以当前帧为基准，双向重算此区域的位置" onClick={()=>analyze(false)}>跟踪所选区域</Button>}</>:<small>可手绘多个区域，或在上方检测人脸。每个区域可单独跟踪、命名、隐藏和限定时段。</small>}
  </fieldset>
 </div>
 </Modal>
}
