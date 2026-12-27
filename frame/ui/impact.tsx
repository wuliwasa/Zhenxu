import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Plus,Star,SquareStack,Settings2,Play,Layers,Search,X} from 'lucide-react'
import {active,findClip,mediaBy,makeClip,end,type Clip,type Project} from '../core/model'
import {impactPresets,impactEffects,impactOp,coveredUntil,type ImpactPreset} from '../core/impact'
import {getS,edit,fail,toast,use,useProject,set,gotoFrame,url,state} from './store'
import {clock,useSpeed} from './clock'
import {Icon,NumberBox,Select} from './common'
import {landscape} from './optic-library'
import {useEffectTiles} from './effect-tiles'
import {viewClips} from '../core/timeline-index'
import {shade} from './shader'
import {showPanel} from './layout'
import './impact.css'

function sample(spec:ImpactPreset,len:number){
 const at=spec.group==='氛围'||spec.group==='能量'||spec.group==='风格'||spec.group==='镜头'?.43:spec.id==='charge'?.73:spec.id==='punch'||spec.id==='rift'?.04:.16
 return Math.round(at*(len-1))
}
type Stars={stars:string[];star:(id:string)=>void}
function PlateGrid({items,p,seconds,add,stars,star}:Stars&{items:ImpactPreset[];p:Project;seconds?:number;add:(item:ImpactPreset)=>void}){
 const s=active(p),fps=s.fps,info=use('info'),ids=use('focus')
 const selected=useMemo(()=>ids.length===1?findClip(s,ids[0])?.c:undefined,[s,ids])
 const source=useMemo(()=>()=>{
   let target=selected?.type==='video'&&!selected.adjustment?selected:undefined
   for(let i=s.tracks.length-1;!target&&i>=0;i--){
     const t=s.tracks[i]
     if(t.type==='video'&&!t.hidden)target=viewClips(t,clock.frame,clock.frame).find(c=>!c.hidden&&!c.adjustment)
   }
   const a=target&&mediaBy(p,target.asset)
   return a&&info[a.hash]?.thumb?url(a,'thumb'):undefined
 },[s,selected,p,info])
 const rows=useMemo(()=>new Map<number,{clip:Clip;f:number}>(),[items,p.id,fps])
 const motion=(i:number,elapsed:number)=>{
   const len=Math.round(fps*items[i].seconds)
   return Math.min(len-1,Math.floor(elapsed*fps/1000)%Math.max(len,Math.round(fps*.75)))
 }
 const grid=useEffectTiles({key:rows,source,fallback:landscape,motion,draw:(plate,i,frame)=>{
   let row=rows.get(i)
   if(!row){
     const spec=items[i],len=Math.round(fps*spec.seconds)
     row={clip:makeClip(undefined,0,fps,{len,optics:impactEffects(spec.id,len,fps)}),f:sample(spec,len)}
     rows.set(i,row)
   }
   return shade(plate,row.clip,p,272,156,156,frame??row.f)
 }})
 return <div ref={grid} className="impact-grid">{items.map(spec=>
   <div className="quick-fx" key={spec.id}><button type="button" aria-label={'插入'+spec.name} title={spec.description+' 点击添加至播放头。'} onClick={()=>add(spec)}>
    <span className="impact-art"><canvas width={272} height={156}/><time>{seconds??spec.seconds}s</time><b><Plus size={14}/></b></span>
    <span>{spec.name}</span>
   </button><button type="button" className="fx-star" aria-pressed={stars.includes(spec.id)} title={(stars.includes(spec.id)?'取消收藏':'收藏')+spec.name} onClick={()=>star(spec.id)}><Star size={12} fill={stars.includes(spec.id)?'currentColor':'none'}/></button></div>)}</div>
}
export function ImpactPanel(){
 const p=useProject(),[group,G]=useState('全部'),[search,Q]=useState('')
 const [mode,M]=useState('auto'),[duration,D]=useState(.7),[strength,S]=useState(100)
 const [stars,F]=useState<string[]>(()=>{try{const ids=JSON.parse(localStorage.getItem('zx:fxStars')||'[]');return Array.isArray(ids)?ids:[]}catch{return []}})
 const star=(id:string)=>{const v=stars.includes(id)?stars.filter(t=>t!==id):stars.concat(id);F(v);localStorage.setItem('zx:fxStars',JSON.stringify(v))}
 const items=useMemo(()=>impactPresets.filter(k=>(group==='全部'||k.group===group||group==='收藏'&&stars.includes(k.id))&&[k.name,k.id,k.description,k.group].join(' ').toLowerCase().includes(search.trim().toLowerCase())),[group,search,stars])
 const add=async(spec:ImpactPreset)=>{
   clock.stop()
   try{
     const start=clock.frame,s=getS()
     const op=impactOp(s,spec.id,start,{strength,seconds:mode==='auto'?undefined:duration})
     const requested=mode==='auto'?spec.seconds:duration
     const result=await edit('插入'+spec.name,op,true)
     const id=result?.ids[0]
     if(id&&state.snap?.project.active===s.id){
       set({right:'inspector',inspectTab:'effects',opticPick:undefined,opticSlot:{id,slot:0}})
       showPanel('R')
       gotoFrame(start+sample(spec,op.len),[id],true)
       if(op.len<Math.round(s.fps*requested))toast('已将特效缩短到画面末尾')
     }
   }catch(e){fail(e)}
 }
 return <div className="impact-panel">
  <div className="impact-nav">
    <div className="seg">{['全部','冲击','能量','氛围','镜头','风格','收藏'].map(g=><button key={g} className={g===group?'selected':''} aria-pressed={g===group} onClick={()=>G(g)}>{g}</button>)}</div>
    <label className="search grow"><Search size={14}/><input aria-label="搜索画面特效" placeholder="搜索特效" value={search} onChange={e=>Q(e.target.value)}/>{search&&<Icon className="tiny" icon={X} size={12} title="清空特效搜索" onClick={()=>Q('')}/>}</label>
  </div>
  <div className="scroll impact-list">
   <PlateGrid p={p} stars={stars} star={star} items={items} add={add} seconds={mode==='auto'?undefined:duration}/>
   {!items.length&&<p className="subtle">{group==='收藏'&&!stars.length?'悬停特效，点击星标即可收藏':'没有匹配的特效'}</p>}
   <button className="link impact-more" onClick={()=>{set({workspace:'fx',effectPage:'optics',right:'inspector',inspectTab:'effects'});showPanel('L')}}><SquareStack size={14}/>更多镜头特效与组合</button>
  </div>
  <details className="impact-settings"><summary>插入设置<span>{mode==='auto'?'预设时长':duration+' 秒'} · {strength}%</span></summary>
    <div className="impact-row"><Select value={mode} label="插入特效时长" items={[[ 'auto','预设时长'],['custom','自定时长']]} onChange={M}/>
     {mode==='custom'&&<NumberBox label="插入秒数" value={duration} unit="秒" min={.1} max={30} step={.1} onChange={D}/>}
     <span className="grow"/><span>强度</span><NumberBox label="插入强度" value={strength} unit="%" min={1} max={100} onChange={S}/>
    </div>
    <small><Layers size={13}/>悬停预览，点击添加到特效轨</small>
  </details>
 </div>
}
export function ImpactTools({c}:{c:Clip}){
 const speed=useSpeed(),s=active(useProject())
 const spec=impactPresets.find(x=>x.name===c.name)
 const cleanup=useRef<()=>void>(()=>{})
 useEffect(()=>()=>cleanup.current(),[c.id])
 if(!c.adjustment||!spec||!c.optics?.length)return null
 const replay=()=>{
   cleanup.current()
   if(clock.playing){clock.stop();return}
   const from=Math.max(clock.left,c.start),until=Math.min(end(c),clock.right)
   if(from>=until-1)return toast('片段不在当前播放出入点内')
   set({opticPick:undefined})
   gotoFrame(from)
   const unsub=clock.on(()=>{
     if(clock.frame>=until-1||clock.frame<from){cleanup.current();clock.stop()}
   })
   const status=clock.onChange(()=>{if(!clock.playing)cleanup.current()})
   cleanup.current=()=>{unsub();status()}
   clock.play()
 }
 const resize=async(sec:number)=>{
   const len=Math.min(coveredUntil(s,c.start)-c.start,Math.max(2,Math.round(sec*s.fps)))
   if(len<2)return toast('下方画面不足两帧')
   if(len===c.len)return
   const r=await edit('调整特效时长',{op:'trim',id:c.id,end:c.start+len,stretchImpact:true})
   if(r)gotoFrame(c.start+sample(spec,len))
 }
 return <div className="impact-controls"><Settings2 size={14}/><span>特效时长</span>
   <NumberBox value={c.len/s.fps} min={.1} max={30} step={.1} onChange={resize} label="特效时长" unit="秒"/>
   <button type="button" className="link" onClick={replay}><Play size={13}/>{speed?'暂停':'回放本段'}</button></div>
}
