
import React,{useRef,useState,useEffect,memo} from 'react'
import {enterSeries} from './ai-mode'
import {AgentPicker} from './agent-choice'
import {agentName} from '../core/agent-transfer'
import {running} from './store'
import {WandSparkles,ArrowUpRight,History,Plus,Settings2,Film,FilmIcon,FolderOpen,Folder,Search,ArrowDownWideNarrow,List,LayoutGrid,Monitor,FileVideo,ShieldCheck,MoreHorizontal,ChevronDown,FilePlus2,Layers,Keyboard,Clock3,Clapperboard,PackageOpen,Combine,PenLine} from 'lucide-react'
import {fpsText,clockTime,active,type Recent,type Sequence,ratioSizes,fpsOptions,clamp} from '../core/model'
import {use,set,run,watch,state,toast,fail,call,close,menu,popup,dropFiles,when,edit,getP,getS,version} from './store'
import {Select,Text,Modal,Footer,PanelTitle,Field,Button,Icon,FolderPick,Logo,Tabs,NumberBox,Empty,actions} from './common'
/** Original layered landscape. Generated once per scale and blitted, no animation loop at rest. */
const Landscape=memo(function Landscape(){
 const ref=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
  const c=ref.current!,g=c.getContext('2d',{alpha:false})!
  const W=1000,H=330
  g.scale(c.width/W,c.height/H)
  let k=13899
  const rand=()=>((k=Math.imul(k,1664525)+1013904223|0)>>>0)/4294967296
  const grad=g.createLinearGradient(0,0,0,205)
  ;[[0,'#174652'],[.3,'#39767a'],[.72,'#97c3b0'],[1,'#f7c388']].forEach(([pos,col])=>grad.addColorStop(Number(pos),String(col)))
  g.fillStyle=grad;g.fillRect(0,0,W,H)
  const sunX=664,sunY=127
  const sun=g.createRadialGradient(sunX,sunY,22,sunX,sunY,152)
  sun.addColorStop(0,'#ffdfaa98');sun.addColorStop(1,'#ffd38d00')
  g.fillStyle=sun;g.fillRect(0,0,W,H)
  g.fillStyle='#ffedc0';g.beginPath();g.arc(sunX,sunY,29,0,Math.PI*2);g.fill()
  for(let i=0;i<240;i++){
    const y=43+rand()*145,x=rand()*W,w=rand()*160
    g.fillStyle='rgba(255,237,195,'+rand()*.09+')';g.beginPath();g.ellipse(x,y,w,.2+rand()*.93,-.015,0,Math.PI*2);g.fill()
  }
  for(let i=0;i<10;i++){
    const x=715+rand()*114,y=57+rand()*41+i*1.8,w=rand()*4+1.8
    g.beginPath();g.moveTo(x-w,y);g.quadraticCurveTo(x-.6,y-.4,x,y+2);g.quadraticCurveTo(x+.3,y,x+w,y-.7);g.strokeStyle='#173f47';g.lineWidth=.85;g.stroke()
  }
  const line=(start:number,height:number,amplitude:number,phase:number,skew:number,col:string,trees=0)=>{
    const y=(x:number)=>height+Math.sin(.014*x+phase)*amplitude+Math.sin(.043*x+phase)*amplitude*.29+Math.cos(.066*x+phase*.3)*5+Math.sin(.111*x+phase)*2+Math.sin(.47*x)*.7+skew*(x-650)
    g.fillStyle=col;g.beginPath();g.moveTo(start,H)
    for(let x=start;x<=W+1;x++)g.lineTo(x,y(x)+rand()*2.6)
    g.lineTo(W,H);g.closePath();g.fill()
    if(trees){
      for(let x=start;x<=W+1;x+=.8+rand()*1.1){
        const h=rand()*trees*(.25+Math.abs(x-680)/350),b=y(x)+2
        g.beginPath();g.moveTo(x-h*.15,b);g.lineTo(x,b-h);g.lineTo(x+h*.14,b+1);g.fill()
      }
    }
  }
  line(0,144,20,1.2,-.042,'#648f85')
  line(0,153,29,3.5,.035,'#467979')
  line(0,177,24,-2,-.156,'#366869',3)
  line(0,200,23,5,.024,'#23565c',6)
  const water=g.createLinearGradient(0,205,0,H)
  water.addColorStop(0,'#8db6a6');water.addColorStop(1,'#396968');g.fillStyle=water;g.fillRect(0,208,W,H)
  for(let i=0;i<2300;i++){
    const y=208+rand()*122,x=rand()*W
    g.fillStyle=Math.abs(x-sunX)<rand()*(13+(y-205)*.65)?'rgba(255,222,156,.64)':rand()>.5?'rgba(209,237,210,.21)':'rgba(7,38,41,.18)'
    g.fillRect(x,y,rand()*(2+(y-205)*.24),rand()*1.2)
  }
  line(0,256,20,-2.8,.33,'#173e45',9)
  line(0,296,26,-2.8,-.39,'#12373b',19)
  line(0,350,21,4.5,.6,'#0b2428',30)
  line(0,442,15,4.5,-.61,'#092025',32)
  const shade=g.createLinearGradient(0,0,620,0);shade.addColorStop(0,'#112424');shade.addColorStop(.23,'#112424f8');shade.addColorStop(1,'#11242400');g.fillStyle=shade;g.fillRect(0,0,W,H)
  const shade2=g.createLinearGradient(0,222,0,H);shade2.addColorStop(0,'#0a151700');shade2.addColorStop(1,'#0a161794');g.fillStyle=shade2;g.fillRect(0,230,W,H)
  for(let i=0;i<19000;i++){g.fillStyle=rand()>.54?'#e3f6e811':'#01151517';g.fillRect(Math.floor(rand()*W),Math.floor(rand()*H),.7,.7)}
 },[])
 return <canvas aria-hidden="true" className="home-art" width="2000" height="660" ref={ref}/>
})
function recentOps(r:Recent){
 return [{label:'打开工程',run:()=>run('open',{path:r.path})},{label:'在文件夹中显示',run:()=>run('reveal',{file:r.path})},{label:'从最近列表移除',danger:true,sep:true,run:async()=>{const recents=await run('recent-remove',r.path);if(recents)set({recents})}}]
}
export function Home(){
 const recents=use('recents'),prefs=use('prefs')
 const [q,setQ]=useState(''),[list,setList]=useState(false),[sort,setSort]=useState('time')
 const [study,D]=useState(false),[selecting,S]=useState(false)
 const client=use('agentClient'),series=use('tasks').find(t=>t.kind==='series'&&running(t))
 const beginCut=async()=>{
   if(selecting||series)return
   S(true);set({focusOnOpen:true})
   try{if(!await call('begin-cut'))set({focusOnOpen:false})}
   catch(e){set({focusOnOpen:false});fail(e)}
   finally{S(false)}
 }
 const begin=async(trace=false)=>{
   if(study)return
   D(true)
   try{
     const opened=await run('study',{trace})
     if(trace&&opened?.pick){
       const show=()=>{if(state.snap?.project.id===opened.project)popup('journal',{id:opened.pick})}
       if(state.snap)show()
       else{
         const off=watch(()=>{if(state.snap){off();clearTimeout(limit);show()}})
         const limit=window.setTimeout(off,4000)
       }
     }else if(opened)toast('已创建《拾光》工程副本。按空格播放，切换时间线可以查看助手初剪。')
   }finally{D(false)}
 }
 const items=recents.filter(r=>!q||r.title.toLowerCase().includes(q.toLowerCase()))
 if(sort==='name')items.sort((a,b)=>a.title.localeCompare(b.title,'zh'))
 return <main className="home">
  <div className="home-scroll"><div className="home-wrap">
    <div className="hero">
      <Landscape/>
      <div className="hero-content">
        <h1>{series?'批量剪辑任务':client==='local'?'在本机剪视频':'让 Agent 剪视频'}</h1>
        <p>{series?'回到任务查看进度、复制要求或停止。':client==='local'?'选好素材，写下要求，由帧序在这台电脑上处理。':'选好素材，写下要求，再复制到 '+agentName(client)+' 聊天里发送。'}</p>
        {series?<Button className="primary" icon={History} onClick={enterSeries}>回到批量任务</Button>:<div className="hero-choices">
         <AgentPicker disabled={selecting}/>
         <Button className="primary" disabled={selecting} icon={Plus} size={18} onClick={beginCut}>选择素材</Button>
         <Button className="open" disabled={selecting} icon={Layers} size={16} onClick={enterSeries}>批量剪辑</Button>
        </div>}
      </div>
    </div>
    <div className="home-actions">
      <span>手动剪辑</span>
      <Button disabled={!!series||selecting} icon={Plus} onClick={()=>popup('create')}>新建工程</Button>
      <Button disabled={!!series||selecting} icon={FolderOpen} onClick={()=>run('open')}>打开工程</Button>
      <span className="grow"/>
      <button className="home-logbook" type="button" title="打开示例的独立副本，跟着实际操作看一遍" onClick={()=>begin(true)} disabled={study||!!series||selecting}><History size={15}/>看 Agent 怎么剪</button>
    </div>
    <div className="home-title"><h2>最近工程</h2>{!!recents.length&&<span className="count">{recents.length}</span>}<span className="grow"/>
      {!!recents.length&&<><div className="search"><Search size={15}/><input aria-label="搜索工程" placeholder="搜索工程" value={q} onChange={e=>setQ(e.target.value)}/></div>
      <Select value={sort} onChange={setSort} label="排序" items={[['time','最近打开'],['name','工程名称']]}/><div className="row tight"><Icon title="网格视图" icon={LayoutGrid} active={!list} onClick={()=>setList(false)}/><Icon title="列表视图" icon={List} active={list} onClick={()=>setList(true)}/></div></>}
      <Icon title="打开工程目录" icon={FolderOpen} onClick={()=>run('folder',{type:'base'})}/>
    </div>
    {!items.length?recents.length?<Empty icon={Search} title="未找到匹配的工程" action={<Button onClick={()=>setQ('')}>清除筛选</Button>}/>:<div className="first-drop">
      <div className="drop-emblem"><div/><div/><Clapperboard size={25} strokeWidth={1.5}/></div>
      <div><strong>也可以把素材拖到这里</strong><p>支持视频、图片、音频和文件夹，也可以拖入已有的 .zxproj 工程。</p></div>
      <button type="button" aria-label="打开示例" className="home-study" onClick={()=>begin()} disabled={study||!!series||selecting} title="创建《拾光》独立副本，含初剪与精剪两条时间线">
        <img src="study.jpg" alt="" width="104" height="59" decoding="async"/>
        <span><strong>{study?'正在准备…':'打开示例'} <ArrowUpRight size={14}/></strong><small>拾光 · 15 秒</small></span>
      </button>
    </div>:<div className={list?'recents list':'recents grid'}>{items.map(r=><article key={r.path} title={r.path} onContextMenu={e=>menu(e,recentOps(r))}>
      <button disabled={!!series||selecting} className="recent-main" onClick={()=>run('open',{path:r.path})}>
       <div className="cover"><Film size={24}/>{r.key&&<img loading="lazy" alt="" src={'zxmedia://recent/'+r.key+'/thumb'} onError={e=>e.currentTarget.hidden=true}/>}<span>{clockTime(r.len/r.fps)}</span></div>
       <div className="recent-text"><h3>{r.title}</h3><span>{r.w} × {r.h}　{fpsText(r.fps)} fps</span></div><div className="recent-date">{when(r.time)}</div>
      </button>
      <Icon icon={MoreHorizontal} title="工程操作" onClick={e=>actions(e,recentOps(r))}/>
    </article>)}</div>}
   </div></div>
   <footer className="home-foot"><ShieldCheck size={14}/> 本地工作区<span className="dotmark"/> <button onClick={()=>run('folder',{type:'base'})} title="打开工程目录">{prefs.directory}</button><span className="grow"/>{recents.length>0&&<><button title="创建《拾光》独立工程副本" onClick={()=>begin()} disabled={study}>{study?'正在准备…':'打开示例'}</button><span className="dotmark"/></>}<button title="使用手册  Shift F1" onClick={()=>popup('handbook')}>使用手册</button><span className="dotmark"/>{prefs.lite?<button title="管理本机模型" onClick={()=>popup('settings',{tab:'agent',pack:true})}>轻量版 · 可选模型 {Object.values(prefs.packs||{}).filter(Boolean).length}/5</button>:<><span>{prefs.modelReady?'视觉模型就绪':'视觉模型未就绪'}</span><span className="dotmark"/><span>{prefs.asrReady?'语音识别就绪':'语音识别未就绪'}</span></>}<span className="ver">v{prefs.version}</span></footer>
 </main>
}
export function Create({kind}:{kind:'create'|'sequence'|'newseq'}){
 const prefs=use('prefs')
 const s=kind==='create'?undefined:getS(),isNew=kind!=='sequence'
 const [w,W]=useState(s?.w||1920),[h,H]=useState(s?.h||1080),[fps,F]=useState(s?.fps||30)
 const [name,N]=useState(s?isNew?'时间线 '+(getP().sequences.length+1):s.name:'未命名工程')
 const [bg,B]=useState(s?.bg||'#000000')
 const [dir,D]=useState(prefs.directory),[busy,S]=useState(false)
 const ratio=Object.entries(ratioSizes).find(([_,[x,y]])=>Math.abs(x/y-w/h)<.002)?.[0]
 const submit=async(direct=false)=>{
  if(busy||!name.trim())return
  if(w%2||h%2){toast('宽度和高度需要是偶数',true);return}
  S(true)
  try{
   const spec={name:name.trim(),w,h,fps}
   if(!s){await call('create',{...spec,dir,direct});close()}
   else if(await edit(isNew?'新建时间线':'设置时间线',isNew?{op:'newSequence',...spec}:{op:'sequence',patch:{...spec,bg}}))close()
  }catch(e){fail(e)}finally{S(false)}
 }
 return <Modal title={kind==='create'?'新建工程':isNew?'新建时间线':'时间线设置'} wide="medium" footer={<Footer busy={busy} onOK={()=>submit()} disabled={!name.trim()} ok={isNew?'创建':'保存'}/>}>
  <div className="form" onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&(e.target as HTMLElement).matches('input[type=text]'))void submit()}}>
   <Field label={s?'时间线名称':'工程名称'}><input type="text" data-autofocus maxLength={90} value={name} onChange={e=>N(e.target.value)}/></Field>
   <div className="field"><span>画面比例</span>
    <div className="create-presets">{([['16:9','横屏'],['9:16','竖屏'],['1:1','方形']] as const).map(([key,label])=>{
      const [x,y]=ratioSizes[key]
      return <button key={key} aria-pressed={ratio===key} onClick={()=>{W(x);H(y)}}><i style={{height:y/Math.max(x,y)*18,width:x/Math.max(x,y)*18}}/>{label}<small>{key}</small></button>
    })}</div>
   </div>
   <details className="settings-fold create-more" open={!isNew}>
    <summary>更多比例和帧率 <span className="grow"/><small>{w} × {h} · {fpsText(fps)} fps</small></summary>
    <div className="form">
     <div className="row"><Field label="其他比例"><Select value={['16:9','9:16','1:1'].includes(ratio||'')?'':ratio||''} label="其他比例" items={[[ '', '自定义尺寸' ],...Object.keys(ratioSizes).slice(3)]} onChange={v=>{if(v){const [x,y]=ratioSizes[v];W(x);H(y)}}}/></Field></div>
   <div className="row wide-gap">
    <div className="field grow"><span>分辨率</span><div className="row"><NumberBox label="画面宽度" value={w} min={16} max={8192} step={2} digits={0} onChange={W}/><button className="swap" aria-label="交换宽高" title="交换宽高" onClick={()=>{W(h);H(w)}}>×</button><NumberBox label="画面高度" value={h} min={16} max={8192} step={2} digits={0} onChange={H}/></div></div>
    <Field label="帧率"><Select label="帧率" items={fpsOptions.map(v=>[v,fpsText(v)+' fps'])} value={fps} onChange={v=>F(+v)}/></Field>
    {s&&!isNew&&<Field label="背景"><input type="color" value={bg} onChange={e=>B(e.target.value)}/></Field>}
   </div>
    </div>
   </details>
   {!s&&<Field label="保存位置" tip="自动在此目录新建独立文件夹。所有剪辑都保留原始素材。"><FolderPick value={dir} onChange={D}/></Field>}
   {!s&&<details className="settings-fold"><summary>外部 Agent 长期授权（可选）</summary>
    <div className="form"><small className="create-scope">本机同一账户的连接程序可持续读取剧本和新增素材、编辑和导出，可能发往云端。可在连接设置撤销。</small>
    <Button className="soft direct-create" disabled={!name.trim()||busy} icon={ShieldCheck} onClick={()=>submit(true)}>创建并授权 Agent</Button></div>
   </details>}
   {s&&!isNew&&fps!==s.fps&&<p className="warn-note">更改帧率时，片段、标记和关键帧将按时间换算到新帧率。</p>}
  </div>
 </Modal>
}
