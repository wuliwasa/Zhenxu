import React,{useState,useRef} from 'react'
import {Plus,RotateCcw,Trash2,ChevronLeft,ChevronRight} from 'lucide-react'
import {active,findClip,mediaBy,clamp,tc} from '../core/model'
import {figure,figureSVG,shapes,type Figure,type FigureKind,type Vertex,dimensionsOf,visibleFigure,needsStroke} from '../core/figure'
import {clock} from './clock'
import {Modal,NumberBox,Footer,Button,Icon,Select,Switch,drag} from './common'
import {pointTo,useProject,getS,run,close,state} from './store'
import './figure.css'
const picture=(d:Figure)=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(figureSVG(d,1024))
const presets=(Object.keys(shapes) as FigureKind[]).map(k=>({kind:k,pic:picture({...figure(k),width:['line','focus','ring','path'].includes(k)?.065:0,stroke:'#afbfcb',fill:'#afbfcb',gradient:false})}))
const palette=['#ffffff','#171a20','#ffda57','#ff784f','#f45c80','#9b71ef','#6194fa','#6de4c2']
export function FigureDialog({data}:{data:{id?:string}}){
 const p=useProject(),s=active(p),[revision]=useState(p.revision)
 const c=findClip(s,data.id)?.c,asset=mediaBy(p,c?.asset)
 const [d,D]=useState<Figure>(()=>asset?.figure||figure())
 const [size,S]=useState(asset?.figure?Math.max(asset.w,asset.h):2048),[busy,B]=useState(false)
 const range=s.in!=null&&s.out!=null,start=range?s.in!:clock.frame
 const [len,L]=useState(range?s.out!-start:Math.round(s.fps*4))
 const [scale,Z]=useState(38),[sel,N]=useState(0)
 const stage=useRef<HTMLDivElement>(null)
 const update=(patch:Partial<Figure>)=>D(old=>({...old,...patch}))
 const select=(k:FigureKind)=>{N(0);D(figure(k));Z(k==='solid'?100:38)}
 const color=(key:'fill'|'end'|'stroke',title:string)=><input type="color" aria-label={title} title={title} value={d[key]} onChange={e=>update({[key]:e.target.value})}/>
 const slider=(key:'opacity'|'angle'|'width'|'radius'|'inner'|'sides',title:string,max:number,min=0,scale=100,step=1,unit='%')=>
   <div className="figure-slider"><span>{title}</span><input type="range" aria-label={title+'滑杆'} value={d[key]*scale} min={min} max={max} step={step} onChange={e=>update({[key]:+e.target.value/scale})}/>
   <NumberBox label={title} value={d[key]*scale} min={min} max={max} step={step} unit={unit} digits={step===1?0:1} onChange={v=>update({[key]:v/scale})}/></div>
 const {w,h}=dimensionsOf(d,size),bad=!visibleFigure(d),stale=p.revision!==revision
 const submit=async()=>{
  if(stale||bad||busy)return
  B(true)
  const r=await run('figure',{id:data.id,figure:d,scale:scale/100,len,start,size,project:p.id,revision})
  if(!r){B(false);return}
  if(state.modal?.data===data)close()
  if(state.snap?.project.id===p.id){const hit=findClip(getS(),r.ids[0]);if(hit)pointTo(hit.c)}
 }
 const pad=d.width/2*Math.min(w,h)
 const pt=(u:number,v:number)=>({left:((pad+u*(w-2*pad))/w*100)+'%',top:((pad+v*(h-2*pad))/h*100)+'%'})
 const vertex=(x:number,y:number,rect:DOMRect):Vertex=>[clamp(((x-rect.left)/rect.width*w-pad)/(w-2*pad),0,1),clamp(((y-rect.top)/rect.height*h-pad)/(h-2*pad),0,1)]
 function setPt(e:React.PointerEvent,i:number){
   e.stopPropagation();N(i)
   const rect=stage.current!.getBoundingClientRect()
   drag(e,v=>update({points:d.points.map((p,k)=>k===i?vertex(v.clientX,v.clientY,rect):p)}),(_,cancel)=>{if(cancel)update({points:d.points})},'crosshair')
 }
 function insert(pt?:Vertex){
   if(d.points.length>=64)return
   const a=d.points[sel],b=d.points[(sel+1)%d.points.length]
   const points=[...d.points];points.splice(sel+1,0,pt||[(a[0]+b[0])/2,(a[1]+b[1])/2]);N(sel+1);update({points})
 }
 const clear=()=>{N(0);D(asset?.figure||figure(d.kind))}
 const isPath=d.kind==='path',stroke=needsStroke(d)
 return <Modal title={data.id?'编辑图形':'添加图形'} wide="figure-dialog" onCancel={()=>{if(!busy)close()}}
 footer={<Footer left={<small>{stale?'工程已变更，请重新打开面板':bad?'需要填充或描边':data.id?'仅更新当前片段，保留已有动画和特效。':'从 '+tc(start,s.fps)+' 起，放在独立画面轨。'}</small>}
  ok={data.id?'更新图形':'放入时间线'} disabled={stale||bad} busy={busy} onOK={submit} onCancel={()=>{if(!busy)close()}}/>}>
  <div className="figure-main">
   <div className="figure-left">
    <div className="figure-shelf">{presets.map(({kind,pic})=><button key={kind} aria-pressed={kind===d.kind} onClick={()=>select(kind)}>
     <img width={38} height={27} src={pic} alt=""/><span>{shapes[kind]}</span></button>)}</div>
    <div className="figure-well"><div className="figure-inner">
     <div className={'figure-geo '+(isPath?'path':'')} ref={stage} style={{aspectRatio:d.ratio,width:`min(100cqw, ${d.ratio*100}cqh)`}} onDoubleClick={e=>{
       if(isPath&&e.target===e.currentTarget)insert(vertex(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect()))
     }}>
      <img alt="" src={picture(d)} width={w} height={h}/>
      {isPath&&d.points.map(([u,v],i)=><button key={i} onPointerDown={e=>setPt(e,i)} onClick={()=>N(i)} aria-pressed={sel===i} aria-label={'控制点 '+(i+1)} style={pt(u,v)}/>)}
     </div>
    </div></div>
    <div className="row figure-meta"><span>{isPath?'拖动控制点 · 双击空白处插点':'透明区域显示为棋盘格'}</span><span className="grow"/><small>{w} × {h} px</small></div>
   </div>
   <div className="figure-options">
    <div className="row"><strong>{shapes[d.kind]}</strong><span className="grow"/><Icon icon={RotateCcw} size={14} title="还原图形" onClick={clear}/></div>
    <div className="figure-prop"><span>宽高比</span><NumberBox value={d.ratio} min={.1} max={10} step={.05} digits={3} unit="∶ 1" label="图形宽高比" onChange={ratio=>update({ratio})}/><Button className="smol" onClick={()=>update({ratio:1})}>等宽高</Button><Button className="smol" onClick={()=>update({ratio:clamp(s.w/s.h,.1,10)})}>同画幅</Button></div>
    {(d.kind==='star'||d.kind==='polygon')&&slider('sides','角数',32,3,1,1,'')}
    {d.kind==='star'&&slider('inner','内半径',95,5)}
    {(d.kind==='arrow'||d.kind==='double')&&slider('inner','箭杆宽度',95,5)}
    {d.kind==='rect'&&slider('radius','圆角',50)}
    {isPath&&<>
      <div className="row"><Switch checked={d.closed} onChange={closed=>update({closed})}>闭合</Switch><Switch checked={d.smooth} onChange={smooth=>update({smooth})}>平滑曲线</Switch></div>
      <div className="row"><Icon icon={ChevronLeft} title="上一个点" onClick={()=>N((sel+d.points.length-1)%d.points.length)}/><span>{sel+1} / {d.points.length}</span>
       <Icon icon={ChevronRight} title="下一个点" onClick={()=>N((sel+1)%d.points.length)}/><span className="grow"/><Icon icon={Plus} title="插入控制点" disabled={d.points.length>=64} onClick={()=>insert()}/><Icon icon={Trash2} title="移除控制点" disabled={d.points.length<=2} onClick={()=>{update({points:d.points.filter((_,i)=>i!==sel)});N(Math.max(0,sel-1))}}/></div>
    </>}
    {!stroke&&<>
     <div className="figure-prop figure-top"><span>填充</span>{color('fill','填充颜色')}{d.gradient&&color('end','渐变终点颜色')}<span className="grow"/><Switch checked={d.gradient} onChange={gradient=>update({gradient})}>渐变</Switch></div>
     <div className="figure-palette">{palette.map(fill=><button key={fill} aria-label={'填充 '+fill} style={{background:fill}} onClick={()=>update({fill,opacity:d.opacity||1})}/>)}</div>
     {slider('opacity','填充强度',100)}
     {d.gradient&&slider('angle','渐变方向',360,-360,1,1,'°')}
    </>}
    <div className="figure-prop figure-top"><span>描边</span>{color('stroke','描边颜色')}<span className="grow"/><Switch checked={d.dash} onChange={dash=>update({dash})}>虚线</Switch></div>
    {slider('width','线宽',25,0,100,.1)}
    <div className="figure-prop figure-top"><span>精度</span><Select label="图形长边" value={size} onChange={v=>S(+v)} items={[1024,2048,4096].map(x=>[x,'长边 '+x+' px'])}/></div>
    {!data.id&&<div className="figure-prop"><span>入轨</span><NumberBox value={len/s.fps} unit="秒" min={1/s.fps} max={86400} step={.1} digits={3} label="图形时长" onChange={v=>L(Math.max(1,Math.round(v*s.fps)))}/><NumberBox value={scale} unit="%" min={2} max={1200} label="图形缩放" onChange={Z}/></div>}
   </div>
  </div>
 </Modal>
}
