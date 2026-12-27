import React,{useState,useMemo} from 'react'
import {Diamond,ChevronLeft,ChevronRight,RotateCcw,ChartSpline} from 'lucide-react'
import {clamp,curveNames,tc,type Clip} from '../core/model'
import {type Effect} from '../core/looks'
import {level,withLevel} from '../core/envelope'
import {useFrame,clock} from './clock'
import {Icon,Button,Select,drag} from './common'
import {Slide} from './inspector'
import {gotoFrame,setDraft,edit,useSeq,toast} from './store'
export function EffectEnvelope({c,i}:{c:Clip;i:number}){
 const s=useSeq(),at=useFrame(),e=c.effects![i],last=c.len-1
 const [draft,D]=useState<Effect>(),[expanded,T]=useState(false)
 const target=draft||e,keys=target.keys||[],f=clamp(at-c.start,0,last),loc=keys.findIndex(k=>k.f===f)
 const value=level(target,f),prior=keys.findLast(k=>k.f<f),next=keys.find(k=>k.f>f)
 const update=(e:Effect)=>({effects:c.effects!.map((x,j)=>i===j?e:x)})
 const commit=(e:Effect)=>edit('效果混合关键帧',{op:'set',id:c.id,patch:update(e)})
 const cue=(v:number)=>keys.length?withLevel(target,f,v):{...target,mix:v}
 const preview=(item:Effect)=>setDraft({...c,...update(item)})
 const touch=()=>{if(at!==f+c.start)gotoFrame(f+c.start);else clock.stop()}
 const setKey=()=>{touch();if(!keys.length)T(true);return commit(withLevel(e,f,value,loc>=0))}
 const x=(frame:number)=>6+frame/Math.max(1,last)*248,y=(v:number)=>75-68*v
 const current=clamp(keys.findLastIndex(k=>k.f<=f),0,Math.max(0,keys.length-2))
 const curve=keys[current]?.ease
 const name=Object.keys(curveNames).find(k=>JSON.stringify(curveNames[k][1])===JSON.stringify(curve))||'other'
 const path=useMemo(()=>Array.from({length:173},(_,i)=>{const j=last*i/172;return (i?'L':'M')+x(j).toFixed(2)+' '+y(level(target,j)).toFixed(2)}).join(' '),[target,last])
 function down(e:React.PointerEvent<SVGCircleElement>,index:number){
   const box=e.currentTarget.ownerSVGElement!.getBoundingClientRect()
   let moved:Effect|undefined
   const point=keys[index]
   e.stopPropagation()
   gotoFrame(c.start+point.f)
   drag(e,evt=>{
     const frame=clamp(Math.round(((evt.clientX-box.left)/box.width*260-6)/248*last),(keys[index-1]?.f??-1)+1,(keys[index+1]?.f??last+1)-1)
     const v=clamp((75-(evt.clientY-box.top)/box.height*82)/68,0,1)
     moved={...target,keys:keys.map((k,j)=>j===index?{...k,f:frame,v}:k)}
     clock.seek(c.start+frame);D(moved);preview(moved)
   },async(_,cancel)=>{
     if(moved&&!cancel)await commit(moved)
     D(undefined);setDraft()
   },'move')
 }
 const preset=(kind:string)=>{
   if(last<1)return
   const values=kind==='pulse'&&last>1?[0,1,0]:kind==='fall'?[1,0]:[0,1]
   const item:Effect={...e,keys:values.map((v,i)=>({f:Math.round(last*i/(values.length-1)),v,ease:[0,1]}))}
   T(true);return commit(item)
 }
 return <>
   <Slide label="混合" min={0} max={100} v={value} scale={100} unit="%" on={v=>{touch();return commit(cue(v))}} preview={v=>preview(cue(v))}/>
   <div className="row tight fx-env-bar">
    <Icon icon={ChartSpline} title="效果曲线" size={15} className="tiny" active={expanded} onClick={()=>T(!expanded)}/>
    <small>{keys.length?keys.length+' 个关键帧':'混合动画'}</small><span className="grow"/>
    <Icon icon={ChevronLeft} title="上个效果关键帧" size={14} className="tiny" disabled={!prior} onClick={()=>gotoFrame(c.start+prior!.f)}/>
    <Icon icon={Diamond} title={loc>=0?'移除效果关键帧':'添加效果关键帧'} size={14} className="tiny" active={loc>=0} onClick={setKey}/>
    <Icon icon={ChevronRight} title="下个效果关键帧" size={14} className="tiny" disabled={!next} onClick={()=>gotoFrame(c.start+next!.f)}/>
   </div>
   {expanded&&<div className="fx-envel">
    <svg aria-label="效果混合曲线" viewBox="0 0 260 82" preserveAspectRatio="none" onPointerDown={e=>{
       if(e.button!==0)return
       const rect=e.currentTarget.getBoundingClientRect()
       const seek=(x:number)=>clock.seek(c.start+Math.round(clamp(((x-rect.left)/rect.width*260-6)/248,0,1)*last))
       seek(e.clientX);drag(e,v=>seek(v.clientX))
    }}>
     {[7,41,75].map(a=><path key={a} d={'M6 '+a+'H254'} stroke="#31373c" strokeDasharray="4 4"/>)}
     <path d={path} fill="none" stroke="var(--mint)" strokeWidth="1.7"/>
     <path d={'M'+x(f)+' 0V82'} stroke="var(--warn)"/>
     {keys.map((pt,j)=><circle key={j} cx={x(pt.f)} cy={y(pt.v)} r={4.5} fill={loc===j?'var(--warn)':'var(--mint)'} stroke="#182321" onPointerDown={e=>down(e,j)}/>)}
    </svg>
    <div className="row tight"><small className="tc">{tc(c.start+f,s.fps)}</small><span className="grow"/>
     <Select label="效果缓动" value={name} disabled={keys.length<2} items={[...Object.entries(curveNames).map(([k,[v]])=>[k,v] as [string,string]),...(name==='other'?[['other','自定义'] as [string,string]]:[])]} onChange={name=>{if(curveNames[name])void commit({...e,keys:keys.map((k,j)=>j===current?{...k,ease:curveNames[name][1]}:k)})}}/>
     <Icon title="清除效果动画" icon={RotateCcw} size={13} disabled={!keys.length} className="tiny" onClick={()=>commit({...e,keys:undefined,mix:value})}/>
    </div>
    <div className="row tight">{[['rise','渐强'],['fall','渐弱'],['pulse','闪现']].map(([k,text])=><Button key={k} className="smol grow" disabled={last<(k==='pulse'?2:1)} onClick={()=>preset(k)}>{text}</Button>)}</div>
   </div>}
 </>
}
