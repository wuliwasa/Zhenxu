
import React,{useRef,useState,useSyncExternalStore} from 'react'
import {Save,Trash2,RotateCcw,MonitorPlay,Check,PanelLeft,PanelRight,PanelsTopLeft,ArrowRightLeft,GripHorizontal,ChevronDown} from 'lucide-react'
import {factory,panels,readLayouts,order,dock,bounds,geometry,swapPane,resizePanel,hidden,availableRail,type Pane,type Rail,type Panels,type PanelBook,type Area} from '../core/panels'
import {state,use,selectWorkspace,popup,toast,close} from './store'
import {Button,Icon,Switch,Modal,actions,dragFrames,useResize} from './common'
import './layout.css'
const key='zx-panel-book-1'
const names:Record<Area,string>={edit:'剪辑',fx:'合成',mix:'混音',color:'调色'}
function load(){
 try{
  if(localStorage[key])return readLayouts(JSON.parse(localStorage[key]))
  const p=panels({L:+localStorage['layout-L']||factory.L,R:+localStorage['layout-R']||factory.R,T:+localStorage['layout-T']||factory.T})
  return readLayouts({current:{edit:p,fx:p,mix:p,color:p}})
 }catch{return readLayouts()}
}
let book=load()
const listeners=new Set<()=>void>()
const listen=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}}
const read=()=>book
const useBook=()=>useSyncExternalStore(listen,read)
export const usePanels=(area:Area)=>useBook().current[area]
function commit(value:PanelBook,save=true){
 book=value
 if(save)try{localStorage[key]=JSON.stringify(book)}catch{toast('无法保存布局，本次关闭前仍可使用',true)}
 listeners.forEach(fn=>fn())
}
export function changePanel(area:Area,d:Partial<Panels>,save=true){commit({...book,current:{...book.current,[area]:panels({...book.current[area],...d})}},save)}
export function restorePanel(area:Area,side:keyof Panels){changePanel(area,{[side]:factory[side]})}
export function showPanel(side:'L'|'R'){
 const where=state.workspace,p=book.current[where]
 if(side==='L'&&p.hideLeft)changePanel(where,{hideLeft:false})
 if(side==='R'&&p.hideRight)changePanel(where,{hideRight:false})
}
export const paneNames={L:'工具',V:'预览',R:'属性与助手',T:'时间线'}
const choices=[
 ['标准',factory],
 ['精剪',panels({L:.19,R:.215,T:.54})],
 ['看片',panels({hideLeft:true,hideRight:true,T:.265})],
 ['选材',panels({hideRight:true,L:.34,T:.35,rail:'tools'})],
 ['审片',panels({hideLeft:true,R:.32,T:.345,rail:'inspector'})],
 ['长属性栏',panels({L:.21,R:.255,T:.46,rail:'inspector'})],
 ['双栏通高',panels({L:.214,R:.235,T:.36,rail:'both'})],
 ['预览靠左',panels({L:.19,R:.26,T:.384,preview:0,rail:'inspector'})]
] as const
const rails:[Rail,string][]=[['none','整行'],['tools','工具通高'],['inspector','属性通高'],['both','与预览同宽']]
function switchTo(area:Area,p:Panels){
 changePanel(area,p)
 if(area!==state.workspace)selectWorkspace(area)
}
function quick(e:React.MouseEvent){
 const area=state.workspace
 actions(e,[{label:'自定义工作区…',keys:'Ctrl Shift L',run:()=>popup('desk')},
  ...book.saved.map(({name,area,panels},i)=>({label:name+' · '+names[area],sep:!i,run:()=>switchTo(area,panels)})),
  ...choices.map(([label,p],i)=>({label,sep:!i,run:()=>switchTo(area,p)}))
 ])
}
export function LayoutShortcut(){
 return <div className="desk-shortcut nodrag"><button aria-label="面板布局" title="面板布局  Ctrl Shift L" className="layout-toggle" onContextMenu={quick} onClick={()=>popup('desk')}><PanelsTopLeft size={15}/></button><button aria-label="快速切换布局" title="快速切换布局" onClick={quick}><ChevronDown size={12}/></button></div>
}
const same=(p:Panels,q:Panels)=>JSON.stringify(panels(p))===JSON.stringify(panels(q))
const icon={L:PanelLeft,V:MonitorPlay,R:PanelRight,T:GripHorizontal}
type Cell=Pane|'T'
type Handle='L'|'R'|'T'
function diagram(p:Panels,w:number,h:number,mini=false){
 const g=geometry(p,w,h),d=dock(p),gap=mini?'2px':'8px'
 const row=g.T+'fr',top=Math.max(1,h-g.T-6)+'fr'
 return {gridTemplateAreas:d.gridTemplateAreas,gridTemplateRows:(p.top?[row,gap,top]:[top,gap,row]).join(' '),
    gridTemplateColumns:d.list.flatMap((k,i)=>[g[k]+'fr',...(i<2?[hidden(p,d.sides[i])?'0px':gap]:[])]).join(' ')}
}
function Shape({p,update,w,h,mix}:{p:Panels;update:(q:Panels)=>void;w:number;h:number;mix:boolean}){
 const ref=useRef<HTMLDivElement>(null),g=geometry(p,w,h),d=dock(p)
 const [grab,G]=useState<Cell>(),[target,Y]=useState<Cell>(),[place,P]=useState<boolean>()
 const [chosen,H]=useState<Pane>()
 const select=(k:Cell)=>{
   if(k==='T'){H(undefined);update({...p,top:!p.top});return}
   if(chosen){update(swapPane(p,chosen,k));H(undefined)}
   else H(k)
 }
 const skip=useRef(false)
 function begin(e:React.PointerEvent,k:Cell){
   if(e.button!==0)return
   const rect=ref.current!.getBoundingClientRect(),x=e.clientX,y=e.clientY
   skip.current=false
   const over=(m:PointerEvent)=>{
     if(m.clientX<rect.left||m.clientX>rect.right||m.clientY<rect.top||m.clientY>rect.bottom)return {}
     if(k==='T')return {top:m.clientY<rect.top+rect.height/2}
     const el=document.elementFromPoint(m.clientX,m.clientY)?.closest<HTMLElement>('[data-cell]')
     return {to:el?.dataset.cell as Cell|undefined}
   }
   dragFrames(e,m=>{
    if(!skip.current&&Math.hypot(x-m.clientX,y-m.clientY)<4)return
    skip.current=true
    const {to,top}=over(m)
    G(k);H(undefined);Y(to==='T'?undefined:to);P(top)
   },(m,stop)=>{
    G(undefined);Y(undefined);P(undefined)
    if(stop||!skip.current)return
    const {to,top}=over(m)
    if(k==='T'){if(top!==undefined)update({...p,top})}
    else if(to&&to!=='T')update(swapPane(p,k,to))
   },'grabbing')
 }
 function resize(e:React.PointerEvent,k:Handle){
   if(e.button!==0)return
   const x=e.clientX,y=e.clientY,box=ref.current!.getBoundingClientRect()
   const next=(m:PointerEvent)=>resizePanel(p,k,g[k]+(k==='T'?(m.clientY-y)*(p.top?1:-1)*h/box.height:(m.clientX-x)*(d.before(k)?1:-1)*w/box.width),w,h)
   dragFrames(e,m=>update(next(m)),(m,stop)=>update(stop?p:next(m)),k==='T'?'row-resize':'col-resize')
 }
 const cells=[...d.list,'T' as const]
 return <div className="desk-drawing" ref={ref} style={diagram(p,w,h)}>
  {cells.map(k=>{
    if(k!=='T'&&hidden(p,k))return null
    const Figure=icon[k],name=mix&&k==='T'?'调音台':paneNames[k]
    return <button key={k} className={'desk-pane desk-'+k+(grab===k||chosen===k?' picked':'')+(target===k?' over':'')} style={{gridArea:k==='T'?'cut':k}}
      data-cell={k} aria-label={(k==='T'?'上下移动':'换位')+name} title={k==='T'?'点击切换上下位置':'拖到另一栏换位，或依次点选两栏'} aria-pressed={chosen===k}
      onPointerDown={e=>begin(e,k)} onClick={e=>{if(!skip.current||!e.detail)select(k);skip.current=false}}>
      <Figure size={18}/><span>{name}</span><small>{Math.round(g[k])} px</small>
    </button>
  })}
  {([...d.sides,'T'] as const).map((k,i)=>k!=='T'&&hidden(p,k)?null:<div key={k} className={'desk-divider'+(k==='T'?' horiz':'')} title={'拖动调整'+paneNames[k]+(k==='T'?'高度':'宽度')} style={{gridArea:['splitA','splitB','grip'][i]}} onPointerDown={e=>resize(e,k)} onDoubleClick={()=>update({...p,[k]:factory[k]})}/>)}
  {grab==='T'&&place!==undefined&&<div className={'desk-drop '+(place?'above':'below')}>{place?'置顶':'置底'}</div>}
 </div>
}
function Miniature({p}:{p:Panels}){
 return <i className="desk-mini" style={diagram(p,1560,850,true)} aria-hidden>{([...order(p),'T'] as const).map(k=>k!=='T'&&hidden(p,k)?null:<i key={k} style={{gridArea:k==='T'?'cut':k}} className={'desk-'+k}/>)}</i>
}
export function LayoutDialog(){
 const area=use('workspace'),b=useBook(),[p,D]=useState(b.current[area]),[name,N]=useState(''),[remove,R]=useState(''),[mode,M]=useState(area)
 const [all,A]=useState(false)
 const holder=useRef(document.querySelector<HTMLElement>('main.editor')),size=useResize(holder,true)
 const w=size.w||innerWidth-12,h=size.h||innerHeight-50,g=geometry(p,w,h),limits=bounds(p,w,h)
 const preset=name.trim(),existing=b.saved.some(v=>v.name===preset)
 function update(value:Partial<Panels>){D(panels({...p,...value}));R('')}
 function select(x:Area,q=b.current[x],label=''){M(x);D(q);N(label);R('')}
 function apply(){
  if(all){
    commit({...b,current:{edit:panels(p),fx:panels(p),color:panels(p),mix:panels(p)}})
    if(mode!==area)selectWorkspace(mode)
  }else switchTo(mode,p)
  close()
 }
 function save(){
  if(!preset)return
  if(b.saved.length>=32&&!existing){toast('最多保存 32 份布局，请先删除不常用的布局',true);return}
  commit({...b,saved:[{name:preset,area:mode,panels:panels(p)},...b.saved.filter(x=>x.name!==preset)]})
  N('');R('')
  document.querySelector('.layout-presets')?.scrollTo(0,0)
 }
 function field(k:Handle,label:string){
  const off=k!=='T'&&hidden(p,k),unit=k==='T'?h:w
  const min=k==='L'?limits.minL:k==='R'?limits.minR:limits.minT
  const max=k==='L'?Math.min(limits.maxL,limits.space-g.R):k==='R'?Math.min(limits.maxR,limits.space-g.L):limits.maxT
  return <label className="layout-range"><span className="rail-name">{label}</span><input type="range" aria-label={label} min={min} max={max} value={off?min:g[k]} disabled={off} onChange={e=>update(resizePanel(p,k,+e.target.value,w,h))}/><span>{off?'已收起':Math.round(g[k]/unit*100)+'%'}</span></label>
 }
 function toggle(k:'hideLeft'|'hideRight'|'flip'|'top',label:string){return <Switch checked={p[k]} onChange={v=>update({[k]:v})}>{label}</Switch>}
 return <Modal title="面板布局" wide="xl arrangement" heading={<Button icon={MonitorPlay} onClick={()=>popup('display')}>独立监看</Button>} footer={<>
  <Button icon={RotateCcw} onClick={()=>select(mode,factory)}>恢复默认布局</Button>
  <Switch checked={all} onChange={A}>同步到全部工作区</Switch><span className="grow"/>
  <Button onClick={close}>取消</Button><Button className="primary" icon={Check} onClick={apply}>{all?'应用到全部工作区':'应用到'+names[mode]}</Button>
 </>}>
  <div className="layout-grid">
   <section>
    <nav aria-label="选择工作区">{(['edit','fx','color','mix'] as const).map(x=><button aria-pressed={mode===x} key={x} onClick={()=>select(x)}>{names[x]}</button>)}</nav>
    <div className="desk-caption"><ArrowRightLeft size={14}/>拖动或依次点选两栏换位，拖动分隔线调尺寸</div>
    <Shape p={p} w={w} h={h} update={update} mix={mode==='mix'} key={mode+Number(p.hideLeft)+Number(p.hideRight)}/>
    <div className="layout-switches">
     {toggle('hideLeft','收起工具')}{toggle('hideRight','收起属性与助手')}{toggle('flip','左右互换')}{toggle('top','时间线置顶')}
    </div>
    <div className="layout-range dock-rail"><span>时间线范围</span><div className="seg">{rails.map(([k,label])=>{
      const actual=p.hideLeft&&p.hideRight?'none':p.rail==='both'?p.hideRight?'tools':p.hideLeft?'inspector':'both':p.rail==='tools'&&p.hideLeft||p.rail==='inspector'&&p.hideRight?'none':p.rail
      const active=k===actual
      const enabled=availableRail(p,k)
      return <button key={k} title={!enabled?'侧栏需展开并位于外侧':label} className={active?'selected':''} aria-pressed={enabled&&active} disabled={!enabled} onClick={()=>update({rail:k})}>{label}</button>
    })}</div></div>
    {field('L','工具宽度')}{field('R','属性宽度')}{field('T',mode==='mix'?'调音台高度':'时间线高度')}
   </section>
   <section>
    <h3>常用布局</h3>
    <div className="arrange-options">
     {choices.map(([label,q])=><button key={label} onClick={()=>select(mode,q)} aria-pressed={same(p,q)}><Miniature p={q}/>{label}</button>)}
    </div>
    <h3>我的布局 <small>{b.saved.length} / 32</small></h3>
    <div className="layout-save">
     <input aria-label="布局名称" type="text" value={name} placeholder="输入布局名称" maxLength={32} onChange={e=>N(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)save()}}/>
     <Button icon={Save} disabled={!preset} onClick={save}>{existing?'覆盖':'保存布局'}</Button>
    </div>
    <div className="layout-presets">
     {!b.saved.length&&<small>命名保存后，可从顶部布局箭头快速切换。<br/>也能在编辑器里按住 Alt 拖动面板顶部换位。</small>}
     {b.saved.map(x=><div key={x.name}>
      <button onClick={()=>select(x.area,x.panels,x.name)} aria-pressed={x.area===mode&&x.name===preset&&same(p,x.panels)} title={x.name}><Miniature p={x.panels}/><span className="ellipsis grow">{x.name}</span><small>{names[x.area]}</small></button>
      {remove===x.name?<><Button onClick={()=>R('')}>取消</Button><Button className="danger" onClick={()=>{commit({...b,saved:b.saved.filter(v=>v!==x)});R('');N('')}}>删除</Button></>:<Icon icon={Trash2} title={'删除布局 '+x.name} onClick={()=>R(x.name)} size={14}/>}
     </div>)}
    </div>
   </section>
  </div>
 </Modal>
}
