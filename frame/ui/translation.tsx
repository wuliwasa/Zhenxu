import React,{useState} from 'react'
import {Languages} from 'lucide-react'
import {type Lang,languages} from '../core/languages'
import {active} from '../core/model'
import {Modal,Select,Field,Tabs,Switch,Footer} from './common'
import {useProject,use,run,popup} from './store'
export function TranslationDialog(){
 const p=useProject(),s=active(p),sel=use('focus')
 const tracks=s.tracks.filter(t=>t.type==='text'&&t.clips.some(c=>c.caption&&!c.hidden&&!c.locked&&c.text?.trim())&&!t.locked)
 const [lane,L]=useState(tracks.find(t=>t.clips.some(c=>sel.includes(c.id)))?.id||tracks.find(t=>!t.hidden)?.id||tracks[0]?.id)
 const [to,T]=useState<Lang>('en'),[mode,M]=useState('dual'),[scope,C]=useState('all')
 const [first,F]=useState(false),[words,W]=useState(''),[busy,B]=useState(false)
 const t=tracks.find(t=>t.id===lane)
 const available=t?.clips.filter(c=>c.caption&&!c.locked&&!c.hidden&&c.text?.trim())||[]
 const selected=available.filter(c=>sel.includes(c.id))
 const rows=scope==='all'?available:selected
 const apply=async()=>{
   B(true)
   const id=await run<string>('translate',{project:p.id,revision:p.revision,track:lane,selected:scope==='all'?[]:rows.map(x=>x.id),plan:{to,dual:mode==='dual',targetFirst:first,glossary:words.trim()}})
   if(id)popup('tasks',{id})
   else B(false)
 }
 return <Modal title="本机翻译字幕" footer={<Footer busy={busy} disabled={!rows.length} onOK={apply} ok="翻译到新时间线" left={<small>{rows.length} 条 · 不上传</small>}/>}>
 {tracks.length?<div className="translation-stack" style={{display:'grid',gap:13}}>
  <Field label="来源字幕轨"><Select label="来源字幕轨" value={lane} items={tracks.map(t=>[t.id,t.name+(t.hidden?' · 已隐藏':'')])} onChange={v=>{L(v);C('all')}}/></Field>
  <Tabs value={scope} onChange={C} items={[[ 'all','整轨 '+available.length+' 条'],['selected','选中 '+selected.length+' 条']]}/>
  <Field label="翻译为"><Select label="目标语言" value={to} items={Object.entries(languages)} onChange={v=>T(v as Lang)}/></Field>
  <Tabs value={mode} onChange={M} items={[[ 'dual','双语上下排'],['single','只显示译文']]}/>
  {mode==='dual'&&<Switch checked={first} onChange={F}>译文在上，原文在下</Switch>}
  <Field label="术语表（可选）"><textarea rows={3} maxLength={2200} placeholder={'每行一个术语，例如\n林雨 = Lin Yu'} value={words} onChange={e=>W(e.target.value)}/></Field>
  <div className="row"><Languages size={18} color="var(--mint)"/><small>使用本机模型。跳过锁定和隐藏的片段，同样的文本和术语可复用本地记录。译后请核对人名、数字和语气。</small></div>
  {t?.hidden&&<small className="warn-note">翻译后的轨道会沿用原轨显示状态，请在时间线打开显示。</small>}
 </div>:<p className="subtle">请先生成、导入或解锁至少一条字幕。标题可在属性面板切换为字幕。</p>}
 </Modal>
}
