
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUp,BookMarked,Check,CircleAlert,Copy,Download,Film,FolderOpen,GripVertical,ListChecks,Monitor,NotebookPen,Play,Plus,Save,Scissors,ShieldCheck,Trash2,Upload,X} from 'lucide-react'
import {active,clamp,lengthOf,primaryInput,ratioSizes,uid,type JobSpec} from '../core/model'
import {movies,edges} from '../core/delivery'
import {hasWorld} from '../agent/world-hint'
import {flowParts,flowRequest} from '../agent/flow'
import {labels} from '../agent/intents'
import {recipes,readOrder,writeOrder,maxOrders,type Recipe,packParts} from '../agent/recipes'
import {Modal,Icon,Button,Select,Switch} from './common'
import {showPanel} from './layout'
import {call,close,fail,run,running,set,state,toast,use,useProject} from './store'
import {clock} from './clock'
import './orders.css'

const library='zx.orders.1'
type Saved=Recipe&{id:string}
function savedOrders():Saved[]{
 try{
  const entries=JSON.parse(localStorage.getItem(library)||'[]')
  if(!Array.isArray(entries))return []
  return entries.slice(0,maxOrders).flatMap(q=>{
    try{return typeof q.id==='string'?[{...readOrder(q.text),id:q.id}]:[]}catch{return []}
  })
 }catch{return []}
}
const modes:JobSpec['mode'][]=['auto','mix','talk','story','shorts','edit','subtitles','repair','audit']
type Line={key:string;text:string}
function linesOf(spec:JobSpec):Line[]{
 try{
   const order=flowRequest(spec)
   if(order)return flowParts(order).map(text=>({key:uid(),text}))
 }catch{}
 return [{key:uid(),text:spec.prompt}]
}
function defaultCopy(recipe:Recipe):Recipe{
 return {...recipe,spec:{...recipe.spec,ids:[],useCloud:false,sendVision:false,sendText:false}}
}
type Preview={summary:string[];notes:string[];after?:number;export:boolean;mode:string;sourceCount:number;steps?:string[]}
export function OrdersDialog(){
 const p=useProject(),s=active(p),prefs=use('prefs'),selection=use('focus'),assets=use('assets'),current=use('agent'),tasks=use('tasks')
 const initial=useMemo(()=>defaultCopy({name:'我的剪辑方案',spec:current}),[])
 const [saved,S]=useState(savedOrders),[draft,D]=useState(initial),[lines,L]=useState(()=>linesOf(initial.spec))
 const [selected,choose]=useState('initial'),[rename,N]=useState(''),[message,M]=useState(''),[scope,B]=useState<'assist'|'chosen'|'all'>(current.ids.length?'assist':'all')
 const [drop,U]=useState(-1),[plan,A]=useState<Preview>(),[error,E]=useState(''),[busy,W]=useState(false)
 const [confirm,C]=useState(''),[imported,I]=useState(false),[targetKey,F]=useState('')
 const list=useRef<HTMLDivElement>(null),source=useRef(-1),picker=useRef<HTMLInputElement>(null)
 const savedActive=saved.find(x=>x.id===selected)
 const prompt=packParts(lines.map(x=>x.text)),count=p.media.filter(primaryInput).length
 const selectedIds=scope==='assist'?current.ids:scope==='chosen'?assets:[]
 const spec=useMemo<JobSpec>(()=>({...draft.spec,prompt,ids:selectedIds,language:prefs.language}),[draft,prompt,scope,current.ids,assets,prefs.language])
 const explicit=['audit','repair','edit','subtitles'].includes(spec.mode)&&!(spec.mode==='edit'&&hasWorld(spec.prompt))
 const single=['subtitles','repair','audit'].includes(spec.mode)
 const invalid=prompt.length>5000?'总字数超过 5000 字。':lines.some(v=>!v.text.trim())?'请写完每一步要求。':single&&lines.length>1?'只做字幕或审片时用一个步骤即可。':''
 const order=useMemo(()=>{
   try{return flowRequest(spec)}catch{return}
 },[spec])
 const context=recipes.find((x,i)=>selected==='base'+i)
 const note=selected==='initial'?'先写怎样选材与组片，后面每步沿用上一步的镜号。剪完后会检查全部候选。':context?.note||(imported?'已读入本机。请先逐步查看内容和选项，再决定是否运行。':'按当前工程重新选材。本机方案不携带素材或授权。')
 const save=(data:Saved[])=>{
    try{localStorage.setItem(library,JSON.stringify(data.map(v=>({id:v.id,text:writeOrder(v)}))));S(data);return true}catch(e){fail(e);return false}
 }
 const reset=(data:Recipe,key:string,imp=false)=>{
   const item=defaultCopy(data)
   D(item);L(linesOf(item.spec));choose(key);N('');C('');I(imp);M('')
   list.current?.scrollTo(0,0)
 }
 const j=useMemo(()=>{
   const base:JobSpec={...spec,frame:clock.frame,range:s.in!=null&&s.out!=null?[s.in,s.out]:undefined,selected:selection,export:!!spec.export,useCloud:false}
   if(explicit){base.ids=[];base.target=undefined;base.ratio=undefined}
   return base
 },[spec,s,explicit,selection])
 useEffect(()=>{
    let closed=false
    A(undefined);E('')
    if(invalid)return
    const timer=window.setTimeout(()=>{
      void call<Preview>('agent-plan',j).then(v=>{if(!closed)A(v)}).catch(e=>{if(!closed)E(String(e.message||e).split('Error: ').pop()!.slice(0,280))})
    },200)
    return ()=>{closed=true;clearTimeout(timer)}
 },[j,p.revision,invalid])
 useEffect(()=>{
    if(!targetKey)return
    const el=list.current?.querySelector<HTMLTextAreaElement>('[data-line="'+targetKey+'"]')
    el?.focus();el?.scrollIntoView({block:'nearest'});F('')
 },[targetKey,lines])
 const push=(patch:Partial<JobSpec>)=>{D({...draft,spec:{...draft.spec,...patch}});M('');C('')}
 const update=(v:Line[])=>{L(v);C('');M('')}
 const insert=(at:number,text='')=>{const line={text,key:uid()};update([...lines.slice(0,at),line,...lines.slice(at)]);F(line.key)}
 const shift=(i:number,n:number)=>{
   if(i<0||n<0||i===n||i>=lines.length||n>=lines.length)return
   const a=[...lines];const [item]=a.splice(i,1);a.splice(n,0,item);update(a);F(item.key)
 }
 const recipe=()=>({name:(rename||draft.name).trim(),spec})
 const store=(fresh=false)=>{
    try{
      if(saved.length>=maxOrders&&(fresh||!savedActive))throw Error('可在本机保存 '+maxOrders+' 份方案，请先移除不再使用的方案。')
      const data=readOrder(writeOrder(recipe()))
      const id=!fresh&&savedActive?savedActive.id:uid()
      if(saved.some(v=>v.id!==id&&v.name===data.name)){
        let i=2,base=data.name.slice(0,41)
        while(saved.some(v=>v.name===base+' '+i))i++
        data.name=base+' '+i
      }
      if(save([{id,...data},...saved.filter(x=>x.id!==id)])){
        D(data);choose(id);C('');N('');I(false);M('已存到本机 · '+data.name)
      }
    }catch(e){fail(e)}
 }
 const read=async(f?:File)=>{
    if(!f)return
    try{
      if(f.size>65536)throw Error('请使用 64 KB 以内的剪辑方案。')
      const restored=readOrder(await f.text())
      reset(restored,'import',true)
    }catch(e){fail(e)}
 }
 const chosenPlan=plan?.mode==='audit'||plan?.mode==='repair'||plan?.mode==='subtitles'||plan?.mode==='edit'
 const problem=invalid||error||(!explicit&&scope!=='all'&&!selectedIds.length?'素材库中还没有选中素材。':'')||(chosenPlan&&!lengthOf(s)&&!/同步|^三维|^逐字动效/.test(plan?.summary[0]||'')?'当前时间线为空，请先组片或添加视频。':'')
 const working=busy||tasks.some(t=>t.kind==='agent'&&running(t))
 const apply=async(start:boolean)=>{
   if(start&&(working||problem||!plan))return
   if(state.snap?.project.id!==p.id||state.snap.project.revision!==p.revision){toast('工程已有改动，请核对最新时间线。',true);return}
   const order={...spec,ids:explicit?[]:spec.ids,useCloud:false,sendVision:false,sendText:false}
   if(start){
      W(true)
      const id=await run<string>('agent',j)
      W(false)
      if(!id)return
      set({progress:id})
   }
   set({right:'agent',agent:order});showPanel('R');close()
   if(!start)toast('方案已带到剪辑助手，可以继续修改')
 }
 const activeBool=(value:boolean)=>value?' is':''
 const addAt=order?.delivery?lines.length-1:lines.length
 return <Modal title="剪辑方案" wide="orders-dialog" heading={<span className="ord-label"><Monitor size={14}/> 仅在本机执行</span>} footer={<>
   <input type="file" hidden accept=".zxorder" aria-label="方案文件" ref={picker} onChange={e=>{void read(e.target.files?.[0]);e.target.value=''}}/>
   <Button icon={Upload} onClick={()=>picker.current?.click()}>导入方案</Button>
   <Button icon={Download} disabled={!!problem&&!!(invalid||error)} title="存为 .zxorder 文件。请先检查文字有无隐私内容。不会附带素材和授权。" onClick={async()=>{
     const file=await run('save-order',recipe())
     if(file)M('已导出 · '+file)
   }}>导出方案</Button>
   <span role="status" className="ord-note grow ellipsis">{message||'保存和分享会包含步骤文字，请先检查隐私。'}</span>
   <Button onClick={()=>apply(false)} disabled={!!invalid||!!error}>带回助手</Button>
   <Button className="primary" icon={Play} onClick={()=>apply(true)} disabled={working||!!problem||!plan}>{working?'任务执行中':plan?.export?'剪辑并交付':'开始执行'}</Button>
 </>}>
   <aside className="ord-library scroll">
     <button onClick={()=>reset(initial,'initial')} className={'ord-choice'+activeBool(selected==='initial')}><NotebookPen size={15}/>当前要求</button>
     <h4>内置方案</h4>
     {recipes.map((r,i)=><button key={i} className={'ord-choice'+activeBool(selected==='base'+i)} onClick={()=>reset(r,'base'+i)}>{i===6?<Scissors size={15}/>:<Film size={15}/>}{r.name}</button>)}
     <h4>我的方案　{saved.length}</h4>
     {saved.map(v=><button key={v.id} title={v.name} className={'ord-choice'+activeBool(selected===v.id)} onClick={()=>reset(v,v.id)}><BookMarked size={15}/><span className="ellipsis">{v.name}</span></button>)}
     {!saved.length&&<p>把常用设置存到这里，下次换素材就能复用。</p>}
   </aside>
   <div className="ord-center">
     <div className="ord-bar">
       <div className="row"><input className="grow" aria-label="方案名称" type="text" value={rename||draft.name} maxLength={48} onChange={e=>{N(e.target.value);if(!e.target.value)D({...draft,name:''});M('')}}/>
         <Button icon={Save} disabled={!!invalid||!!error} onClick={()=>store()}>{savedActive?'保存修改':'保存方案'}</Button>
         {savedActive&&<Icon icon={Copy} title="另存一份方案" disabled={!!invalid||!!error} onClick={()=>store(true)}/>}
         {savedActive&&<Icon icon={Trash2} title="从我的方案移除" onClick={()=>C(savedActive.id)}/>}
       </div>
       {savedActive&&confirm===savedActive.id?<div className="ord-delete row">确定移除这份方案吗？<button className="link" onClick={()=>C('')}>取消</button><button className="red" onClick={()=>{if(save(saved.filter(x=>x.id!==selected))){choose('import');C('');M('已移除，当前草稿保留')}}}>移除方案</button></div>:<p>{note}</p>}
     </div>
     <div className="ord-list scroll" ref={list}>
       {lines.map((item,i)=>{
        const last=order?.delivery&&i===lines.length-1
        const type=i===0?labels[spec.mode]:last?'审片与交付':order?.after[i-1]?.mode==='subtitles'?'字幕处理':'镜头与声音'
        return <div key={item.key} className={'ord-step'+(drop===i?' over':'')+(last?' final':'')}
         onDragOver={e=>{if(source.current>=0){e.preventDefault();e.dataTransfer.dropEffect='move';U(i)}}} onDrop={e=>{if(source.current<0)return;e.preventDefault();shift(source.current,i);U(-1);source.current=-1}}>
          <span className="ord-pin">{last?<Check size={14}/>:String(i+1).padStart(2,'0')}</span>
          <div className="ord-entry">
            <div className="row">
             <strong>{type}</strong>
             {!single&&<button type="button" draggable aria-label={'拖动第'+(i+1)+'步'} title="拖动重排" className="ord-grip" onDragStart={e=>{source.current=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i))}} onDragEnd={()=>{U(-1);source.current=-1}}><GripVertical size={15}/></button>}
             <span className="grow"/>
             {lines.length>1&&<><Icon icon={ArrowUp} size={14} title={'上移第'+(i+1)+'步'} onClick={()=>shift(i,i-1)} disabled={!i}/><Icon icon={ArrowDown} size={14} title={'下移第'+(i+1)+'步'} disabled={i===lines.length-1} onClick={()=>shift(i,i+1)}/></>}
             {!single&&<Icon icon={Copy} title={'复制第'+(i+1)+'步'} size={14} disabled={lines.length>=14} onClick={()=>insert(i+1,item.text)}/>}
             {lines.length>1&&<Icon icon={X} title={'移除第'+(i+1)+'步'} size={15} onClick={()=>update(lines.filter(v=>v!==item))}/>}
            </div>
            <textarea rows={2} autoComplete="off" aria-label={'第'+(i+1)+'步要求'} data-line={item.key} maxLength={5000}
              value={item.text} placeholder={i?'例如第二镜改成黑白，最后一个镜头淡出 0.4 秒':'例如按素材顺序拼接，剪成 15 秒的竖屏短片'}
              onChange={e=>update(lines.map((x,k)=>i===k?{...x,text:e.target.value}:x))}/>
          </div>
        </div>
       })}
       {!single&&<div className="ord-add row">
         <Button icon={Plus} disabled={lines.length>=14} onClick={()=>insert(addAt)}>添加修改</Button>
         {!order?.delivery&&<Button icon={ListChecks} disabled={lines.length>=14} onClick={()=>insert(lines.length,'自动审片与复修，导出 MP4')}>添加交付要求</Button>}
         <span className="grow"/><small>{prompt.length} / 5000</small>
       </div>}
     </div>
   </div>
   <aside className="ord-setup scroll">
    <h3>执行范围</h3>
    <div className="ag-row"><span>首步</span>
      <Select className="grow" label="首步类型" items={modes.map(key=>[key,labels[key]])} value={spec.mode} onChange={v=>push({mode:v as JobSpec['mode']})}/>
    </div>
    {!explicit?<><div className="ag-row"><span>素材</span>
      <Select label="方案素材" className="grow" items={[[ 'all','原始素材 · '+count],['chosen','当前选择 · '+assets.length],...(current.ids.length?[[ 'assist','助手指定 · '+current.ids.length] as [string,string]]:[])]} value={scope} onChange={v=>B(v as typeof scope)}/>
     </div>
     <div className="ag-row"><span>画幅</span><Select className="grow" label="方案画幅" value={spec.ratio||''} items={[[ '','跟随要求'],['pair','横竖各一版'],...Object.keys(ratioSizes)]} onChange={ratio=>push({ratio})}/></div>
     <div className="ag-row"><span>时长</span><div className="target"><input type="number" min={0} max={7200} aria-label="方案目标时长" placeholder="按步骤要求" value={spec.target||''} onChange={e=>push({target:clamp(+e.target.value,0,7200)||undefined})}/><small>秒</small></div></div>
     {spec.mode==='shorts'&&<div className="ag-row"><span>条数</span><Select label="方案切片数" className="grow" value={spec.count??''} items={[[ '','按步骤要求'],...Array.from({length:12},(_,n)=>String(n+1))]} onChange={v=>push({count:v?+v:undefined})}/></div>}
     <Switch checked={spec.captions} onChange={captions=>push({captions})}>识别对白字幕</Switch></>:<p className="ord-scope">当前时间线 · {selection.length?'已选 '+selection.length+' 段':s.in!=null&&s.out!=null?'入出点区间':'按指令和播放头'}</p>}
     <h3>复检与交付</h3>
     <Switch checked={spec.export} onChange={v=>push({export:v})}>导出成片</Switch>
     {spec.export&&<div className="ag-row"><span>主片</span><Select label="方案主片" className="grow" items={[[ '','跟随要求'],...Object.entries(movies)]} value={spec.movie||''} onChange={v=>push({movie:v as JobSpec['movie']||undefined})}/></div>}
     {spec.export&&<div className="ag-row"><span>短边</span><Select label="方案输出短边" className="grow" items={[[ '','跟随要求'],...edges.map(v=>[v,v?v+'p':'跟随时间线'] as [number,string])]} value={spec.shortEdge??''} onChange={v=>push({shortEdge:v?+v:undefined})}/></div>}
     {!['edit','audit','subtitles'].includes(spec.mode)&&<div className="ag-row"><span>返工</span><Select label="方案返工上限" className="grow" value={spec.repairs??2} items={[[0,'只标记异常'],[1,'最多 1 轮'],[2,'最多 2 轮']]} onChange={v=>push({repairs:+v})}/></div>}
     <div className={'ord-read'+(problem?' problem':'')} aria-live="polite">
       <strong>{problem?<CircleAlert size={15}/>:<ShieldCheck size={15}/>} {problem?'请核对方案':'任务预读'}</strong>
       <p>{problem||plan?.summary.join(' · ')||'核对要求中…'}</p>
       {!problem&&plan?.notes.filter(x=>!x.startsWith('先完成「')&&!/^第 \d+ 步 ·/.test(x)&&!x.startsWith('交付要求 ·')).map((v,i)=><p key={i}>{v}</p>)}
     </div>
   </aside>
 </Modal>
}
