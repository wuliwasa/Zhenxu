import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Bold,Italic,Underline,Highlighter,Type,RotateCcw,Pause,Play,Timer,TextSelect} from 'lucide-react'
import {type Style,type Clip,type Track,active,atKey,clamp,findClip,tc} from '../core/model'
import {activeCue,type Cue,type RunMark,addMark,clipCues,evenCues,usualAccent,lightLabels,remapText} from '../core/typography'
import {Button,Modal,Footer,Select,Icon,Switch,NumberBox} from './common'
import {fontChoices} from '../core/fonts'
import {Slide} from './inspector'
import {clock} from './clock'
import {edit,close,useProject,toast} from './store'
import {drawText} from './compositor'
import './typography.css'
export function TypeDialog({id}:{id:string}){
 const p=useProject(),hit=findClip(active(p),id)
 return !hit||hit.c.type!=='text'?<Modal title="精修文字">请选择标题或字幕。</Modal>:<Typography key={id} src={hit.c} t={hit.track}/>
}
function Typography({src,t}:{src:Clip;t:Track}){
 const p=useProject(),s=active(p),[rev]=useState(p.revision)
 const [c,S]=useState(src),[which,X]=useState(0),[from,H]=useState(0),[to,T]=useState(0),[busy,V]=useState(false)
 const [all,A]=useState(false),[color,F]=useState('#ffb13b'),[bold,B]=useState(true),[italic,I]=useState(false),[under,U]=useState(false)
 const [frame,P]=useState(clamp(clock.frame-c.start,0,c.len-1)),[play,D]=useState(false)
 const el=useRef<HTMLTextAreaElement>(null),canvas=useRef<HTMLCanvasElement>(null)
 const st=c.style!,text=c.text||'',offset=c.typeTime?.offset||0
 const words=useMemo(()=>clipCues(c),[text,c.cues,c.len,c.typeTime])
 const lit=activeCue(c,frame)
 const selected=Math.min(words.length-1,which),cur=words[selected]
 const patch=(opts:Partial<Style>)=>S({...c,style:{...st,...opts}})
 const apply=async()=>{
   if(rev!==p.revision)return toast('工程已有修改，请重新打开。',true)
   V(true)
   const ops:any[]=[{op:'set',id:c.id,patch:{text:c.text,style:c.style,marks:c.marks,cues:c.cues}}]
   if(all)for(const x of t.clips)if(x.id!==src.id&&!x.locked)ops.push({op:'set',id:x.id,patch:{style:st}})
   if(await edit('精修文字与点亮时间',ops))close()
   V(false)
 }
 useEffect(()=>{
   const update=()=>{
   const el=canvas.current!,g=el.getContext('2d')!
   const w=el.width,h=el.height
   g.clearRect(0,0,w,h)
   const key=atKey(c,frame)
   drawText(g,{...c,x:.5,y:.5},w,h,{...key,x:st.align==='left'?.06:st.align==='right'?.94:.5,y:.5,scale:1,rotation:0,opacity:1},frame)
   }
   update()
   return clock.onPaint(update)
 },[c,frame,s.w,s.h])
 useEffect(()=>{
   if(!play)return
   let a=0
   const initial=frame>=c.len-1?0:frame,start=performance.now()
   const tick=(t:number)=>{
     const pos=initial+Math.floor((t-start)/1000*s.fps)
     P(clamp(pos,0,c.len-1))
     if(pos>=c.len-1)D(false)
     else a=requestAnimationFrame(tick)
   }
   a=requestAnimationFrame(tick)
   return ()=>cancelAnimationFrame(a)
 },[play,c.len,s.fps])
 const pick=(i:number)=>{
   const word=words[i]
   D(false);X(i);P(clamp(word.at-offset,0,c.len-1));H(word.from);T(word.to)
   el.current?.setSelectionRange(word.from,word.to)
 }
 const cue=(i:number,x:Partial<Cue>)=>{
    const list=words.slice()
    const before=list[i-1],after=list[i+1]
    const at=clamp(x.at??cur.at,Math.max(offset,before?.at??offset),Math.min(c.len+offset-1,after?.at??c.len+offset-1))
    list[i]={...cur,at,end:Math.max(at+1,x.end??cur.end)}
    if(before&&before.end>at&&at>before.at)list[i-1]={...before,end:at}
    S({...c,cues:list});D(false);P(clamp(at-offset,0,c.len-1))
 }
 const reset=(character:boolean)=>{S({...c,cues:evenCues(text,c.typeTime?.duration||c.len,character)});X(0)}
 const ink=(remove:boolean)=>{
   const marks=addMark(c.marks,from,to,remove?undefined:{fill:color,bold,italic,underline:under})
   S({...c,marks})
 }
 const has=to>from&&to<=text.length
 const current=cur&&cur.at>=offset&&cur.at<offset+c.len
 const w=1024,h=clamp(Math.round(w*s.h/s.w),236,1820)
 const cap=Math.min(1,s.w/s.h)
 return <Modal title="精修文字" wide="type-modal" heading={<small>{t.name} · {tc(c.start,s.fps)}</small>} footer={<Footer disabled={rev!==p.revision||!text.trim()||t.locked||src.locked} busy={busy} ok="应用文字" onOK={apply} left={<Switch checked={all} onChange={A}>字体与点亮样式同步到本轨未锁定文字</Switch>}/>}>
 <div className="type-grid">
 <section>
  <div className="type-example">
    <canvas ref={canvas} aria-label="文字样式预览" width={w} height={h} style={{width:Math.round(cap*100)+'%'}}/>
    <small>居中试排 · 仅预览文字</small>
  </div>
  <div className="row tight"><Icon title={play?'暂停预览':'播放文字'} icon={play?Pause:Play} size={16} onClick={()=>D(!play)}/><input aria-label="逐词预览帧" className="grow" type="range" min={0} max={c.len-1} value={frame} onChange={e=>{D(false);P(+e.target.value)}}/><span className="mono">{tc(c.start+frame,s.fps)}</span></div>
  <textarea ref={el} value={text} aria-label="精修文字内容" maxLength={6000} onSelect={e=>{H(e.currentTarget.selectionStart);T(e.currentTarget.selectionEnd)}} onChange={e=>{S({...c,...remapText(c,e.target.value)});X(0)}} rows={3} placeholder="输入文字并拖选要突出的部分"/>
  <div className="row tight">
    <input aria-label="重点文字颜色" type="color" value={color} onChange={e=>F(e.target.value)}/>
    <Icon icon={Bold} title="重点加粗" active={bold} onClick={()=>B(!bold)}/><Icon icon={Italic} active={italic} title="重点倾斜" onClick={()=>I(!italic)}/><Icon icon={Underline} active={under} title="重点下划线" onClick={()=>U(!under)}/>
    <Button className="smol sub" icon={Highlighter} disabled={!has} onClick={()=>ink(false)}>突出选字</Button>
    <Button className="smol" disabled={!has} onClick={()=>ink(true)}>清除选字样式</Button>
    <span className="grow"/><Icon title="清除全部重点" disabled={!c.marks?.length} icon={RotateCcw} onClick={()=>S({...c,marks:undefined})}/>
  </div>
  <div className="type-marks">{has?<span>选中 “{text.slice(from,to).slice(0,24)}”</span>:<small>拖选一段文字或点选右侧的词。</small>}
   {c.marks?.map(x=><button key={x.from} style={{color:x.fill,fontWeight:x.bold?700:400,fontStyle:x.italic?'italic':'normal',textDecoration:x.underline?'underline':'none'}} onClick={()=>{H(x.from);T(x.to);el.current?.focus();el.current?.setSelectionRange(x.from,x.to)}}>{text.slice(x.from,x.to).slice(0,24)}</button>)}
  </div>
 </section>
 <aside>
  <div className="row"><Type size={15}/><Select label="精修字体" className="grow" value={st.font} items={fontChoices(st.font)} onChange={font=>patch({font})}/><Icon title="斜体" icon={Italic} active={st.italic} onClick={()=>patch({italic:!st.italic})}/><Icon title="下划线" icon={Underline} active={st.underline} onClick={()=>patch({underline:!st.underline})}/></div>
  <Slide label="字距" v={st.spacing||0} scale={100} min={-15} max={80} unit="%" on={spacing=>patch({spacing})}/>
  {st.box?<small>清除底色后可以添加投影。</small>:<Slide label="投影" v={st.shade||0} scale={100} min={0} max={50} unit="%" on={shade=>patch({shade})}/>}
  <div className="row"><Timer size={15}/><b>跟读</b><Select label="点亮方式" className="grow" value={st.light||'none'} items={Object.entries(lightLabels)} onChange={v=>patch({light:v as Style['light']})}/><input type="color" aria-label="点亮颜色" value={st.accent||usualAccent} onChange={e=>patch({accent:e.target.value})}/></div>
  <div className="type-words scroll">
    {words.map((x,i)=><button key={i} title={tc(c.start+Math.max(0,x.at-offset),s.fps)} className={(i===selected?'sel ':'')+(x.at===lit?.at&&x.from===lit?.from?'lit':'')} disabled={x.end<=offset||x.at>=offset+c.len} onClick={()=>pick(i)}>{text.slice(x.from,x.to)}</button>)}
  </div>
  <div className="row tight"><small className="grow">{!c.cues?.length?'按词长估算':c.cues===src.cues?'已有时间点':'已重排'} · {words.length} 词</small>
    <button className="link" onClick={()=>reset(false)}>按词均分</button><button className="link" onClick={()=>reset(true)}>按字均分</button>
    <Icon title="还原原始时间点" icon={RotateCcw} size={14} disabled={text!==src.text} onClick={()=>{S({...c,cues:src.cues});X(0)}}/>
  </div>
  {cur&&<div className="row tight type-edit"><small>从</small><NumberBox label="点亮首帧" disabled={!current} value={cur.at-offset} min={0} max={c.len-1} onChange={at=>cue(selected,{at:Math.round(at)+offset})}/><small>到</small><NumberBox label="点亮尾帧" disabled={!current} value={cur.end-offset-1} min={Math.max(0,cur.at-offset)} max={c.len-1} onChange={end=>cue(selected,{end:Math.round(end)+offset+1})}/><small>帧</small>
    <Button className="smol" disabled={!current} onClick={()=>cue(selected,{at:frame+offset})}>从此帧</Button></div>}
  <small>按片段从 0 计帧。点亮颜色会暂时覆盖重点色。</small>
 </aside>
 </div>
 </Modal>
}
