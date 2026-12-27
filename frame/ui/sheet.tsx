import React,{useMemo,useRef,useState} from 'react'
import {type Clip,active,tc,clamp,end} from '../core/model'
import {type SheetRow,splitCaption,mergeCaption,sheetRows,batchSheet,sheetTiming} from '../core/sheet'
import {remapText} from '../core/typography'
import {Button,Field,Icon,Modal,Select,Footer,NumberBox} from './common'
import {useProject,use,close,edit,toast} from './store'
import {Search,ReplaceAll,Merge,Split,Lock,Undo2,Redo2,Trash2,ArrowRightLeft,ArrowDown,ArrowUp,Clock} from 'lucide-react'
import './sheet.css'
const H=42
export function CaptionSheet(){
 const p=useProject(),s=active(p),ids=use('focus')
 const list=s.tracks.filter(t=>t.type==='text'&&t.clips.some(c=>c.caption)&&!t.locked)
 const [lane,L]=useState(list.find(t=>t.clips.some(c=>ids.includes(c.id)))?.id||list[0]?.id)
 const track=list.find(t=>t.id===lane)
 const [revision]=useState(p.revision),[rows,R]=useState<SheetRow[]>(()=>track?sheetRows(track):[])
 const [id,I]=useState(rows.find(c=>ids.includes(c.id))?.id||rows[0]?.id)
 const [key,K]=useState(''),[replace,W]=useState(''),[shift,A]=useState(3),[top,T]=useState(0),[busy,B]=useState(false)
 const last=useRef<{rows:SheetRow[];id:string}[]>([]),ahead=useRef<{rows:SheetRow[];id:string}[]>([])
 const field=useRef<HTMLTextAreaElement>(null),box=useRef<HTMLDivElement>(null)
 const [note,N]=useState('可反复调整，点击「应用校对」一次写入。')
 const index=rows.findIndex(c=>c.id===id),c=rows[index]
 const filtered=useMemo(()=>rows.map((x,i)=>({x,i})).filter(r=>r.x.text?.includes(key)),[rows,key])
 const ix=filtered.findIndex(r=>r.x.id===id)
 const start=Math.max(0,Math.floor(top/H)-3),shown=filtered.slice(start,start+28)
 const overlaps=useMemo(()=>rows.reduce((n,c,i)=>n+(i&&end(rows[i-1])>c.start?1:0),0),[rows])
 const dirty=last.current.length>0,stale=revision!==p.revision
 const jump=(j:number)=>{
   const row=filtered[clamp(j,0,filtered.length-1)]
   if(!row)return
   I(row.x.id)
   const b=box.current
   if(b&&(j*H<b.scrollTop||(j+1)*H>b.scrollTop+b.clientHeight))b.scrollTop=Math.max(0,j*H-b.clientHeight*.36)
 }
 const revise=(next:SheetRow[],which=id,msg='仅修改草稿')=>{
   last.current.push({rows,id})
   if(last.current.length>45)last.current.shift()
   ahead.current=[]
   R(next);I(which);N(msg)
 }
 const safely=(fn:()=>void)=>{try{fn()}catch(e:any){toast(e?.message||'无法修改',true)}}
 const back=(undo=true)=>{
    const old=(undo?last:ahead).current.pop()
    if(!old)return
    ;(undo?ahead:last).current.push({rows,id})
    R(old.rows);I(old.id);N(undo?'已撤销上一次校对':'已恢复上一次校对')
 }
 const batch=(act:'shift'|'replace'|'overlap')=>safely(()=>{
   const {rows:next,skipped,changed}=batchSheet(rows,key,act,act==='shift'?shift:replace)
   const msg='匹配 '+filtered.length+' 条，修改 '+changed+' 条，跳过 '+skipped+' 条'
   if(changed)revise(next,id,msg);else N(msg)
   if(act==='replace')K('')
 })
 const commit=async()=>{
   if(stale)return toast('时间线已变化，请重新打开校对。',true)
   if(rows.some(x=>!x.text?.trim()&&!x.locked))return toast('请填写或移除空白字幕。',true)
   B(true)
   if(await edit('批量校对字幕',{op:'cueSheet',track:lane,rows}))close()
   B(false)
 }
 const change=(text:string)=>{
   const next=rows.slice()
   next[index]={...c,...remapText(c,text)}
   revise(next)
 }
 const timing=(a:number,n:number)=>safely(()=>revise(sheetTiming(rows,c.id,Math.round(a),Math.round(n))))
 const split=()=>safely(()=>{
    const r=splitCaption(rows,id,field.current?.selectionStart||0)
    revise(r.rows,r.next,'已在光标处断句，优先采用对应的词级时间。')
 })
 const combine=()=>safely(()=>revise(mergeCaption(rows,id),id,'合并相邻两行，沿用首行样式。'))
 const del=()=>{
   if(c.locked)return
   revise(rows.filter(x=>x!==c),rows[index+1]?.id||rows[index-1]?.id,'已从草稿移除，可撤销。')
 }
 return <Modal title="字幕校对" wide="sheet-modal" heading={!!track&&<><Select disabled={dirty} label="校对轨道" value={lane} items={list.map(t=>[t.id,t.name])} onChange={v=>{const r=sheetRows(list.find(t=>t.id===v)!);L(v);R(r);I(r[0]?.id);K('');ahead.current=[];if(box.current)box.current.scrollTop=0}}/><span className="grow"/><small>{rows.length} 条 · {overlaps} 处重叠</small><Icon title="撤销校对" icon={Undo2} disabled={!last.current.length} onClick={()=>back()}/><Icon icon={Redo2} disabled={!ahead.current.length} title="重做校对" onClick={()=>back(false)}/></>}
 footer={<Footer disabled={!track||!dirty||stale||!rows.length} busy={busy} ok="应用校对" onOK={commit} left={<small>{stale?'时间线已改变，请重新打开。':note}</small>}/>}>
 {track?<div className="sheet-grid">
  <div className="sheet-tools row">
   <div className="search grow"><Search size={14}/><input aria-label="查找字幕" maxLength={500} placeholder="查找原文" value={key} onChange={e=>{K(e.target.value);if(box.current)box.current.scrollTop=0}}/></div>
   <small>匹配 {filtered.length}</small>
   <input type="text" aria-label="替换为" placeholder="替换为" maxLength={500} value={replace} onChange={e=>W(e.target.value)}/>
   <Button icon={ReplaceAll} disabled={!key||!filtered.length} onClick={()=>batch('replace')}>替换匹配行</Button>
   <span className="vline"/>
   <NumberBox label="偏移帧数" value={shift} onChange={v=>A(Math.round(v))} unit="帧" min={-200000} max={200000}/>
   <Button icon={ArrowRightLeft} disabled={!filtered.length||!shift} onClick={()=>batch('shift')}>偏移匹配行</Button>
   <Button disabled={!overlaps} onClick={()=>batch('overlap')}>收短重叠行</Button>
  </div>
  <div className="sheet-index"><div className="sheet-label"><span>序号</span><span>入点</span><span>时长</span><span>台词</span></div>
    <div ref={box} className="sheet-rows scroll" onScroll={e=>T(e.currentTarget.scrollTop)}>
    <div style={{height:filtered.length*H,position:'relative'}}>
    {shown.map(({x,i},j)=><button key={x.id} className={(id===x.id?'current ':'')+(!x.text?.trim()||i&&end(rows[i-1])>x.start?'warning':'')} onClick={()=>I(x.id)} style={{top:(start+j)*H,height:H}}><span>{x.locked?<Lock size={12}/>:i+1}</span><time>{tc(x.start,s.fps)}</time><span>{x.len} f</span><span>{x.text?.replaceAll('\n',' / ')||'空白字幕'}</span></button>)}
    </div>
    {!filtered.length&&<p>没有匹配行</p>}
    </div>
  </div>
  <aside>{c&&<>
    <div className="row"><b className="grow">第 {index+1} 条{c.locked?' · 已锁定':''}</b><Icon title="上一条" icon={ArrowUp} onClick={()=>jump(ix-1)} disabled={ix<=0}/><Icon title="下一条" icon={ArrowDown} onClick={()=>jump(ix+1)} disabled={ix+1>=filtered.length}/></div>
    <div className="row"><Clock size={14}/><span className="mono">{tc(c.start,s.fps)}　–　{tc(end(c),s.fps)}</span></div>
    <textarea key={id} disabled={c.locked} aria-label="校对当前行" ref={field} rows={5} maxLength={6000} value={c.text} onChange={e=>change(e.target.value)}/>
    <div className="row"><Field label="首帧"><NumberBox label="字幕首帧" min={0} max={1e8} disabled={c.locked} value={c.start} onChange={v=>timing(v,c.len)}/></Field><Field label="持续帧数"><NumberBox label="字幕持续帧数" min={1} max={1e7} value={c.len} disabled={c.locked} onChange={v=>timing(c.start,v)}/></Field></div>
    <div className="row"><Button className="smol grow" icon={Split} disabled={c.locked} onClick={split}>光标断句</Button><Button className="smol grow" icon={Merge} disabled={!!c.locked||!rows[index+1]||rows[index+1].locked} onClick={combine}>合并下一条</Button><Icon title="移除当前行" icon={Trash2} disabled={!!c.locked||rows.length<=1} onClick={del}/></div>
    <small>上方批量操作仅影响筛选出的未锁定字幕，留空查找框可选整轨。偏移为负数时提前。</small>
  </>}</aside>
 </div>:<small>请先识别或导入字幕。如有锁定的字幕轨，请先解锁。</small>}
 </Modal>
}
