import React,{useState,useMemo} from 'react'
import {ScanFace,ArrowRight,Image,FileAudio,Film,RotateCcw,Plus,ChevronLeft,ChevronRight,RefreshCw} from 'lucide-react'
import {type Recipe,type Choices,type RecipeSlot,type PickMedia,type RecipeOptions,captureRecipe,wordSlots,userSlots,autoPick,inks,allowedSlot,statusRecipe} from '../core/templates'
import {active,type Asset,type Project,mediaBy,primaryInput,tc,stepSec} from '../core/model'
import {Icon,Button,Select,Modal,NumberBox,Switch,Field} from './common'
import {use,run,useProject,fail,url,call} from './store'
export type Panel='media'|'text'|'color'|'batch'
export type Many={slot:string;name:boolean;assets:string[]}
export const emptyMany=():Many=>({slot:'',name:true,assets:[]})
export const storage=<T=any>(action:string,data:any={})=>call<T>('template',{action,...data})
export function versions(d:Recipe,p:Project,x:Choices,m:Many){
 if(!m.slot)return [x]
 const slot=userSlots(d).find(v=>v.id===m.slot)!
 return m.assets.map(id=>{
    const a=mediaBy(p,id)!
    if(!a||!allowedSlot(slot,a))return
    const name=a.name.replace(/\.[^\.]{1,6}$/,'')
    const v={...x,picks:{...x.picks,[m.slot]:{...x.picks[m.slot],asset:id,pan:undefined}},name:(x.name||d.title)+' · '+name,text:{...x.text}}
    if(m.name)for(const c of wordSlots(d)){
       const t=v.text[c.id]??c.text!
       if(t.includes('{文件名}'))v.text[c.id]=t.replaceAll('{文件名}',()=>name)
    }
    return v
 }).filter(Boolean) as Choices[]
}
function Page({count,page,change}:{count:number;page:number;change:(i:number)=>void}){
 if(count<=1)return null
 return <div className="row"><Icon icon={ChevronLeft} title="上一页" disabled={page===0} onClick={()=>change(page-1)}/><small>第 {page+1} / {count} 页</small><Icon icon={ChevronRight} title="下一页" disabled={page+1>=count} onClick={()=>change(page+1)}/></div>
}
function Attach({d,slot,x,on,go,media,query}:{d:Recipe;slot:RecipeSlot;x:Choices;on:(x:Choices)=>void;go:(f:number)=>void;media:Asset[];query:string}){
 const info=use('info'),aId=x.picks[slot.id]?.asset||'',pick=x.picks[slot.id]||{asset:''},a=media.find(v=>v.id===aId)
 const cells=d.seq.tracks.flatMap(t=>t.clips.filter(v=>v.asset===slot.id)),c=cells.find(v=>v.type==='video')||cells[0]
 const showAt=()=>go(c.start+Math.floor(c.len*.35))
 const options=useMemo(()=>media.filter(a=>allowedSlot(slot,a)&&(a.id===aId||!query||[a.name,a.notes,a.tag].join('').toLowerCase().includes(query.toLowerCase()))),[slot,aId,query,media])
 const change=(patch:Partial<PickMedia>)=>on({...x,picks:{...x.picks,[slot.id]:{...pick,...patch}}})
 const pan=!!a&&slot.kind!=='audio'&&!!(slot.window||c.fit==='cover')&&!pick.fit
 const ratio=slot.window?slot.window[0]*d.seq.w/(slot.window[1]*d.seq.h):d.seq.w/d.seq.h
 const axis=pan&&a!.w/a!.h>ratio?'水平':'垂直'
 const Pic=slot.kind==='audio'?FileAudio:slot.kind==='image'?Image:Film
 return <div className={'tpl-box'+(!a?' vacant':'')}>
    <div className="row">
      <button className="tpl-thumb" onClick={showAt} title="在模板中定位">{a&&info[a.hash]?.thumb?<img src={url(a,'thumb')} alt=""/>:<Pic size={14}/>}</button>
      <div className="grow tpl-info"><button className="link ellipsis" onClick={showAt} title={'定位 '+slot.name}>{slot.name}</button>
        <small>{slot.audio?(slot.kind==='audio'?slot.role||'声音':'含原声'):'画面'} · {stepSec(slot.duration)} s{cells.length>1?' · '+cells.length+' 处':''}</small>
      </div>
      <small>{tc(c.start,d.seq.fps)}</small>
    </div>
    <Select label={'替换 '+slot.name} items={[[ '',options.length?'选择素材':'无匹配素材'],...options.map(v=>[v.id,v.name+(v.kind==='image'?'':' · '+stepSec(v.duration)+'s')] as [string,string])]} value={aId} onChange={id=>{change({asset:id,at:0,align:'head',pan:undefined});showAt()}}/>
    {a&&<>
      <div className="row tight">
        {a.kind!=='image'&&<Select label={'取段 '+slot.name} items={[[ 'head','从开头'],['center','取中间'],['tail','取结尾'],['custom','指定入点'],['stretch','变速填满']]} value={pick.align||'head'} onChange={value=>change({align:value as PickMedia['align']})}/>}
        {slot.kind!=='audio'&&!slot.window&&<Select label={'画幅 '+slot.name} items={[[ '','跟随模板'],['contain','适应'],['cover','铺满'],['stretch','拉伸']]} value={pick.fit||''} onChange={v=>change({fit:(v||undefined) as PickMedia['fit']})}/>}
        {a.audio&&<Switch checked={pick.mute} title={'关闭 '+slot.name+' 的声音'} onChange={mute=>change({mute})}>静音</Switch>}
      </div>
      {a.kind!=='image'&&pick.align==='custom'&&<div className="between"><small>素材入点</small><NumberBox digits={3} label={'入点 '+slot.name} min={0} max={Math.max(0,a.duration-.001)} unit="秒" step={.1} value={pick.at||0} onChange={at=>change({at,pan:undefined})}/></div>}
      {pan&&Math.abs(a.w/a.h/ratio-1)>.005&&<div className="row tight">
        <small>{axis}取景</small><input type="range" className="grow" aria-label={axis+'取景 '+slot.name} min="0" max="1000" step="1" value={Math.round((pick.pan??.5)*1000)} onChange={e=>change({pan:+e.target.value/1000})}/>
        <Icon icon={RotateCcw} title="回到中心" className="tiny" size={12} onClick={()=>change({pan:.5})}/>
      </div>}
    </>}
 </div>
}
type Editor={d:Recipe;x:Choices;on:(x:Choices)=>void;go:(f:number)=>void;many:Many;multi:(m:Many)=>void;panel:Panel;autoFace:()=>void}
export function TemplateFields({d,x,on,go,many,multi,panel,autoFace}:Editor){
 const p=useProject(),selection=use('assets')
 const [query,Q]=useState(''),[page,A]=useState(0),[pool,U]=useState(selection.length>0?'selected':'all'),[repeat,R]=useState(false),[derived,E]=useState(false)
 const slots=useMemo(()=>userSlots(d),[d]),words=useMemo(()=>wordSlots(d),[d])
 const colors=useMemo(()=>inks(d),[d])
 const selected=useMemo(()=>new Set(selection),[selection]),media=p.media
 const avail=useMemo(()=>media.filter(a=>pool==='selected'?selected.has(a.id):pool==='stars'?a.starred:primaryInput(a)),[media,selected,pool])
 const match=(ordered=false)=>on(autoPick(d,avail,x,{ordered,repeat}))
 const group=panel==='batch'&&many.slot?slots.find(v=>v.id===many.slot):undefined
 const batch=group?media.filter(a=>(derived||primaryInput(a))&&allowedSlot(group,a)&&(!query||[a.name,a.tag].join('').toLowerCase().includes(query.toLowerCase()))):[]
 const count=Math.ceil((panel==='media'?slots.length:panel==='text'?words.length:panel==='batch'?batch.length:colors.length)/(panel==='media'?8:20))
 const pager=<Page count={count} page={page} change={A}/>
 const photo=()=>run('import')
 if(panel==='media')return <>
   {!!slots.length?<><div className="row tight"><Select label="自动填充范围" value={pool} items={[['all','所有原片'],['selected','已选 · '+selection.length],['stars','收藏']]} onChange={U}/><Switch checked={repeat} onChange={R}>允许复用</Switch></div>
   <div className="row tight"><Button icon={RefreshCw} size={13} className="grow smol" title="按时长、标签、比例匹配，将替换当前选择" disabled={!avail.length} onClick={()=>match()}>重新匹配</Button><Button className="grow smol" disabled={!avail.length} onClick={()=>match(true)}>按顺序填</Button></div>
   <div className="row tight"><Button className="grow smol" onClick={photo} icon={Plus} size={14}>导入素材</Button><Button className="grow smol" icon={ScanFace} size={14} title="在本机为铺满的画面和画框定位清晰的人脸" onClick={autoFace} disabled={!!statusRecipe(d,x,p.media).errors.length||!slots.some(v=>v.kind!=='audio')}>人脸取景</Button></div>
   {media.length>12&&<input type="text" placeholder="筛选素材选项" value={query} onChange={e=>Q(e.target.value)}/>}
   {pager}
   {slots.slice(page*8,page*8+8).map(v=><Attach key={v.id} d={d} x={x} on={on} go={go} slot={v} media={media} query={query}/>)}
   <small>短素材会减速。请检查语速与取景。自动匹配只使用上方指定的素材范围。</small></>:<div className="tpl-hint">这套模板不需要原片。可在文字与配色中修改内容。</div>}
 </>
 if(panel==='text')return <>
   {pager}{!words.length&&<div className="tpl-hint">此模板没有文字图层。</div>}
   {words.slice(page*20,page*20+20).map(c=><div key={c.id} className="tpl-box">
      <div className="between"><button className="link" onClick={()=>go(Math.floor(c.start+c.len*.42))}>{c.name}</button><small>{tc(c.start,d.seq.fps)}</small></div>
      <textarea aria-label={'内容 '+c.name} rows={Math.min(5,Math.max(1,(x.text[c.id]??c.text??'').split('\n').length))} maxLength={6000} value={x.text[c.id]??c.text} onChange={e=>on({...x,text:{...x.text,[c.id]:e.target.value}})} onFocus={()=>go(Math.floor(c.start+c.len*.44))}/>
   </div>)}
   {words.length>0&&<button className="link" onClick={()=>on({...x,text:{}})}>恢复模板原文</button>}
 </>
 if(panel==='color')return <>
   <small>替换文字、色板、矢量和动效的相同颜色。原片和调色表保持原样。</small>
   {pager}
   {colors.slice(page*20,page*20+20).map(v=><div key={v} className="tpl-box"><div className="row tight">
     <i className="tpl-swatch" style={{background:v}}/><code>{v}</code><ArrowRight size={13}/>
     <input type="color" aria-label={'更换 '+v} value={x.colors[v]||v} onChange={e=>on({...x,colors:{...x.colors,[v]:e.target.value}})}/>
     <code className="grow">{x.colors[v]||v}</code>
     <Icon size={13} icon={RotateCcw} title={'恢复 '+v} onClick={()=>on({...x,colors:{...x.colors,[v]:v}})}/>
   </div></div>)}
   <button className="link" onClick={()=>on({...x,colors:{}})}>重置全部配色</button>
 </>
 return <>
   <small>固定其余内容，用一组素材逐一替换同一个位置。每份生成独立时间线，可在「批量导出」统一交付。</small>
   <Select label="多版替换位置" value={many.slot} items={[['','仅生成当前版本'],...slots.map(v=>[v.id,v.name] as [string,string])]} onChange={slot=>{multi({...many,slot,assets:[]});A(0)}}/>
   {group&&<>
    <Switch checked={many.name} onChange={name=>multi({...many,name})}>替换文字中的「{'{文件名}'}」</Switch>
    <Switch checked={derived} onChange={v=>{E(v);A(0)}}>显示项目图形和派生素材</Switch>
    <div className="between"><small>已选 {many.assets.length} / 50</small><button className="link" onClick={()=>multi({...many,assets:batch.slice(0,50).map(a=>a.id)})}>选前 50 项</button><button className="link" onClick={()=>multi({...many,assets:[]})}>清空</button></div>
    <input type="text" value={query} placeholder="筛选候选素材" onChange={e=>{Q(e.target.value);A(0)}}/>
    {pager}
    {batch.slice(page*20,page*20+20).map(a=><label className="row tpl-check" key={a.id}><input type="checkbox" checked={many.assets.includes(a.id)} disabled={!many.assets.includes(a.id)&&many.assets.length>=50} onChange={e=>multi({...many,assets:e.target.checked?[...many.assets,a.id]:many.assets.filter(id=>id!==a.id)})}/><span className="ellipsis grow" title={a.name}>{a.name}</span><small>{a.kind==='image'?'图片':stepSec(a.duration)+'s'}</small></label>)}
   </>}
 </>
}
export function RecordTemplate({finish,cancel}:{finish:(id:string)=>void;cancel:()=>void}){
 const p=useProject(),s=active(p)
 const [opts,O]=useState<RecipeOptions>({title:s.name+' 模板',captions:'drop',titles:true,group:false,description:''}),[busy,B]=useState(false)
 const [page,A]=useState(0)
 const values=(patch:Partial<RecipeOptions>)=>O({...opts,...patch})
 const {slots,notes,warning}=useMemo(()=>{
   try{
     const {d,notes}=captureRecipe(p,{...opts,title:opts.title||'未命名'})
     return {slots:userSlots(d),notes,warning:''}
   }catch(e){return {slots:[],notes:[],warning:(e as Error).message}}
 },[opts.group,opts.lut,opts.titles,opts.captions,p])
 const save=async()=>{
    B(true)
    try{
       const {item}=await storage('save',{project:p.id,revision:p.revision,options:opts})
       finish(item.id)
    }catch(e){fail(e)}finally{B(false)}
 }
 return <Modal title="将时间线存为模板" wide="large tpl-record" onCancel={cancel} footer={<><small className="grow">副本存入本机模板库，当前工程保持不变。</small><Button disabled={busy} onClick={cancel}>返回</Button><Button className="primary" disabled={busy||!opts.title.trim()||!!warning} onClick={save}>保存模板</Button></>}>
 <div className="tpl-record-layout">
  <div className="form">
   <Field label="模板名称"><input type="text" aria-label="模板名称" maxLength={90} value={opts.title} onChange={e=>values({title:e.target.value})}/></Field>
   <Field label="说明"><textarea aria-label="模板说明" rows={2} maxLength={360} placeholder="适用场合、替换规则或交付要求" value={opts.description} onChange={e=>values({description:e.target.value})}/></Field>
   <Field label="替换方式"><Select label="替换方式" items={[['clip','每个镜头单独换片'],['asset','同源片段一起替换']]} value={opts.group?'asset':'clip'} onChange={v=>{values({group:v==='asset',labels:[]});A(0)}}/></Field>
   <Field label="对白字幕"><Select label="对白字幕" items={[['drop','去除全部对白字幕'],['empty','保留样式并清空原文'],['keep','保留样式和原文']]} value={opts.captions!} onChange={v=>values({captions:v as RecipeOptions['captions']})}/></Field>
   <Switch checked={opts.titles} onChange={titles=>values({titles})}>保留标题原文</Switch>
   <Switch checked={opts.keepNames} onChange={keepNames=>values({keepNames})}>保留轨道和动效层名称</Switch>
   {!!p.luts&&Object.keys(p.luts).length>0&&<Switch checked={opts.lut} onChange={lut=>values({lut})}>嵌入使用的 LUT</Switch>}
  </div>
  <div className="tpl-col">
    <div className="between"><strong>素材位置 · {slots.length}</strong><Page count={Math.ceil(slots.length/10)} page={page} change={A}/></div>
    <small>模板包含剪辑、布局、图形和动效。移除媒体文件路径、批注、标记和原片检测轨迹。分享前请检查文字、名称和自定义图形。</small>
    {warning&&<div className="warn-note">{warning}</div>}
    {notes.map(n=><small className="amber" key={n}>{n}</small>)}
    <div className="tpl-col scroll">
    {slots.slice(page*10,page*10+10).map((v,i)=><div key={v.id} className="row">
      <input type="text" className="grow" aria-label={'位置 '+v.name} maxLength={100} value={opts.labels?.[i+page*10]??v.name} onChange={e=>{const labels=[...(opts.labels||[])];labels[i+page*10]=e.target.value;values({labels})}}/>
      <small>{stepSec(v.duration)} s</small>
    </div>)}
    </div>
  </div>
 </div>
 </Modal>
}
