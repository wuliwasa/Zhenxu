
import React,{useState,useEffect,useRef,useMemo} from 'react'
import {Search,ListFilter,DatabaseZap,ChevronRight,ChevronLeft,Plus,AudioLines,ScanSearch,SlidersHorizontal,Check,CheckSquare,Square,X} from 'lucide-react'
import {clockTime,tc,mediaBy,clamp,lengthOf,type CatalogHit,type CatalogPage,type Asset} from '../core/model'
import {clock} from './clock'
import {use,set,popup,call,toast,fail,useProject,state,getS,getP,run,edit,fit,addAssets,running,url,gotoFrame} from './store'
import {Select,Icon,Button,Switch,Empty} from './common'
import './catalog.css'
const stamp=(x:CatalogHit)=>[x.id,x.type,x.s,x.e].join('-')
function Thumb({a,hit}:{a:Asset;hit:CatalogHit}){
 const box=useRef<HTMLSpanElement>(null),[img,show]=useState<string>()
 useEffect(()=>{
   if(a.kind==='audio')return
   let stop=false
   const v=new IntersectionObserver(entries=>{
    if(entries[0].isIntersecting){
     v.disconnect()
     void call('catalog-thumb',{id:a.id,point:hit.point}).then(x=>{if(!stop)show(x)}).catch(()=>{})
    }
   },{rootMargin:'110px'})
   if(box.current)v.observe(box.current)
   return ()=>{stop=true;v.disconnect()}
 },[a.hash,hit.point])
 return <span className="idx-image" ref={box}>{a.kind==='audio'?<AudioLines size={21}/>:img?<img draggable={false} src={img} alt=""/>:null}<small>{(hit.e-hit.s).toFixed(1)}s</small></span>
}
export function Catalog(){
 const p=useProject(),sel=use('assets'),info=use('info'),tasks=use('tasks'),src=use('source'),ranges=use('sourceRange')
 const [q,Q]=useState(''),[mode,M]=useState('all'),[sort,S]=useState('time'),[page,P]=useState(0),[result,R]=useState<CatalogPage>(),[show,O]=useState(false)
 const prefs=use('prefs')
 const [voice,V]=useState(prefs.asrReady!==false),[vision,G]=useState(false),[only,F]=useState<string[]>(),[chosen,C]=useState<CatalogHit[]>([])
 const ref=useRef<HTMLDivElement>(null),active=tasks.find(x=>x.kind==='index'&&running(x)),limit=36
 const media=useMemo(()=>new Map(p.media.map(a=>[a.id,a])),[p.media])
 const list=useMemo(()=>p.media.filter(a=>!a.offline&&!a.changed&&(!only||only.includes(a.id))),[p.media,only])
 const signature=list.map(a=>{const i=info[a.hash];return a.id+a.hash+[a.name,a.notes,a.tag,i?.words,i?.analysis,i?.tags].join('|')}).join('/')
 const last=tasks.find(x=>x.kind==='index'&&!running(x))?.id
 useEffect(()=>{
   let stop=false
   const timer=window.setTimeout(async()=>{
     try{
       const data=await call<CatalogPage>('catalog-search',{ids:only,query:q,mode,sort,offset:page*limit,limit})
       if(data&&!stop){
        if(data.total<=limit*page&&page){P(0);return}
        R(data);if(ref.current)ref.current.scrollTop=0
       }
     }catch(e){if(!stop)fail(e)}
   },q?190:60)
   return ()=>{stop=true;clearTimeout(timer)}
 },[q,mode,sort,page,signature,last,only])
 function reveal(x:CatalogHit){
   clock.stop()
   set({source:x.id,focus:[],assets:[x.id],sourcePos:x.s,sourceRange:{...state.sourceRange,[x.id]:{start:x.s,end:x.e}}})
 }
 const index=async()=>{
  if(await run('catalog-index',{ids:list.map(a=>a.id),speech:voice,vision})){O(false);toast('开始建立本地索引')}
 }
 async function append(){
   const s=getS(),start=lengthOf(s)
   let f=start
   const ops=chosen.map(x=>{
    const len=Math.max(1,Math.round((x.e-x.s)*s.fps))
    const op={op:'add',asset:x.id,start:f,offset:x.s,len,mode:'append'}
    f+=len;return op
   })
   if(ops.length&&await edit('按检索顺序组接 '+ops.length+' 段',ops,true)){C([]);gotoFrame(start);fit()}
 }
 return <div className="panel-stack catalog">
   <div className="row idx-tools"><div className="search grow"><Search size={14}/><input aria-label="检索素材" placeholder="对白、画面标签、文件名" value={q} onChange={e=>{Q(e.target.value);P(0)}}/>{q&&<Icon icon={X} title="清除检索" className="tiny" onClick={()=>{Q('');P(0)}}/>}</div>
    <Icon icon={DatabaseZap} title="建立或更新索引" active={show} onClick={()=>O(!show)}/></div>
   <div className="row idx-filter">
    <Select label="检索类型" value={mode} items={[[ 'all','全部片段'],['words','对白'],['shot','画面'],['motion','运动镜头'],['still','平稳镜头'],['similar','相似画面'],['black','黑白场']]} onChange={v=>{M(v);P(0)}}/>
    <Select label="检索排序" value={sort} items={[[ 'time','素材顺序'],['quality','画质优先'],['duration','长段优先'],['motion','运动优先']]} onChange={v=>{S(v);P(0)}}/>
   </div>
   <div className="between idx-meta">
     <button className={'scope '+(only?'accent':'')} onClick={()=>{F(only?undefined:sel.slice());P(0)}} title={only?'取消限定，检索全部素材':'锁定当前所选素材'} disabled={!only&&!sel.length}><ListFilter size={13}/>{only?'限定 '+list.length+' 份 ×':'仅所选'}</button>
     <button className="link" title="显示索引设置" onClick={()=>O(!show)}>{result?.ready||0} 画面 · {result?.words||0} 转写 · {result?.tagged||0} 标签</button>
   </div>
   {(show||(!active&&result&&!result.ready&&!result.words))&&<div className="idx-setup">
     <strong>本机索引 · {list.length} 份</strong>
     <small>分析镜头和黑白场，已完成的结果会复用。</small>
     <div className="row wrap">{prefs.asrReady&&<Switch checked={voice} onChange={V}>转写对白</Switch>}{prefs.modelReady&&<Switch checked={vision} onChange={G} title="本地视觉模型分析每份素材至多 96 个候选画面">画面关键词</Switch>}
       {(!prefs.asrReady||!prefs.modelReady)&&<button className="link" onClick={()=>popup('settings',{tab:'agent',pack:true})}>添加可选模型</button>}
     </div>
     <Button className="sub smol" icon={DatabaseZap} onClick={index} disabled={!list.length||!!active}>建立索引</Button>
   </div>}
   {active&&<button className="import-progress" onClick={()=>popup('tasks',{id:active.id})}><div style={{width:active.progress*100+'%'}}/><span className="ellipsis">{Math.round(active.progress*100)}% · {active.detail}</span></button>}
   <div className="scroll grow idx-list" ref={ref}>
    {result?.items.map(x=>{
     const a=media.get(x.id)
     if(!a)return null
     const name=stamp(x),order=chosen.findIndex(y=>stamp(y)===name)
     const current=x.id===src&&ranges[x.id]?.start===x.s&&ranges[x.id]?.end===x.e
     return <div className={'idx-hit'+(current?' current':'')} key={name}>
       <button className={'idx-check'+(order>=0?' marked':'')} title={order>=0?'取消选择':'加入组接清单'} onClick={()=>C(order>=0?chosen.filter(y=>stamp(y)!==name):[...chosen,x])}>{order>=0?order+1:<Square size={13}/>}</button>
       <button className="idx-clip" title={a.name+' · '+tc(Math.round(x.s*(a.fps||30)),a.fps||30)+'\n'+x.text} onClick={()=>reveal(x)} onDoubleClick={()=>{reveal(x);addAssets([x.id])}}>
        <Thumb a={a} hit={x}/>
        <span className="grow"><span className="ellipsis">{x.text||a.name}</span><small className="ellipsis"><time>{clockTime(x.s)}</time> · {x.type==='words'?'对白':x.type==='black'?'复核':x.similar?'相似':(x.motion||0)>=.05?'运动':'平稳'}{x.text&&' · '+a.name}</small></span>
       </button>
       <Icon icon={Plus} size={15} className="tiny" title="追加这段" onClick={()=>{reveal(x);addAssets([x.id])}}/>
     </div>
    })}
    {!!result&&!result.total&&!active&&<Empty title={!list.length?'先导入素材':result.ready||result.words?'没有匹配的片段':'建立索引后按内容选片'} icon={ScanSearch}>{!!list.length&&(result.ready||result.words?'换个关键词或更新索引':'可在后台处理，继续剪辑')}</Empty>}
   </div>
   <div className="idx-footer">
     {chosen.length>0?<><Icon icon={X} title="清空组接清单" onClick={()=>C([])}/><span className="grow">{chosen.length} 段 · {clockTime(chosen.reduce((v,x)=>v+x.e-x.s,0))}</span><Button className="smol primary" onClick={append}>按选择顺序追加</Button></>:<><span className="grow">{result?.total||0} 段</span><Icon title="上一页" icon={ChevronLeft} disabled={!page} onClick={()=>P(page-1)}/><span>{page+1} / {Math.max(1,Math.ceil((result?.total||0)/limit))}</span><Icon title="下一页" icon={ChevronRight} disabled={!result||result.total<=(page+1)*limit} onClick={()=>P(page+1)}/></>}
   </div>
 </div>
}
