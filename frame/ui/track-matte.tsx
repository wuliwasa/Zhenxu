import React,{useState} from 'react'
import {Layers2,Clapperboard,FlipHorizontal2,Ellipsis,Check,Link2Off,ArrowDownToLine} from 'lucide-react'
import {type Track,type MatteMode,matteModes,end,tc} from '../core/model'
import {useSeq,edit,close,popup,useProject} from './store'
import {Modal,Footer,Field,Button,Select,Switch,Empty} from './common'
export function MatteControl({t}:{t:Track}){
 const s=useSeq(),src=s.tracks.find(x=>x.id===t.matte?.source)
 return <div className="prop"><span>轨道遮罩</span><div><Button className="smol grow" disabled={t.locked} onClick={()=>popup('trackMatte',{id:t.id})} title={src?.name||'选择画面或文字作为遮罩'}>{t.matte?matteModes[t.matte.mode]:'设置遮罩'}</Button></div></div>
}
export function TrackMatteDialog({id}:{id:string}){
 const s=useSeq(),t=s.tracks.find(x=>x.id===id)
 if(!t||t.type!=='video')return <Modal title="轨道遮罩">所选画面轨已经移除。</Modal>
 return <Setup t={t}/>
}
function Setup({t}:{t:Track}){
 const s=useSeq(),targets=s.tracks.filter(x=>x.type!=='audio'&&x!==t&&x.clips.length&&!x.matte&&!x.clips.some(c=>c.adjustment))
 const i=s.tracks.indexOf(t)
 const [src,S]=useState(t.matte?.source||targets.findLast(x=>s.tracks.indexOf(x)<i)?.id||targets[0]?.id||'')
 const [mode,M]=useState<MatteMode>(t.matte?.mode||'alpha')
 const source=targets.find(x=>x.id===src),[hide,H]=useState(true),[saving,P]=useState(false)
 const readers=s.tracks.filter(x=>x.matte?.source===t.id)
 const commit=async(clear=false)=>{
    P(true)
    const r=await edit(clear?'解除轨道遮罩':'关联轨道遮罩',{op:'trackMatte',id:t.id,source:clear?undefined:src,mode,hide:hide&&!source?.locked})
    if(r)close()
    P(false)
 }
 const available=source&&source.clips.some(c=>!c.hidden&&t.clips.some(d=>d.start<end(c)&&end(d)>c.start))
 return <Modal title="轨道遮罩" wide="medium" footer={<Footer ok="应用遮罩" disabled={!source||t.locked||readers.length>0} onOK={()=>commit()} busy={saving} left={t.matte?<Button icon={Link2Off} onClick={()=>commit(true)}>解除遮罩</Button>:undefined}/>}>
  {readers.length?<Empty title="此轨道正在提供遮罩" icon={Layers2}>已用于「{readers.map(t=>t.name).join('、')}」，请先解除或合成为复合片段。</Empty>:!targets.length?<Empty icon={Layers2} title="先添加一条遮罩来源">添加另一条图形、文字或画面轨。可使用透明图，也可以根据画面亮度提取可见区域。</Empty>:
   <div className="form">
    <Field label="遮罩来源"><Select label="遮罩来源" value={src} items={targets.map(x=>[x.id,(s.tracks.indexOf(x)+1)+' · '+x.name+' / '+(x.type==='text'?'文字':'画面')])} onChange={S}/></Field>
    <div className="row"><span style={{color:'var(--mint)'}}><ArrowDownToLine size={14}/></span><span>控制「{t.name}」整条轨道的可见区域</span></div>
    <div className="matte-options">{(Object.keys(matteModes) as MatteMode[]).map(k=><button key={k} aria-pressed={mode===k} className={mode===k?'on':''} onClick={()=>M(k)}>
      <div className={'matte-dot '+k}><i/></div><span>{matteModes[k]}</span>{mode===k&&<Check size={14}/>}
    </button>)}</div>
    <small>{mode.startsWith('alpha')?'按来源的不透明度显示画面。':'按来源的亮度和透明度共同控制画面。'}{mode.endsWith('Inv')?'未覆盖区域保留。':'未覆盖区域隐藏。'}遮罩随来源的动画实时变化。</small>
    {!!source&&<Switch checked={!!source.hidden||hide&&!source.locked} disabled={source.hidden||source.locked} onChange={H}>隐藏来源轨画面，保留声音与遮罩</Switch>}
    <p className="hint">只隐藏来源轨仍可产生遮罩。要排除单独的片段，请隐藏该片段。解除关联后可在轨道左侧恢复显示。</p>
    {!available&&<small style={{color:'var(--warn)'}}>两个轨道没有共同画面，检查片段位置和可见状态。</small>}
   </div>}
 </Modal>
}
