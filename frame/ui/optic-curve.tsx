import React,{useMemo,useState} from 'react'
import {ChevronLeft,ChevronRight,Diamond,RotateCcw,X} from 'lucide-react'
import {type Clip,clamp,tc,curveNames} from '../core/model'
import {type Optic,lensPoint,lensAt,removeLensPoint,wheel} from '../core/optics'
import {clock} from './clock'
import {setDraft,gotoFrame} from './store'
import {Icon,Select,Button,drag} from './common'

type Props={c:Clip;item:Optic;i:number;f:number;commit:(v:Optic)=>Promise<any>;preview:(v:Optic)=>void;close:()=>void}
export function OpticCurve({c,item,i,f,commit,preview,close}:Props){
 const [temp,T]=useState<Optic>()
 const x=temp||item,keys=x.keys?.[i]||[],v=lensAt(x,i,f),last=c.len-1
 const [label,normal,lo,hi,unit,step]=wheel(item.kind,i)
 const exact=keys.findIndex(k=>k.f===f),pos=clamp(keys.findLastIndex(k=>k.f<=f),0,Math.max(0,keys.length-2))
 const ease=keys[pos]?.ease,prior=keys.findLast(k=>k.f<f),next=keys.find(k=>k.f>f)
 const shape=Object.keys(curveNames).find(k=>JSON.stringify(curveNames[k][1])===JSON.stringify(ease))||'other'
 const xx=(t:number)=>7+246*t/Math.max(1,last),yy=(val:number)=>76-69*(val-lo)/(hi-lo)
 const path=useMemo(()=>Array.from({length:206},(_,j)=>{
    const f=last*j/205
    return (j?'L':'M')+xx(f).toFixed(2)+' '+yy(lensAt(x,i,f)).toFixed(2)
 }).join(' '),[x,i,last])
 const update=(list:typeof keys)=>({...x,keys:{...x.keys,[i]:list}})
 const preset=(a:number[])=>commit(update(a.map((v,j)=>({f:Math.round(j*last/(a.length-1)),v,ease:[0,1]}))))
 const move=(e:React.PointerEvent<SVGCircleElement>,j:number)=>{
   if(e.button)return
   e.stopPropagation()
   const rect=e.currentTarget.ownerSVGElement!.getBoundingClientRect()
   const left=(keys[j-1]?.f??-1)+1,right=(keys[j+1]?.f??last+1)-1
   gotoFrame(c.start+keys[j].f)
   let draft:Optic|undefined
   drag(e,ev=>{
     const at=clamp(Math.round(((ev.clientX-rect.left)/rect.width*260-7)/246*last),left,right)
     const raw=lo+(hi-lo)*(76-(ev.clientY-rect.top)/rect.height*84)/69
     const val=clamp(+((Math.round((raw-lo)/step)*step+lo).toFixed(4)),lo,hi)
     draft=update(keys.map((k,n)=>n===j?{...k,f:at,v:val}:k))
     T(draft);clock.seek(c.start+at);preview(draft)
   },async(_,cancel)=>{
     if(!cancel&&draft)await commit(draft)
     T(undefined);setDraft()
   },'move')
 }
 const clear=()=>{
   const vals=x.v.slice();vals[i]=v
   const keys={...x.keys};delete keys[i]
   return commit({...x,v:vals,keys})
 }
 const from=lo<=0&&hi>=0?0:lo,to=v===from?(normal===from?hi:normal):v
 return <div className="fx-envel opt-curve">
   <div className="row tight"><strong>{label}</strong><small className="tc">{+v.toFixed(2)}{unit}</small><span className="grow"/>
     <Icon title="上个参数关键帧" icon={ChevronLeft} size={14} className="tiny" disabled={!prior} onClick={()=>gotoFrame(c.start+prior!.f)}/>
     <Icon title={exact<0?'记录当前参数':'删除当前参数点'} icon={Diamond} className="tiny" size={14} active={exact>=0} onClick={()=>commit(exact>=0?removeLensPoint(x,i,f):lensPoint(x,i,f,v,true))}/>
     <Icon title="下个参数关键帧" icon={ChevronRight} size={14} className="tiny" disabled={!next} onClick={()=>gotoFrame(c.start+next!.f)}/>
     <Icon title="收起参数曲线" icon={X} className="tiny" size={13} onClick={close}/>
   </div>
   <svg viewBox="0 0 260 84" aria-label={label+'动画曲线'} preserveAspectRatio="none" onPointerDown={e=>{
     if(e.button)return
     const rect=e.currentTarget.getBoundingClientRect()
     const seek=(left:number)=>clock.seek(c.start+Math.round(clamp(((left-rect.left)/rect.width*260-7)/246,0,1)*last))
     seek(e.clientX);drag(e,m=>seek(m.clientX))
   }}>
    {[7,41.5,76].map(y=><path key={y} strokeDasharray="3 4" stroke="#353d42" d={`M7 ${y} H253`}/>)}
    <path d={path} stroke="var(--mint)" strokeWidth="1.5" fill="none"/>
    <path d={`M${xx(f)} 0V84`} stroke="var(--warn)"/>
    {keys.map((k,j)=><circle key={j} cx={xx(k.f)} cy={yy(k.v)} r={4.5} fill={exact===j?'var(--warn)':'var(--mint)'} stroke="#17201f" onPointerDown={e=>move(e,j)}/>)}
   </svg>
   <div className="row tight"><small className="tc">{tc(c.start+f,clock.fps)}</small><span className="grow"/>
    <Select label="参数缓动" value={shape} disabled={keys.length<2} items={[...Object.entries(curveNames).map(([id,[name]])=>[id,name] as [string,string]),...(shape==='other'?[['other','自定义'] as [string,string]]:[])]} onChange={key=>{if(curveNames[key])void commit(update(keys.map((k,j)=>j===pos?{...k,ease:curveNames[key][1]}:k)))}}/>
    <Icon icon={RotateCcw} className="tiny" size={13} title={'清除'+label+'动画，保留当前值'} disabled={!keys.length} onClick={clear}/>
   </div>
   <div className="row tight">
    <Button className="smol grow" title="从零或下限到当前值" disabled={!last} onClick={()=>preset([from,to])}>渐入</Button>
    <Button className="smol grow" title="从当前值回到零或下限" disabled={!last} onClick={()=>preset([to,from])}>渐出</Button>
    <Button className="smol grow" title="中点达到当前值" disabled={last<2} onClick={()=>preset([from,to,from])}>脉冲</Button>
   </div>
 </div>
}
