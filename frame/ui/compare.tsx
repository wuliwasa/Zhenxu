
import React,{useEffect,useRef,useMemo,useState,useLayoutEffect} from 'react'
import {ArrowLeft,ArrowRight,Flag,Focus,Scan,ZoomIn,ZoomOut,LoaderCircle,FolderOpen,FileImage,SlidersHorizontal,Check} from 'lucide-react'
import {active,clamp,lengthOf,tc,mediaBy,type Mark} from '../core/model'
import {full,type Point,type Region as Rect,type Inspection as Result,type Review,within,moved,region,samplePoint,movedTo,pixelAt,position} from '../core/review'
import {alignment,coords,drawSheet,paint,contentBox,samples,sampleLabel,labelDelta} from './inspection-sheet'
import {MeterPanel} from './signal'
import {type Readout,grayLabel,signalDelta} from '../core/signal'
import {clock} from './clock'
import {call,use,run,fail,toast,close,popup,version,gotoFrame,edit} from './store'
import {Modal,Button,Icon,Select,NumberBox,drag,Switch} from './common'
function load(src?:string):Promise<HTMLImageElement|undefined>{
 if(!src)return Promise.resolve(undefined)
 return new Promise(resolve=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>resolve(undefined);i.src=src})
}
export function CompareDialog({data}:{data:{rev?:number;mark?:Mark;conform?:import('../core/conform').ReturnList}}){
 const snap=use('snap')!,p=snap.project,s=active(p),history=snap.history.filter(x=>x.revision!==p.revision)
 const preset=data.mark?.review
 const [rev,R]=useState<number>(data.rev||history.find(row=>row.revision===preset?.baseline)?.revision||history[0]?.revision||0),[at,A]=useState(clamp(data.mark?.frame??clock.frame,0,Math.max(0,lengthOf(s)-1)))
 const [result,D]=useState<Result>(),[box,Z]=useState<Rect>(data.mark?.region||full),[bright,B]=useState(preset?.brightness||1),[note,N]=useState(data.mark?.text||'')
 const [pin,I]=useState<Point|undefined>(preset?.pin)
 const [left,L]=useState(preset?.original||''),[middle,M]=useState(preset?.previous||'')
 const [leftShift,LS]=useState(preset?.shiftA||0),[midShift,MS]=useState(preset?.shiftB||0)
 const [advanced,T]=useState(!!left||!!middle||!!preset?.program),[keep,K]=useState(true)
 const [cursor,C]=useState<Point>(),[pending,P]=useState(true),[save,V]=useState(''),[error,E]=useState('')
 const [quality,Q]=useState(preset?.meter?4320:1080),[compareMode,H]=useState('normal')
 const [diameter,rad]=useState(preset?.meter||5),[read,measured]=useState<Readout>()
 const meter=quality===4320?diameter:undefined
 const [batch,U]=useState(''),cancel=useRef(false)
 const marks=s.marks.filter(m=>m.frame<lengthOf(s))
 const [adding,Add]=useState(false)
 const layers=useMemo(()=>p.media.filter(m=>m.kind!=='audio').map(m=>[m.id,m.name] as [string,string]),[p.media])
 const options=(value:string,automatic:string):[string,string][]=>[['',automatic],...value&&!layers.some(([id])=>id===value)?[[value,'已移除 · 请重新选择'] as [string,string]]:[],...layers]
 useEffect(()=>{cancel.current=false;return ()=>{cancel.current=true}},[])
 const images=useRef<(HTMLImageElement|undefined)[]>([]),canvases=useRef<(HTMLCanvasElement|null)[]>([])
 const z=1/box[2]
 const focus=samplePoint(box,pin),arrow=pin&&within(box,pin)?pin:undefined
 const [fx,fy]=pixelAt(focus,s.w,s.h)
 const refs:Review={program:preset?.program,noCaptions:preset?.noCaptions,meter,original:left||undefined,previous:middle||undefined,shiftA:left?leftShift:0,shiftB:middle||preset?.program?midShift:0}
 const spec:Review={...refs,brightness:bright,pin:arrow,baseline:rev||undefined}
 const changePoint=(x:number,y:number,zoom=false)=>{
   const pt=position(x,y,s.w,s.h)
   I(pt);Z(zoom?region(z===1?3:z,pt[0],pt[1]):movedTo(box,pt))
 }
 const max=Math.max(0,lengthOf(s)-1)
 const selected=use('focus')[0]
 const prev=()=>A(i=>clamp(i-1,0,max)),next=()=>A(i=>clamp(i+1,0,max))
 useEffect(()=>{
  let old=false
  P(true);V('');E('');D(undefined);images.current=[]
  const timer=window.setTimeout(async()=>{
   try{
    const res=await call<Result>('inspect',{at,rev,clip:data.mark?undefined:selected,asset:data.mark?.source?.asset,short:quality,review:refs})
    if(old){if(res.token)void call('inspect-release',{token:res.token});return}
    const pictures=await Promise.all([load(res.source),load(res.old),load(res.current)])
    if(old){if(res.token)void call('inspect-release',{token:res.token});return}
    if(!pictures[2]&&res.current)throw Error('当前图片解码失败')
    images.current=pictures;D(res)
   }catch(e){if(!old)E(String((e as Error).message))}
   finally{if(!old)P(false)}
  },120)
  return ()=>{clearTimeout(timer);old=true}
 },[at,rev,p.revision,selected,quality,left,middle,leftShift,midShift])
 useEffect(()=>()=>{if(result?.token)void call('inspect-release',{token:result.token})},[result?.token])
 const reading=read&&read.token===result?.token&&read.at[0]===focus[0]&&read.at[1]===focus[1]&&read.radius===Math.floor(diameter/2)?read:undefined
 useEffect(()=>{
   if(!result?.token)return
   let live=true
   const timer=window.setTimeout(()=>{
      call<Readout>('inspect-sample',{token:result.token,at:focus,diameter}).then(row=>{if(live)measured(row)}).catch(e=>{if(live)E(e.message)})
   },20)
   return ()=>{live=false;clearTimeout(timer)}
 },[result?.token,focus[0],focus[1],diameter])
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
    if((e.target as HTMLElement).matches('input,textarea,select'))return
    if(e.key==='ArrowLeft'){e.preventDefault();prev()}
    if(e.key==='ArrowRight'){e.preventDefault();next()}
  }
  window.addEventListener('keydown',key)
  return ()=>window.removeEventListener('keydown',key)
 },[max])
 const pixels=useMemo(()=>result?samples(images.current,focus):[],[result,fx,fy,s.w,s.h,focus[0],focus[1]])
 const painted=useMemo(()=>{
   if(!result)return []
   return images.current.map((img)=>{
     const c=document.createElement('canvas');c.width=960;c.height=540
     paint(c.getContext('2d')!,img,c.width,c.height,box,bright,arrow)
     return c
   })
 },[result,box,bright,arrow])
 useLayoutEffect(()=>{
  for(const [i,c] of canvases.current.entries()){
   if(!c)continue
   const g=c.getContext('2d')!
   if(!painted[i]){g.clearRect(0,0,c.width,c.height);continue}
   const area=contentBox(images.current[i],c.width,c.height,box)
   g.drawImage(painted[i],0,0)
   if(i===2&&compareMode!=='normal'&&images.current[1]&&images.current[2]){
     g.save()
     if(compareMode==='wipe'){
       const split=Math.round(area.x+(cursor?.[0]??.5)*area.w)
       g.beginPath();g.rect(0,0,split,c.height);g.clip();g.drawImage(painted[1],0,0)
       g.fillStyle='#65e4c5';g.fillRect(split-2,0,2,c.height)
     }else{g.globalCompositeOperation='difference';g.drawImage(painted[1],0,0)}
     g.restore()
   }
   if(cursor&&images.current[i]){
    const x=area.x+cursor[0]*area.w,y=area.y+cursor[1]*area.h
    g.save();g.strokeStyle='#ffdf77';g.lineWidth=2;g.setLineDash([8,6])
    g.beginPath();g.moveTo(x,0);g.lineTo(x,c.height);g.moveTo(0,y);g.lineTo(c.width,y);g.stroke();g.restore()
   }
  }
 },[painted,box,cursor,compareMode])
 function zoom(v:number,x=focus[0],y=focus[1]){Z(region(clamp(v,1,32),x,y))}
 const rectAt=(el:HTMLCanvasElement)=>{
   const i=canvases.current.indexOf(el),r=el.getBoundingClientRect(),v=contentBox(images.current[i],r.width,r.height,box)
   return {left:r.left+v.x,top:r.top+v.y,width:v.w,height:v.h}
 }
 const pos=(e:React.MouseEvent<HTMLCanvasElement>|React.PointerEvent<HTMLCanvasElement>):Point=>{const r=rectAt(e.currentTarget);return [clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)]}
 function pan(e:React.PointerEvent<HTMLCanvasElement>){
  const r=rectAt(e.currentTarget)
  const [x,y]=pos(e);let changed=false
  drag(e,m=>{
    if(Math.abs(e.clientX-m.clientX)+Math.abs(e.clientY-m.clientY)<3&&!changed)return
    changed=true
    Z(moved(box,(e.clientX-m.clientX)/r.width*box[2],(e.clientY-m.clientY)/r.height*box[3]))
  },(_,cancel)=>{if(!changed&&!cancel)changePoint(...pixelAt([box[0]+x*box[2],box[1]+y*box[3]],s.w,s.h),!e.shiftKey)},'grabbing')
 }
 const old=history.find(x=>x.revision===rev)
 const a=mediaBy(p,result?.asset)
 function makeTitles(r:Result|undefined,v:number,config:Review){
   const src=mediaBy(p,r?.asset)
   const leftLabel=config.original?'原片 · '+(r?.name||'自选'):'原片'
   const num=r?.sourceFrame||0
   return [leftLabel+(src?.kind==='video'?' · '+(r?.vfr&&!r.pts?'约':'')+'F'+(num+1):''),config.previous?'上版 · '+(r?.referenceName||'自选')+(r?.old?' · F'+(r.oldFrame+1):''):v?'历史版 · '+version(v):'无历史版','当前 · '+version(p.revision)]
 }
 const titles=makeTitles(result,rev,refs)
 const pickMark=()=>({frame:at,region:box,review:spec,text:note,source:a&&result?.source&&result.sourceTime>=0?{asset:a.id,t:result.sourceTime}:undefined})
 async function addPoint(){
   if(adding||!result?.current)return
   Add(true)
   try{
     const saved=await edit('加入复核清单',{op:'marker',...pickMark(),kind:'warn',text:note.trim()||'复查 '+coords(focus,s)})
     if(saved){toast('已加入复核清单 · '+coords(focus,s));N('')}
   }catch(e){fail(e)}finally{Add(false)}
 }
 const saveImage=async(c:HTMLCanvasElement,frame:number,multi=false)=>{
    const b=await new Promise<Blob|null>(r=>c.toBlob(r,'image/png'))
    if(!b)throw Error('没有生成图像')
    return await call<string>('save-sheet',{id:p.id,revision:p.revision,batch:multi,frame,bytes:new Uint8Array(await b.arrayBuffer())})
 }
 const batchImage=async()=>{
    if(!marks.length||batch||pending)return
    cancel.current=false;V('')
    const saved:string[]=[]
    try{
      for(let k=0;k<marks.length;k+=6){
        const part=marks.slice(k,k+6)
        const sheet=document.createElement('canvas');sheet.width=2064;sheet.height=part.length*640
        const g=sheet.getContext('2d')!
        for(const [i,m] of part.entries()){
          if(cancel.current)return
          U('取帧 '+(k+i+1)+' / '+marks.length)
          const saved=keep&&m.review?m.review:undefined
          const config:Review=saved?{...saved,meter:saved.meter||meter}:refs
          const baseline=saved?.baseline&&history.some(k=>k.revision===saved.baseline)?saved.baseline:rev
          const r=await call<Result>('inspect',{at:m.frame,asset:m.source?.asset,rev:baseline,short:quality,review:config,measure:samplePoint(m.region||full,m.review?.pin)})
          if(cancel.current)return
          if(!r.current||r.rev!==p.revision)throw Error('取帧中断，检查原片或工程版本。已完成的对照图会保留。')
          const imgs=await Promise.all([load(r.source),load(r.old),load(r.current)])
          if(r.missing)throw Error('第 '+(k+i+1)+' 处标记 · '+r.missing)
          const b=m.region||full,labels=makeTitles(r,baseline,config)
          const row=drawSheet(imgs,labels,r,s,b,m.review?.pin,saved?.brightness||bright,m.text,p.name+'　·　'+s.name+'　/　标记 '+(k+i+1)+'　/　'+(m.resolved?'已解决':m.kind==='warn'?'待复核':m.kind==='ok'?'已确认':'备注'),r.readout)
          g.drawImage(row,0,i*640)
          row.width=row.height=1
        }
        if(cancel.current)return
        saved.push(await saveImage(sheet,part[0].frame,true));sheet.width=sheet.height=1
      }
      if(saved.length){V(saved[0]);toast('已保存 '+saved.length+' 张对照图，共 '+marks.length+' 处标记')}
    }catch(e){fail(e)}finally{U('')}
 }
 const exportImage=async()=>{
  if(!result?.current||pending)return
  try{
    const c=drawSheet(images.current,titles,result,s,box,arrow,bright,note,p.name+'　·　'+s.name+'　/　同帧复核',reading)
    V(await saveImage(c,at))
  }catch(e){fail(e)}
 }
 return <Modal title="同帧对比" wide="wide compare" heading={<small>{preset?.program?'时间线同帧 · ':''}{preset?.noCaptions?'隐藏对白字幕 · ':''}项目坐标从左上角起算 · {s.w} × {s.h}</small>} footer={<>
   <Button icon={Scan} disabled={!!batch} onClick={()=>popup('conform',{rev,asset:middle,shift:midShift,area:box,at,brightness:bright,job:data.conform?.job,back:data.conform})}>{data.conform?'返回验版':'逐帧验版'}</Button>
   <Button icon={Flag} disabled={pending||!!batch||!result?.current} onClick={()=>{gotoFrame(at);popup('marker',pickMark())}}>标记当前区域</Button>
   <Button icon={Check} disabled={pending||!!batch||adding||!result?.current||!!result.missing} onClick={addPoint}>加入复核清单</Button>
   {save?<button className="link" onClick={()=>run('reveal',{file:save})}><FolderOpen size={15}/>已保存，定位文件</button>:<Button icon={FileImage} disabled={pending||!result?.current||!!batch||!!result.token&&!reading} onClick={exportImage}>保存对照图</Button>}
   {batch?<Button onClick={()=>{cancel.current=true}}>{batch} · 停止</Button>:!!marks.length&&<Button disabled={pending} onClick={batchImage}>导出全部标记 · {marks.length}</Button>}
   <span className="grow"/><Button onClick={()=>{close();gotoFrame(at)}} className="primary">回到此帧</Button>
 </>}>
 <div className="compare-toolbar">
  <span>历史版本</span><Select label="历史版本" disabled={!old||!!middle} value={rev} onChange={v=>R(+v)} items={history.length?history.map(x=>[x.revision,version(x.revision)+' · '+x.label]):[[0,'暂无历史']]}/>
  <Icon icon={SlidersHorizontal} title="指定参考文件及偏移" active={advanced||!!left||!!middle} onClick={()=>T(!advanced)}/>
  <span className="grow"/>
  <Select label="对照显示" value={compareMode} onChange={H} disabled={!result?.old} items={[[ 'normal','三栏'],['wipe','划像'],['diff','差值']]}/>
  <span>亮度</span><Select label="比较显示亮度" value={bright} items={[[1,'1×'],[1.5,'1.5×'],[2.35,'2.35×'],[3,'3×'],[4,'4×']]} onChange={v=>B(+v)}/>
  <div className="row tight"><Icon icon={ZoomOut} title="缩小" onClick={()=>zoom(z/1.5)}/><time>{+z.toFixed(1)}×</time><Icon icon={ZoomIn} title="放大" onClick={()=>zoom(z*1.5)}/></div>
  <Icon icon={Scan} title="复位对照范围" onClick={()=>{Z(full);B(1);I(undefined)}}/>
  <Select value={quality} label="取帧精度" onChange={v=>Q(+v)} items={[[540,'快速'],[1080,'精细'],[2160,'原画 ≤ 4K'],[4320,'10 位取样 ≤ 4K']]}/>
 </div>
 {advanced&&<div className="review-files">
  <span>左栏</span><Select value={left} label="原片参考" items={options(left,'自动溯源')} onChange={v=>{L(v);LS(0)}}/>
  <NumberBox label="原片偏移" value={leftShift} onChange={LS} min={-12000000} max={12000000} digits={0} unit="帧" disabled={!left}/>
  <span>中栏</span><Select value={middle} label="上版参考" items={options(middle,'按历史版本匹配')} onChange={v=>{M(v);MS(0)}}/>
  <NumberBox label="上版偏移" value={midShift} onChange={MS} min={-12000000} max={12000000} digits={0} unit="帧" disabled={!middle&&!preset?.program}/>
  <small>指定文件按时间线取帧，正值向后取。</small>
 </div>}
 <div className="compare-cells">
  {titles.map((title,i)=><div className="compare-cell" key={i}>
    <div className="between"><strong className="ellipsis" title={title}>{i===2&&result?.old&&compareMode!=='normal'?(compareMode==='diff'?'上版 / 当前 · 差值':'左上版 · 右当前'):title}</strong><time>{i===0?result?.name?result.sourceCode||result.sourceTime.toFixed(3)+' s':'':i===1&&result?.old?result.oldCode||tc(result.oldFrame,result.oldFps||s.fps):i===2?tc(at,s.fps):''}</time></div>
    <div className="comparison"><canvas width={960} height={540} ref={el=>{canvases.current[i]=el}} onWheel={e=>{const [x,y]=pos(e);const v=clamp(z*(e.deltaY<0?1.25:.8),1,32);Z(moved([box[0]+x*(box[2]-1/v),box[1]+y*(box[3]-1/v),1/v,1/v]))}} onPointerMove={e=>{if(!e.buttons)C(pos(e))}} onPointerLeave={()=>C(undefined)} onPointerDown={pan}/>{pending&&<div><LoaderCircle className="spin" size={20}/></div>}</div>
    <div className="review-pixel"><span>{result?.token?grayLabel(reading?.rows[i]):sampleLabel(pixels[i])}</span><span>{i===2?result?.token?signalDelta(reading):labelDelta(pixels):''}</span><span>{pixels[i]?.size}</span></div>
   </div>)}
 </div>
 {!!meter&&<MeterPanel read={reading} diameter={diameter} change={rad}/>}
 <div className="compare-time"><Icon icon={ArrowLeft} title="对比上一帧" disabled={!at} onClick={prev}/><time>{tc(at,s.fps)}</time><Icon icon={ArrowRight} title="对比下一帧" disabled={at>=max} onClick={next}/><input className="grow" type="range" min={0} max={max} step={1} value={at} aria-label="比较帧" onChange={e=>A(+e.target.value)}/><span>第 {at+1} 帧</span></div>
 <div className="row compare-labels"><div className="review-pos"><Icon icon={Focus} title={arrow?'清除箭头':'标注中心'} active={!!arrow} onClick={()=>arrow?I(undefined):changePoint(fx,fy)}/><span>X</span><NumberBox label="复核横坐标" value={fx} digits={0} min={0} max={s.w-1} onChange={x=>changePoint(x,fy)}/><span>Y</span><NumberBox label="复核纵坐标" value={fy} digits={0} min={0} max={s.h-1} onChange={y=>changePoint(fx,y)}/></div>{cursor&&<span>指针 {coords([box[0]+cursor[0]*box[2],box[1]+cursor[1]*box[3]],s)}</span>}<span className="grow ellipsis">{result?.name}</span>
  {result?.vfr&&(result.pts?<span className="accent">可变帧率 · 按显示时间戳</span>:<span className="amber">可变帧率 · 源帧号为估算</span>)}{result?.missing?<span className="red">{result.missing}</span>:result?.offline?<span className="amber">部分原片离线或已更改</span>:<span className={result?.matched?'accent':'amber'}>{alignment(result)}</span>}</div>
 <div className="compare-help row"><span className="grow">单击标注，Shift 单击只移箭头。滚轮缩放，拖动平移。{meter?'取自提亮前 10 位合成，Y′ 标称 64–940。跨画幅按相对位置对应。':'读数取自提亮前的取帧图，跨画幅按相对位置对应。'}</span>
 {!!marks.some(m=>m.review)&&<Switch title="逐条沿用标记的参考文件、版本和亮度" checked={keep} onChange={K}>导出沿用标记设置</Switch>}</div>
 {error&&<p className="red">{error}</p>}
 <input className="full compare-note" type="text" value={note} maxLength={135} onChange={e=>N(e.target.value)} placeholder="复查说明 · 随对照图或标记保存"/>
 </Modal>
}
