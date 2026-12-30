import React,{useLayoutEffect,useRef} from 'react'
import {Check,Copy,MessageSquarePlus,Trash2,X} from 'lucide-react'
import {active,tc,lengthOf} from '../core/model'
import {remarkAt,visualNotes} from '../core/recut-scope'
import {clock} from './clock'
import {state,set,use,useProject,gotoFrame,getP,popup,toast} from './store'
import {Button} from './common'

export function markHere(index=-1,frame?:number){
 const p=getP(),s=active(p)
 if(!lengthOf(s))return
 clock.stop()
 const item=state.remarks?.list[index]??remarkAt(p,frame??clock.frame,frame==null?state.recutBand:undefined)
 if(state.writing&&state.writing.item.text.trim()&&state.writing.index!==index){
   toast('先记下正在编辑的意见',true);return
 }
 if(state.writing&&state.writing.item.text.trim()&&index<0)return
 gotoFrame(item.frame)
 set({right:'agent',writing:{project:p.id,sequence:s.id,revision:p.revision,index,item}})
}
export function Feedback({name,busy}:{name:string;busy:boolean}){
 const p=useProject(),s=active(p),draft=use('writing'),notes=use('remarks'),access=use('access')
 const list=notes?.list||[],field=useRef<HTMLInputElement>(null)
 const stale=[notes,draft].some(q=>q&&(q.revision!==p.revision||q.project!==p.id||q.sequence!==s.id))
 const videoIds=access.on?[]:visualNotes(p,list)
 const limited=access.on&&(!access.edit||!access.words)
 const at=draft?.item,index=draft?.index??-1
 useLayoutEffect(()=>{if(at){field.current?.focus();field.current?.scrollIntoView({block:'nearest'})}},[at?.frame,index])
 function save(text:string){
   if(!draft||!at||!text.trim()||stale)return
   const next=list.slice()
   next[index<0?next.length:index]={...at,text:text.trim()}
   next.sort((a,b)=>a.frame-b.frame)
   set({remarks:{project:p.id,sequence:s.id,revision:p.revision,list:next},writing:undefined,recutBand:undefined})
 }
 const back=()=>set({writing:undefined})
 const time=(f:number)=>tc(f,s.fps).replace(/^00:/,'')
 return <div className="ac-feedback">
   <div className="fb-head"><strong>只改标记处</strong>
    <span className="grow">{list.length?list.length+' 条 · ':''}保留原声和时长</span>
    {!draft&&list.length<32&&<button className="link" onClick={()=>markHere()}><MessageSquarePlus size={14}/>这里要改</button>}
   </div>
   {!!list.length&&<div className="fb-list">{list.map((m,i)=><div key={i}>
     <button disabled={!!draft||stale} title={m.text+' · 点击定位和修改'} onClick={()=>markHere(i)}>
      <time>{time(m.frame)}</time><span className="ellipsis">{m.text}</span></button>
     <button aria-label={'删除第 '+(i+1)+' 条意见'} disabled={!!draft} title="删除这条意见" onClick={()=>set({remarks:list.length>1?{...notes!,list:list.filter((_,k)=>k!==i)}:undefined})}><Trash2 size={13}/></button>
   </div>)}</div>}
   {stale?<div className="fb-head" role="alert">时间线已变，旧位置可能错位。<button onClick={()=>set({writing:undefined,remarks:undefined})}>清除旧标记</button></div>:
   at&&draft?<div className="fb-entry">
    <div className="fb-head"><time>{time(at.frame)}</time><span>范围 {time(at.from)} – {time(at.to)}</span>
     <button aria-label="取消这条意见" onClick={back}><X size={15}/></button></div>
    <div className="fb-head"><input ref={field} maxLength={240} aria-label="这里怎么改" placeholder="这里怎么改？回车记下" value={at.text}
      onKeyDown={e=>{e.stopPropagation();if(e.nativeEvent.isComposing)return
       if(e.key==='Enter'){e.preventDefault();save(at.text)}else if(e.key==='Escape')back()}}
      onChange={e=>set({writing:{...draft,item:{...at,text:e.currentTarget.value}}})}/>
     <Button icon={Check} className="primary" disabled={!at.text.trim()} onClick={()=>save(at.text)}>记下</Button></div>
     {!at.text&&<div className="ac-samples">{['挡脸，换画面','动作重复，换个细节','压低配乐'].map(t=><button key={t} onClick={()=>save(t)}>{t}</button>)}</div>}
   </div>:<>
    <div className="fb-head"><span>{limited?'当前连接缺少文字或编辑权限。':access.on?'粘贴到聊天，预览后再决定是否采用。':videoIds.length?'本次允许查看工程内 '+videoIds.length+' 份视频的画面和标记处的文字。客户端可能使用云端模型。':'仅交出标记范围内的片段信息和文字。客户端可能使用云端模型。'}</span>
    <Button icon={Copy} className="primary" disabled={busy||limited} onClick={()=>popup('recut',{notes,videoIds,seed:'按标记逐条修改，不改动其他位置。'})}>复制 {list.length} 处给 {name}</Button></div>
   </>}
 </div>
}
