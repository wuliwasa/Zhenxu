import React,{useEffect,useMemo,useState,useRef} from 'react'
import {LoaderCircle,Trash2,FileUp,LayoutTemplate,Save,ChevronLeft,ChevronRight,Plus,FileDown,Layers,Type} from 'lucide-react'
import {type Choices,type ShelfEntry,type Recipe,wordSlots,userSlots,statusRecipe,autoPick} from '../core/templates'
import {active,tc,stepSec,lengthOf,clamp,primaryInput} from '../core/model'
import {use,run,set,useProject,fail,toast,close,running,fit,gotoFrame} from './store'
import {Icon,Button,Select,Modal,Tabs,drag} from './common'
import {type Panel,emptyMany,storage,versions,RecordTemplate,TemplateFields} from './template-fields'
import './templates.css'
type Item={id:string;d:Recipe;x:Choices;f:number}
const widths=[56,28,42,21,48,33]
function LayoutGlyph({item}:{item:ShelfEntry}){
 const i=['duel','cards','lecture','diary','chapter','trailer','portrait','reel'].indexOf(item.id)
 const fill=item.ink?.[1]||'#6de4c2',paper=item.ink?.at(-1)||'#11171b',fg=item.ink?.[0]||'#fff'
 return <svg viewBox="0 0 68 48" width={56} height={42} aria-hidden="true" className="tpl-glyph">
  <rect x={0} y={0} width="68" height="48" fill={paper} rx="3"/>
  {i===0?<><rect x="5" y="10" width="27" height="28" fill={fg}/><rect x="36" y="10" width="27" height="28" fill={fill}/><path stroke={fg} strokeWidth="1.5" d="M5 5 h19"/></>:i===1?<><path d="M5 6 H36 V42 H5Z" fill={fill}/><path stroke={fg} strokeWidth="3" d="M39 22 H61"/><path stroke={fg} d="M39 28 H50 M39 31 H54"/></>:i===2||i===3?<><rect x="11" y="6" width="46" height="25" fill={fg} opacity=".83"/><path d="M11 37 H31" stroke={fg} strokeWidth="3"/><circle cx="53" cy="37" r="3" fill={fill}/></>:i===4?<><path d="M9 22 H45" stroke={fg} strokeWidth="6"/><path d="M9 12 H17 M9 30 H30" stroke={fill} strokeWidth="2"/></>:i===5?<><path d="M0 6 H68 V42 H0Z" fill={fill} opacity=".13"/><path d="M15 23 H53" stroke={fg} strokeWidth="5" strokeDasharray="6 4"/><path d="M20 31 H48" stroke={fill} strokeWidth="1"/></>:i===6?<><path d="M8 34 H42" stroke={fg} strokeWidth="4"/><path d="M8 39 H32" stroke={fill} strokeWidth="2"/><path d="M4 30 v12" stroke={fill} strokeWidth="2"/><circle cx="46" cy="18" r="11" fill={fg} opacity=".23"/></>:i===7?<><path d="M23 3 H45 V45 H23Z" fill={fill}/><path d="M27 20 H41 M27 25 H41" stroke={paper} strokeWidth="3"/></>:<>
  {widths.map((w,i)=><path key={i} d={'M6 '+(8+i*6.5)+' h'+w} stroke={i%2?fg:fill} strokeWidth="4"/>)}</>}
 </svg>
}
function RecipeRuler({d,f,on}:{d:Recipe;f:number;on:(f:number)=>void}){
 const len=lengthOf(d.seq)
 const el=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
   const c=el.current!,g=c.getContext('2d')!
   const paint=()=>{
      const scale=window.devicePixelRatio||1,w=c.clientWidth,h=c.clientHeight
      c.width=Math.floor(w*scale);c.height=Math.floor(h*scale)
      g.scale(scale,scale)
      const rows=d.seq.tracks.filter(t=>t.clips.length).slice(0,10)
      const line=(h-9)/rows.length
      for(const [i,t] of rows.entries()){
         g.fillStyle=t.type==='text'?'#c99d67':t.type==='audio'?'#5ba094':i%2?'#4882bd':'#526aa0'
         for(const v of t.clips)g.fillRect(Math.round(v.start/len*w),4+i*line,Math.max(1,Math.round((v.start+v.len)/len*w)-Math.round(v.start/len*w)-1),line-1.3)
      }
      g.fillStyle='#fff'
      g.fillRect(clamp(w*f/(len-1||1)-1,0,w-2),0,2,h)
   }
   const obs=new ResizeObserver(paint);obs.observe(c);paint()
   return ()=>obs.disconnect()
 },[d,f])
 return <canvas className="tpl-ruler" ref={el} title="拖动检查时间点" onPointerDown={e=>{
   const b=e.currentTarget.getBoundingClientRect()
   const seek=(ev:React.PointerEvent|PointerEvent)=>on(clamp(Math.round((ev.clientX-b.left)/b.width*(len-1)),0,len-1))
   seek(e);drag(e,seek)
 }}/>
}
function RecipeFrame({id,d,choices,f,on,disabled}:{id:string;d:Recipe;choices:Choices;f:number;on:(f:number)=>void;disabled:boolean}){
 const p=useProject(),[show,S]=useState(''),[pending,P]=useState(false),[problem,E]=useState(''),[retry,R]=useState(0)
 const len=lengthOf(d.seq),seq=d.seq
 const errors=useMemo(()=>statusRecipe(d,choices,p.media).errors,[choices,p.media,d])
 useEffect(()=>{
   let off=false
   if(disabled||errors.length){P(false);S('');E('');return}
   P(true);E('')
   const timer=window.setTimeout(()=>{
     void storage('preview',{id,at:f,choices,project:p.id,revision:p.revision}).then(data=>{
        if(!off&&data)S(data)
     }).catch(e=>{if(!off)E(e.message)}).finally(()=>{if(!off)P(false)})
   },170)
   return ()=>{off=true;clearTimeout(timer)}
 },[disabled,id,d,choices,f,p.id,p.revision,retry])
 const select=seq.tracks.flatMap(t=>t.clips.map(c=>Math.round(c.start+c.len*.35))).sort((a,b)=>a-b)
 const next=select.find(k=>k>f),previous=select.findLast(k=>k<f)
 return <div className="tpl-center">
   <div className="between"><strong className="ellipsis">{d.title}</strong><small>{seq.w} × {seq.h} · {seq.fps} fps · {stepSec(len/seq.fps)} 秒</small></div>
   <div className="tpl-screen">
    {show&&!problem?<img key={show.length} src={show} alt="模板合成预览"/>:errors.length?<div className="tpl-empty">
      <div className="tpl-frames" style={{aspectRatio:seq.w/seq.h}}>
       {userSlots(d).filter(v=>v.kind!=='audio').slice(0,5).map((v,i)=><div style={{background:['#225757','#27756b','#245660','#276557','#1d4556'][i]}} key={v.id}>{i+1}</div>)}
       {userSlots(d).every(v=>v.kind==='audio')&&<Type size={22}/>}
      </div>
      <strong>补齐内容后显示实际画面</strong><span>{errors[0]}</span>
      {!!userSlots(d).length&&<Button icon={Plus} size={15} className="smol" onClick={()=>run('import')}>导入素材</Button>}
    </div>:problem?<div className="tpl-empty"><span className="red">{problem}</span><Button className="smol" onClick={()=>R(retry+1)}>重新取帧</Button></div>:<LayoutTemplate size={35}/>}
    {pending&&<div className="tpl-pending"><LoaderCircle size={14} className="spin"/>合成当前帧</div>}
   </div>
   <div className="row tight tpl-time">
     <Icon icon={ChevronLeft} title="上一内容" disabled={previous==null&&f===0} onClick={()=>on(previous??0)}/><time>{tc(f,seq.fps)}</time>
     <input type="range" min={0} max={len-1} value={f} aria-label="模板预览帧" onChange={e=>on(+e.target.value)} className="grow"/>
     <time>{tc(len,seq.fps)}</time><Icon icon={ChevronRight} title="下一内容" disabled={next==null&&f>=len-1} onClick={()=>on(next??len-1)}/>
   </div>
   <RecipeRuler d={d} f={f} on={on}/>
   <small>{d.description||'按新时间线创建，片段、图层和混音均可继续编辑。'}</small>
 </div>
}
export function TemplatesDialog({saving=false}:{saving?:boolean}){
 const p=useProject(),s=active(p),focus=use('assets'),tasks=use('tasks'),[saved,S]=useState<ShelfEntry[]>([]),[query,Q]=useState('')
 const [page,G]=useState<'all'|'user'|'built'>('all'),[tab,H]=useState<Panel>('media'),[many,B]=useState(emptyMany)
 const [entry,D]=useState<Item>(),[record,N]=useState(saving&&!!lengthOf(s)),[busy,A]=useState(false),[note,U]=useState(''),[job,J]=useState(''),[face,R]=useState(false),[deleting,Y]=useState(false)
 const activeJob=tasks.find(t=>t.id===job),locked=!!job||busy||face
 const [edition,V]=useState(0),[loaded,Z]=useState(false)
 const ticket=useRef(0)
 const results=useMemo(()=>saved.filter(x=>(page==='all'||(page==='user'?!x.builtin:x.builtin))&&[x.title,x.description].join(' ').toLowerCase().includes(query.toLowerCase())),[saved,page,query])
 const d=entry?.d,x=entry?.x
 const choices=useMemo(()=>d&&x?versions(d,p,x,many):[],[x,d,p,many])
 const pick=clamp(edition,0,choices.length-1)
 const status=useMemo(()=>{
    if(!d||!x)return {errors:[],notes:[]}
    if(!choices.length)return {errors:['请在多版中勾选至少一份替换素材'],notes:[]}
    const checks=choices.map(x=>statusRecipe(d,x,p.media))
    return {errors:checks.flatMap((v,i)=>v.errors.slice(0,1).map(msg=>(choices.length>1?'第 '+(i+1)+' 版 · ':'')+msg)),notes:checks[pick]?.notes||[]}
 },[d,x,choices,p.media,pick])
 const label=saved.find(e=>e.id===entry?.id)
 const open=async(id:string)=>{
   const seq=++ticket.current
   try{
     const d=await storage<Recipe>('read',{id})
     if(seq!==ticket.current)return
     const f=Math.floor(lengthOf(d.seq)*(id==='chapter'?.43:id==='trailer'?.77:id==='portrait'?.18:.15)),subset=new Set(focus)
     const pool=p.media.filter(a=>focus.length?subset.has(a.id):primaryInput(a))
     const x=autoPick(d,pool)
     H(userSlots(d).length?'media':wordSlots(d).length?'text':'color')
     D({id,d,x,f});B(emptyMany());V(0);U('');Y(false)
   }catch(e){fail(e)}
 }
 const refresh=async(id?:string)=>{
    const list=await storage<{items:ShelfEntry[];unreadable:string[]}>('list')
    S(list.items)
    const next=id||list.items.find(x=>x.id===(p.media.length?'portrait':'chapter'))?.id||list.items[0]?.id
    if(next)await open(next)
    if(list.unreadable.length)U('已跳过 '+list.unreadable.length+' 份不可读的模板文件')
    Z(true)
 }
 useEffect(()=>{void refresh().catch(fail);return ()=>{ticket.current++;void run('template',{action:'cancel'})}},[])
 useEffect(()=>{
    if(!activeJob||running(activeJob))return
    J('')
    if(activeJob.state!=='done'){U(activeJob.detail);return}
    close()
    set({right:'inspector',focus:[],source:undefined})
    gotoFrame(0);fit();toast(activeJob.detail)
 },[job,activeJob?.state])
 const update=(x:Choices)=>{Y(false);U('');D(prev=>prev?{...prev,x}:prev)}
 const go=(f:number)=>D(prev=>prev?{...prev,f}:prev)
 const cancel=()=>{
    if(face){void run('template',{action:'cancel'});R(false);return}
    if(job){void run('task',{id:job,action:'cancel'});return}
    if(!busy)close()
 }
 const useAction=async(fn:()=>Promise<void>)=>{
    A(true);U('')
    try{await fn()}catch(e){fail(e)}finally{A(false)}
 }
 const action=(name:string)=>useAction(async()=>{
    if(name==='import'){
       const info=await storage('import')
       if(info){G('all');Q('');await refresh(info.id);U('已加入本机模板库')}
    }else if(name==='export'){
       const file=await storage('export',{id:entry?.id})
       if(file)U('已导出 · '+file)
    }else if(name==='archive'){
       await storage('archive',{id:entry?.id});G('all');Q('');Y(false);await refresh();U('已存入模板目录下的「已移除」')
    }else if(name==='apply'){
       J(await storage('apply',{id:entry!.id,project:p.id,revision:p.revision,choices}))
    }
 })
 const locate=async()=>{
    if(!entry||!x)return
    R(true)
    try{
      const result=await storage<Record<string,number>>('focus',{id:entry.id,project:p.id,revision:p.revision,choices:x})
      if(!result)return
      const picks={...x.picks}
      for(const [id,pan] of Object.entries(result))picks[id]={...picks[id],pan}
      update({...x,picks})
      U(Object.keys(result).length?'已为 '+Object.keys(result).length+' 处调整人脸取景，请检查各镜头。':'未找到需要重新取景的清晰人脸。')
    }catch(e){fail(e)}finally{R(false)}
 }
 const saveDone=(id:string)=>{N(false);G('all');Q('');void refresh(id).then(()=>U('模板已保存')).catch(fail)}
 if(record)return <RecordTemplate finish={saveDone} cancel={()=>N(false)}/>
 const info=activeJob?.detail||(face?'本机分析人脸位置…':note||status.errors[0]||status.notes.join('　')||'保留原时间线，生成后可撤销。')
 return <Modal title="时间线模板" wide="wide template-dialog" onCancel={cancel} heading={<>
   <Button className="smol" icon={FileUp} size={15} disabled={locked} onClick={()=>action('import')}>导入模板</Button>
   <Button className="smol" icon={Save} size={15} disabled={locked||!lengthOf(s)} title="将当前时间线存为本机模板" onClick={()=>N(true)}>存为模板</Button>
 </>} footer={<>
   {deleting?<><span className="amber grow">从模板库移除「{d?.title}」？已生成的时间线会保留。</span><Button onClick={()=>Y(false)}>返回</Button><Button onClick={()=>action('archive')}>确定移除</Button></>:<>
     {label&&!label.builtin&&<Icon title="移除本机模板" icon={Trash2} disabled={locked} onClick={()=>Y(true)}/>}
     <Icon title="导出模板文件" icon={FileDown} disabled={locked||!entry} onClick={()=>action('export')}/>
     <span className={'grow ellipsis tpl-message'+(!note&&!activeJob&&(status.errors.length||status.notes.length)?' amber':'')} title={info}>{info}</span>
     {locked&&<LoaderCircle className="spin" size={16}/>}
     <Button onClick={cancel}>{job||face?'停止':'关闭'}</Button>
     <Button icon={Layers} size={15} className="primary" disabled={!entry||locked||!!status.errors.length} onClick={()=>action('apply')}>{many.slot?'生成 '+choices.length+' 条时间线':'生成新时间线'}</Button>
   </>}
 </>}>
 <div className="tpl-layout">
    <aside className="tpl-left">
       <Tabs small value={page} onChange={G} items={[[ 'all','全部'],['built','内置'],['user','自存']]}/>
       <input type="text" value={query} onChange={e=>Q(e.target.value)} placeholder="搜索模板" aria-label="搜索模板"/>
       <div className="tpl-list scroll">
         {results.map(v=><button type="button" key={v.id} disabled={locked} className={'tpl-tile'+(entry?.id===v.id?' on':'')} aria-label={v.title} title={v.description||v.title} onClick={()=>entry?.id!==v.id&&open(v.id)}>
           <LayoutGlyph item={v}/>
           <div><strong className="ellipsis">{v.title}</strong><small>{stepSec(v.len/v.fps)}s · {v.visuals+v.sounds} 处替换</small></div>
         </button>)}
         {!results.length&&<div className="tpl-hint">{loaded?'无匹配模板':'正在读取'}</div>}
       </div>
    </aside>
    {entry&&d&&x&&<>
      <RecipeFrame key={entry.id} id={entry.id} d={d} choices={choices[pick]||x} f={entry.f} disabled={face||!!job} on={go}/>
      <fieldset className="tpl-edit" disabled={locked}>
        <input type="text" aria-label="新时间线名称" maxLength={80} value={x.name} onChange={e=>update({...x,name:e.target.value})}/>
        <Tabs small value={tab} items={[['media','素材'],['text','文字'],['color','配色'],['batch','多版'+(many.slot?' · '+choices.length:'')]]} onChange={H}/>
        {many.slot&&choices.length>0&&<div className="row tight"><small>预览</small><Select label="查看版本" value={pick} items={choices.map((q,i)=>[i,q.name!] as [number,string])} onChange={v=>V(+v)}/></div>}
        <div className="scroll tpl-options" key={entry.id+tab}>
          <TemplateFields d={d} x={x} on={update} go={go} many={many} multi={m=>{V(0);B(m);U('')}} panel={tab} autoFace={locate}/>
        </div>
      </fieldset>
    </>}
 </div>
 </Modal>
}
