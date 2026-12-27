import React,{useState,useRef,useMemo,useEffect,useDeferredValue} from 'react'
import {Plus,Check,ChevronDown,CheckCheck} from 'lucide-react'
import {captionLooks,titleCards,anchors,cardClip,subtitlePatch} from '../core/title-templates'
import {type Clip,atKey,makeClip,findClip,lengthOf} from '../core/model'
import {titlePoster,usesOutlines} from '../core/kinetic'
import {Button,NumberBox,Select} from './common'
import {clock} from './clock'
import {use,useProject,useSeq,edit,toast,getS,gotoFrame} from './store'
import {drawText} from './compositor'
import {primeLetters} from './letter-cache'
import './title-browser.css'

const modes=['文字列表','名字卡','场景标题','字幕样式'] as const
type Mode=typeof modes[number]
function speakers(s:string){
 const list=new Set<string>()
 for(const line of s.split('\n')){
   const m=/^[\s*【《「]*([\u3400-\u9fff·]{2,8})(?:[】》」：:\s（(])/.exec(line)
   if(m&&!/^(出场人物|人物|地点|场景|画面|旁白|音效|角色|镜头|字幕|日内|日外|时间|夜内|夜外|对白|动作|特效|道具|环境|剧情)$/.test(m[1])&&/[：:]/.test(line))list.add(m[1])
 }
 return [...list].slice(0,40)
}

export function TitleBrowser({children}:{children:React.ReactNode}){
 const [mode,M]=useState<Mode>('文字列表')
 return <div className="panel-stack title-browser">
   <div className="title-tabs">{modes.map(t=><button key={t} aria-pressed={t===mode} onClick={()=>M(t)}>{t}</button>)}</div>
   {mode==='文字列表'?children:<Designs mode={mode} key={mode}/>}
 </div>
}
const preview=React.memo(function Tile({clip}:{clip:Clip}){
 const canvas=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
   const el=canvas.current!,g=el.getContext('2d')!
   const w=el.width,h=el.height,k=atKey(clip,0),poster=Math.round(clip.len*.45)
   let raf=0,start=0,frame=poster,off:(()=>void)|undefined
   const paint=(f:number)=>{
     g.clearRect(0,0,w,h)
     drawText(g,clip,w,h,k,f)
     if(off&&primeLetters(clip,w,h)){off();off=undefined}
   }
   const tick=(now:number)=>{
     if(clock.playing||!el.isConnected)return
     const f=Math.floor((now-start)*.03)%clip.len
     if(frame!==f){paint(frame=f)}
     raf=requestAnimationFrame(tick)
   }
   const hover=()=>{
     if(clock.playing||matchMedia('(prefers-reduced-motion: reduce)').matches)return
     start=performance.now();cancelAnimationFrame(raf);raf=requestAnimationFrame(tick)
   }
   const leave=()=>{cancelAnimationFrame(raf);paint(frame=poster)}
   if(usesOutlines(clip)&&!primeLetters(clip,w,h))off=clock.onPaint(()=>paint(frame))
   paint(frame)
   const parent=el.parentElement!
   parent.addEventListener('pointerenter',hover)
   parent.addEventListener('pointerleave',leave)
   return ()=>{off?.();cancelAnimationFrame(raf);parent.removeEventListener('pointerenter',hover);parent.removeEventListener('pointerleave',leave)}
 },[clip])
 return <canvas ref={canvas} width={360} height={164}/>
})
const Preview=preview
function Designs({mode}:{mode:Mode}){
 const sub=mode==='字幕样式',person=mode==='名字卡'
 const {brief}=useProject(),s=useSeq(),focus=use('focus')
 const names=useMemo(()=>speakers(brief||''),[brief])
 const [name,N]=useState(''),[role,R]=useState(''),[anchor,A]=useState('auto'),[seconds,D]=useState(2.6),[custom,C]=useState(false)
 const [kind,K]=useState(sub?'dialogue':person?'court':'map'),[busy,B]=useState(false),[range,T]=useState('auto')
 const deferredName=useDeferredValue(name.trim()),deferredRole=useDeferredValue(role.trim())
 const choices=useMemo(()=>{
   if(sub)return captionLooks.map(q=>{
     const c=makeClip(undefined,0,30,{caption:true,text:'等风来，向前走',len:65})
     Object.assign(c,subtitlePatch(q.id,c,30))
     c.style!.size=.216;c.y=.51
     return {id:q.id,title:q.name,clip:c}
   })
   return titleCards.filter(t=>(t.family==='名字卡')===person).map(q=>{
     const c=cardClip({fps:30},{kind:q.id,text:deferredName||q.sample,detail:deferredName?deferredRole:deferredRole||q.detail,start:0,anchor:'center'})
     c.style!.size=.289
     c.x=.5;c.y=.5
     return {id:q.id,title:q.name,clip:c}
   })
 },[sub,person,deferredName,deferredRole])
 const target=titleCards.find(t=>t.id===kind)
 const all=useMemo(()=>s.tracks.flatMap(t=>t.type==='text'&&!t.locked&&!t.hidden?t.clips.filter(c=>c.caption&&!c.hidden&&!c.locked):[]),[s.tracks])
 const picked=useMemo(()=>{const selected=new Set(focus);return all.filter(c=>selected.has(c.id))},[all,focus])
 const chosen=range==='all'?all:range==='selection'?picked:picked.length?picked:all
 const input=useRef<HTMLInputElement>(null)
 const insert=async(id:string)=>{
   if(busy)return
   if(!sub&&!name.trim()){input.current?.focus();toast(person?'请先填写人名':'请先填写主标题');return}
   if(sub&&!chosen.length){toast('请先选择可修改的对白字幕');return}
   clock.stop();B(true)
   try{
     if(sub){
       const first=chosen[0]
       const ok=await edit('应用字幕样式 · '+captionLooks.find(t=>t.id===id)?.name,{op:'captionStyle',kind:id,ids:chosen.map(c=>c.id)})
       if(ok){
         const at=chosen.find(c=>clock.frame>=c.start&&clock.frame<c.start+c.len)||first
         gotoFrame(titlePoster(findClip(getS(),at.id)?.c||at))
         toast('已更新 '+chosen.length+' 条对白字幕')
       }
       return
     }
     const item=titleCards.find(t=>t.id===id)!
     const cmd={op:'card',kind:id,text:name.trim(),detail:role.trim(),start:clock.frame,seconds:custom?seconds:item.seconds,anchor:anchor==='auto'?item.anchor:anchor}
     const r=await edit('添加'+item.family+' · '+cmd.text,cmd,true)
     if(!r?.ids.length)return
     const c=findClip(getS(),r.ids[0])?.c
     if(c){gotoFrame(titlePoster(c),[c.id],true);toast(item.family+'已添加到独立文字轨')}
   }finally{B(false)}
 }
 return <div className="panel-stack design-space">
  {sub?<div className="design-tools"><Select label="应用字幕范围" value={range} onChange={T} items={[[ 'auto',picked.length?'选中字幕 · '+picked.length:'可编辑字幕 · '+all.length],['selection','只改所选 · '+picked.length],['all','全片可编辑字幕 · '+all.length]]}/></div>:
  <div className="design-tools">
    <div className="design-inputs">
     <input aria-label={person?'人物姓名':'主标题'} ref={input} type="text" autoComplete="off" maxLength={60} value={name} onChange={e=>N(e.target.value)} placeholder={person?'输入人名':'输入主标题'}/>
     <input aria-label={person?'人物身份':'副标题'} type="text" autoComplete="off" maxLength={90} value={role} onChange={e=>R(e.target.value)} placeholder={person?'身份或职务（可选）':'副标题（可选）'}/>
    </div>
    {person&&!!names.length&&<div className="cast-picks"><small>剧本</small>{names.slice(0,5).map(n=><button key={n} onClick={()=>N(n)}>{n}</button>)}{names.length>5&&<Select value="" label="更多剧本名字" items={[[ '', '更多'],...names]} onChange={n=>n&&N(n)}/>}</div>}
    <details><summary><ChevronDown size={13}/>{(anchors as Record<string,string>)[anchor]||anchors[target!.anchor]} · {custom?seconds:target!.seconds} 秒</summary>
      <div className="design-parameters"><Select label="文字位置" value={anchor} items={[[ 'auto','预设位置'],...Object.entries(anchors)]} onChange={A}/>
      <NumberBox min={.25} max={60} label="文字时长" unit="秒" step={.1} value={custom?seconds:target!.seconds} onChange={v=>{D(v);C(true)}}/>
      <button className="link" onClick={()=>{A('auto');C(false)}}>重置</button></div>
    </details>
  </div>}
  <div className="scroll design-scroll">
   <div className="design-grid">{choices.map(t=><button key={t.id} className="design-tile" data-look={t.id} type="button" aria-label={t.title} title={t.title+' · 悬停预览，双击应用'} aria-pressed={t.id===kind} onClick={()=>K(t.id)} onDoubleClick={()=>insert(t.id)}>
       <Preview clip={t.clip}/><span>{t.title}{t.id===kind&&<Check size={12}/>}</span>
   </button>)}</div>
  </div>
  <div className="design-foot">
   <Button className="sub full" icon={sub?CheckCheck:Plus} size={14} disabled={busy||sub&&chosen.length===0} onClick={()=>insert(kind)}>{sub?chosen.length?'应用到 '+chosen.length+' 条字幕':'暂无可编辑的对白字幕':(person?'插入名字卡':'插入'+target!.family)+(lengthOf(s)?' · 播放头':'')}</Button>
  </div>
 </div>
}
