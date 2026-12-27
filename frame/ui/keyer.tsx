
import React,{useState,useEffect,useRef,useLayoutEffect} from 'react'
import {Check,RotateCcw,X,Pipette,Plus,Eye,ArrowLeftRight,ScanLine} from 'lucide-react'
import {type Clip,clamp,active,findClip,makeClip,mediaBy} from '../core/model'
import {type Keyer,keyPresets,validKeyer} from '../core/keyer'
import {Modal,Button,Icon,Select,Tabs,Switch} from './common'
import {Slide} from './inspector'
import {FramePicker} from './tracking'
import {edit,call,close,useProject,setDraft,toast} from './store'
import {clock} from './clock'
import {shade} from './shader'
import './keyer.css'

const backgrounds=['trans','black','white','grey','color']
const backFill=['transparent','#000000','#ffffff','#606674','#a47ac9']
const modeLabels:[string,string][]=[['trans','透明格'],['black','黑底'],['white','白底'],['grey','灰底'],['color','紫底']]
const viewLabels:[string,string][]=[['compare','对照'],['alpha','遮罩'],['output','结果'],['source','原片']]
export function KeyDialog({id}:{id:string}){
 const p=useProject(),s=active(p),hit=findClip(s,id),a=mediaBy(p,hit?.c.asset)
 if(!hit||!a||hit.c.locked||hit.track.locked||hit.c.type!=='video')return <Modal title="精细抠像">请选择未锁定的原片。</Modal>
 return <KeyEditor key={id} c={hit.c}/>
}
function KeyEditor({c}:{c:Clip}){
 const p=useProject(),s=active(p),a=mediaBy(p,c.asset)!
 const [fingerprint]=useState(()=>JSON.stringify(c)),stale=fingerprint!==JSON.stringify(c)
 const [f,F]=useState(()=>clamp(clock.frame-c.start,0,c.len-1)),[status,D]=useState('读取原片…'),[img,I]=useState<HTMLImageElement>()
 const [model,K]=useState<Keyer>(()=>({...c.keyer||keyPresets[0].settings,enabled:true}))
 const [background,B]=useState('trans'),[view,V]=useState('compare'),[add,A]=useState(false),[hover,H]=useState(''),[split,S]=useState(50)
 const [zoom,Z]=useState('1')
 const output=useRef<HTMLCanvasElement>(null),raw=useRef<HTMLCanvasElement>(null)
 const [provisional,T]=useState<Keyer>()
 const k=provisional||model
 const channel=k.space||'rgb'
 const change=(settings:Partial<Keyer>,preview=false)=>{
   const next={...model,...settings}
   if((next.black||0)>=(next.white??1)){
      if(settings.white!=null)next.black=next.white!-.01
      else next.white=next.black!+.01
   }
   if(preview){T(next);return}
   T(undefined);K(next)
 }
 useEffect(()=>{
   let stale=false
   D('读取原片…')
   const timer=setTimeout(()=>{
     call<string>('color-frame',{clip:c.id,frame:c.start+f}).then(src=>{
       if(stale)return
       const img=new Image()
       img.onload=()=>{if(!stale){I(img);D('')}}
       img.onerror=()=>{if(!stale)D('无法解码这一帧')}
       img.src=src
     }).catch(e=>{if(!stale)D(e.message)})
   },45)
   return ()=>{clearTimeout(timer);stale=true}
 },[f,c.id])
 useLayoutEffect(()=>{
   if(!img)return
   const cv=raw.current!
   cv.width=img.naturalWidth;cv.height=img.naturalHeight
   cv.getContext('2d',{willReadFrequently:true})!.drawImage(img,0,0)
 },[img])
 useLayoutEffect(()=>{
   if(!img)return
   const cv=output.current!,w=img.naturalWidth,h=img.naturalHeight
   cv.width=w;cv.height=h
   const temp=makeClip(a,0,s.fps,{len:c.len,keyer:k})
   const pic=shade(img,temp,p,w,h,h,f)
   if(!pic){D('无法初始化图形预览');return}
   const g=cv.getContext('2d')!
   g.drawImage(pic,0,0)
   if(view==='alpha'){
     g.globalCompositeOperation='source-in'
     g.fillStyle='white';g.fillRect(0,0,w,h)
     g.globalCompositeOperation='destination-over'
     g.fillStyle='black';g.fillRect(0,0,w,h)
   }
 },[img,k,view])
 useEffect(()=>{setDraft({...c,keyer:k});return ()=>setDraft()},[c,k])
 const eyedrop=(e:React.PointerEvent,commit=false)=>{
   const cv=raw.current
   if(status||!cv)return
   const rect=cv.getBoundingClientRect()
   const x=clamp(Math.floor((e.clientX-rect.left)*cv.width/rect.width),0,cv.width-1),y=clamp(Math.floor((e.clientY-rect.top)*cv.height/rect.height),0,cv.height-1)
   const pixels=cv.getContext('2d')!.getImageData(x-2,y-2,5,5).data
   const sum=[0,0,0];let n=0
   for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>40){n++;for(let j=0;j<3;j++)sum[j]+=pixels[i+j]}
   if(!n)return
   const val='#'+sum.map(x=>Math.round(x/n).toString(16).padStart(2,'0')).join('')
   H(val)
   if(commit){
     if(e.shiftKey||add){
       const samples=model.samples||[]
       if(samples.includes(val)||model.color===val)return
       if(samples.length===5){toast('最多可添加 5 个辅助颜色',true);return}
       change({samples:[...samples,val]})
     }else change({color:val})
   }
 }
 const apply=async()=>{
   if(stale||!validKeyer(model))return
   if(await edit('精细抠像',{op:'set',id:c.id,patch:{keyer:model}}))close()
 }
 const slider=(key:'similarity'|'softness'|'black'|'white'|'spill'|'shift'|'feather',title:string,min:number,max:number,v=0,px=false)=>
 <Slide label={title} min={min} max={max} v={model[key]??v} scale={px?1:100} unit={px?'px':'%'} step={px?.25:1} preview={v=>change({[key]:v},true)} on={v=>change({[key]:v})}/>
 return <Modal title="精细抠像" heading={<span className="ellipsis subtle">{c.name}</span>} wide="key-dialog"
  footer={<><small className={'grow '+(stale?'red':'')}>{stale?'片段已变更，请关闭后重新打开。':'取样来自原片。遮罩和去溢色在调色之前生效，边缘参数按 1080 行折算。'}</small>
   <Button onClick={close}>取消</Button><Button className="primary" icon={Check} disabled={stale||!validKeyer(model)} onClick={apply}>应用抠像</Button></>}>
 <div className="key-layout">
  <div className="key-preview">
   <div className="row">
    <Tabs small items={viewLabels} value={view} onChange={V}/>
    <span className="grow"/>
    <Select label="抠像预览背景" items={modeLabels} value={background} onChange={B}/>
    <Select label="取样缩放" items={[[1,'适应'],[2,'放大 2×'],[4,'放大 4×']]} value={zoom} onChange={Z}/>
   </div>
   <div className="key-window" style={{'--kratio':(img?img.naturalWidth/img.naturalHeight:a.w/a.h),'--kmag':zoom} as React.CSSProperties}>
    <div className={'key-object '+background} style={{backgroundColor:backFill[backgrounds.indexOf(background)]}} onPointerDown={e=>eyedrop(e,true)} onPointerLeave={()=>H('')} onPointerMove={e=>eyedrop(e)}>
      <canvas aria-label="抠像结果" ref={output} style={{visibility:view==='source'?'hidden':'visible'}}/>
      <canvas aria-label="幕布取色" ref={raw} style={{clipPath:'inset(0 '+(view==='compare'?100-split:view==='source'?0:100)+'% 0 0)'}}/>
      {view==='compare'&&<i className="key-position" style={{left:split+'%'}}/>}
    </div>
    {status&&<span className="key-status">{status}</span>}
   </div>
   {view==='compare'&&<div className="row key-split"><small>原片</small><input type="range" aria-label="对照分界" className="grow" value={split} min={0} max={100} onChange={e=>S(+e.target.value)}/><small>抠像</small></div>}
   {a.kind==='video'&&!c.freeze&&<FramePicker c={c} f={f} on={F}/>}
   <div className="row key-info"><Pipette size={15}/><span className="grow">点击画面换色 · 按住 Shift 增加取样</span>
     {hover&&<><i style={{background: hover}}/><time>{hover.toUpperCase()}</time></>}</div>
  </div>
  <div className="key-panel scroll">
   <div className="between"><strong>键控方式</strong><Icon icon={RotateCcw} title="恢复抠像初始值" size={14} onClick={()=>{T(undefined);K({...c.keyer||keyPresets[0].settings,enabled:true})}}/></div>
   <Tabs small items={[[ 'chroma','色度'],['rgb','RGB'],['luma','亮度']]} value={channel} onChange={value=>change({space:value})}/>
   <div className="row key-presets">{keyPresets.map(({name,settings})=><button key={name} onClick={()=>{T(undefined);K(settings)}}><i style={{background:settings.color}}/>{name}</button>)}</div>
   <div className="between"><strong>取样</strong><Switch checked={add} onChange={A}>连续增加</Switch></div>
   <div className="key-samples">
    <input type="color" aria-label="主键色" value={k.color} onChange={e=>change({color:e.target.value})}/>
    {(k.samples||[]).map((color,i)=><button key={i} title={'移除取样 '+(i+1)} onClick={()=>change({samples:k.samples!.filter((_,j)=>j!==i)})} style={{backgroundColor:color}}><X size={12}/></button>)}
    {(k.samples?.length||0)<5&&<Icon icon={Plus} title="下次点击增加取样" active={add} onClick={()=>A(!add)} size={15}/>}
   </div>
   {slider('similarity','相似度',1,100)}{slider('softness','过渡',0,100)}
   <div className="between"><strong>遮罩</strong><Switch checked={k.invert} onChange={invert=>change({invert})}>反选</Switch></div>
   {slider('black','黑场',0,99)}{slider('white','白场',1,100,1)}
   {channel!=='luma'&&!k.invert&&slider('spill','去溢色',0,100)}
   {slider('shift','扩张',-8,8,0,true)}{slider('feather','羽化',0,12,0,true)}
   <small className="subtle">负扩张会收缩边缘。调整黑场清除漏出的幕布，调整白场填实主体。</small>
  </div>
 </div></Modal>
}
