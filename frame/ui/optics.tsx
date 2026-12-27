import React,{useEffect,useState,useRef} from 'react'
import {Aperture,ChevronDown,ChevronUp,ChevronRight,Copy,Crosshair,Diamond,Eye,EyeOff,RotateCcw,Trash2,ChartSpline,Focus} from 'lucide-react'
import {type Clip,type Track,clamp} from '../core/model'
import {optical,controls,type Optic,valuesAt,freshEffect,lensPoint,removeLensPoint,opticalLimit,renameClock} from '../core/optics'
import {useFrame,clock} from './clock'
import {edit,state,set,use,gotoFrame,setDraft} from './store'
import {Button,Icon,Select} from './common'
import {Fold,Slide} from './inspector'
import {showPanel} from './layout'
import {OpticCurve} from './optic-curve'

export function OpticRack({c,t}:{c:Clip;t:Track}){
 const index=use('opticSlot'),items=c.optics||[],page=use('effectPage')
 const slot=index?.id===c.id?clamp(index.slot,-1,items.length-1):items.length-1
 const choose=(i:number)=>set({opticSlot:{id:c.id,slot:i},opticPick:undefined})
 const update=(list:Optic[],name='调整镜头特效',pos?:number)=>{
   if(pos!=null)choose(pos)
   return edit(name,{op:'set',id:c.id,patch:{optics:list}})
 }
 const swap=(i:number,j:number)=>{
    const list=items.slice()
    list.splice(j,0,...list.splice(i,1))
    return update(list,'重排镜头特效',j)
 }
 const remove=(i:number)=>update(items.filter((_,j)=>i!==j),'删除镜头特效',Math.max(0,Math.min(i,items.length-2)))
 const browse=()=>{set({workspace:'fx',effectPage:'optics'});showPanel('L')}
 return <div className="opt-rack">
  <div className="between"><button onClick={browse} className="opt-browse" aria-pressed={page==='optics'}><Aperture size={16}/>镜头特效 <small>{items.length} / 10</small></button>
    <button className="link" onClick={browse}>＋ 添加</button>
  </div>
  {items.map((x,i)=>{
    const label=optical[x.kind].label
    return <div className={'opt-entry'+(i===slot?' selected':'')} key={i+x.kind}>
      <div className="row tight opt-head">
       <Icon title={x.off?'启用'+label:'绕过'+label} className="tiny" icon={x.off?EyeOff:Eye} active={!x.off} size={13} onClick={()=>update(items.map((a,j)=>i===j?{...a,off:!x.off}:a),x.off?'启用'+label:'绕过'+label)}/>
       <button aria-expanded={i===slot} className="grow ellipsis" title={label} onClick={()=>choose(i===slot?-1:i)}>{label}</button>
       <Icon icon={ChevronUp} size={13} title="上移特效" className="tiny" disabled={!i} onClick={()=>swap(i,i-1)}/>
       <Icon icon={ChevronDown} size={13} title="下移特效" className="tiny" disabled={i+1===items.length} onClick={()=>swap(i,i+1)}/>
       <Icon icon={Copy} size={12} title={'复制'+label} className="tiny" disabled={items.length===opticalLimit} onClick={()=>update([...items.slice(0,i+1),structuredClone(x),...items.slice(i+1)],'复制特效',i+1)}/>
       <Icon icon={Trash2} size={13} title={'删除'+label} className="tiny" onClick={()=>remove(i)}/>
      </div>
      {i===slot&&<Parameters c={c} x={x} i={i} key={c.id+'-'+i+x.kind}/>}
    </div>
  })}
  {!!items.length&&<div className="row tight between">
    <button className="link" disabled={!t.clips.some(x=>!x.locked&&x.id!==c.id)} onClick={()=>edit('同步镜头特效',t.clips.filter(a=>!a.locked&&a.id!==c.id).map(a=>({op:'set',id:a.id,patch:{optics:renameClock(items,c.len,a.len)}})))}>同步到本轨未锁定片段</button>
    <button className="link" onClick={()=>update([],'移除镜头特效',-1)}>清空</button>
  </div>}
 </div>
}
function Parameters({c,x,i}:{c:Clip;x:Optic;i:number}){
 const at=useFrame(),f=clamp(at-c.start,0,c.len-1),item=optical[x.kind],d=controls(x.kind),v=valuesAt(x,f),last=d.length-6
 const [curve,C]=useState(-1)
 const pick=use('opticPick')
 const replace=(a:Optic)=>c.optics!.map((y,j)=>i===j?a:y)
 useEffect(()=>()=>{if(state.opticPick?.id===c.id&&state.opticPick.slot===i)set({opticPick:undefined})},[c.id,i])
 const touch=()=>{if(at!==f+c.start)gotoFrame(f+c.start);else clock.stop()}
 function commit(a:Optic){
   touch()
   return edit('调整'+item.label,{op:'set',id:c.id,patch:{optics:replace(a)}})
 }
 const preview=(a:Optic)=>{touch();setDraft({...c,optics:replace(a)})}
 const key=(n:number)=>{
   const has=x.keys?.[n]?.some(k=>k.f===f)
   if(!has)C(n)
   return commit(has?removeLensPoint(x,n,f):lensPoint(x,n,f,v[n],true))
 }
 const row=(n:number)=>{
   const [label,,min,max,unit,step]=d[n]
   const keyed=x.keys?.[n]?.some(q=>q.f===f)
   const show=curve===n
   return <React.Fragment key={n}>
    <div className={'opt-prop'+(show?' open':'')} onPointerDownCapture={()=>{if(clock.playing)clock.stop()}}>
     <Slide label={label} v={v[n]} min={min} max={max} unit={unit} step={step} on={a=>commit(lensPoint(x,n,f,a))} preview={a=>preview(lensPoint(x,n,f,a))}/>
     <Icon title={label+(keyed?' · 删除关键帧':' · 添加关键帧')} icon={Diamond} active={keyed} className={'tiny'+(x.keys?.[n]?.length?' set':'')} size={13} onClick={()=>key(n)}/>
     <Icon title={label+' · 动画曲线'} active={show} icon={ChartSpline} className="tiny" size={13} onClick={()=>C(show?-1:n)}/>
    </div>
    {show&&<OpticCurve {...{c,item:x,i:n,f,commit,preview,close:()=>C(-1)}}/>}
   </React.Fragment>
 }
 const point=(mode:'origin'|'mask')=>{
   const on=pick?.id===c.id&&pick.slot===i&&pick.mode===mode
   return <Button size={13} className={'smol opt-grip'+(on?' on':'')} icon={mode==='mask'?Focus:Crosshair} aria-pressed={on} onClick={()=>{
     touch();set({opticPick:on?undefined:{id:c.id,slot:i,mode,kind:x.kind}})
   }}>{on?'结束画面内调整':mode==='origin'?'在画面上移动中心':'在画面上调整范围'}</Button>
 }
 return <div className="opt-params">
    <div className="row tight"><small className="grow">{x.off?'已绕过，启用后生效。':item.description}</small>
      <Icon className="tiny" icon={RotateCcw} size={13} title={'重置'+item.label+'及动画'} onClick={()=>{C(-1);return commit(freshEffect(x.kind))}}/>
    </div>
    {row(0)}
    {item.pos&&<>{point('origin')}{row(1)}{row(2)}</>}
    {item.dials.map((_,k)=>row(k+3))}
    {!!x.colors.length&&<div className="opt-tint row tight"><span>颜色</span>{x.colors.map((color,k)=><Tint key={k} color={color} label={item.label+'颜色 '+(k+1)} update={(value,apply)=>{
       const next={...x,colors:x.colors.map((col,j)=>j===k?value:col)}
       if(apply)void commit(next).finally(()=>setDraft())
       else preview(next)
    }}/>)}</div>}
    <div className="row tight opt-mask"><span>区域</span>
     <Select value={x.local||0} label="特效作用区域" items={[[0,'整幅画面'],[1,'椭圆内部'],[-1,'椭圆外部'],[2,'矩形内部'],[-2,'矩形外部']]} onChange={value=>{set({opticPick:undefined});void commit({...x,local:+value as Optic['local']})}}/>
    </div>
    {!!x.local&&<>{point('mask')}{d.slice(last).map((_,j)=>row(last+j))}</>}
 </div>
}
function Tint({color,label,update}:{color:string;label:string;update:(v:string,apply:boolean)=>void}){
 const ref=useRef<HTMLInputElement>(null),fn=useRef(update)
 fn.current=update
 useEffect(()=>{
   const input=ref.current!
   const done=()=>fn.current(input.value,true)
   input.addEventListener('change',done)
   return ()=>input.removeEventListener('change',done)
 },[])
 useEffect(()=>{if(ref.current)ref.current.value=color},[color])
 return <input aria-label={label} type="color" ref={ref} defaultValue={color} onInput={e=>update(e.currentTarget.value,false)} onBlur={()=>setDraft()}/>
}
