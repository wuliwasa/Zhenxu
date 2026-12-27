import React,{useMemo,useState} from 'react'
import {useEffectTiles,useTilePreview} from './effect-tiles'
import {Search,X,Plus,BookMarked,Trash2,Check,Play,Layers,FolderHeart} from 'lucide-react'
import {type Project,type Clip,makeClip,mediaBy,uid,clamp} from '../core/model'
import {type Optic,bank,optical,freshEffect,renameClock,validOptics,opticalLimit} from '../core/optics'
import {opticSets,type OpticSet} from '../core/optic-presets'
import {shade} from './shader'
import {set,use,edit,toast,confirmIt,url,addAdjustment,gotoFrame} from './store'
import {clock} from './clock'
import {Tabs,Button,Icon} from './common'
import './optics.css'
const libraryKey='zhenxu.lenses.1'
const groups=['光线','动感','镜头','扭曲','风格','组合','我的']
const stock=bank.map(kind=>({name:optical[kind].label,description:optical[kind].description,effects:[freshEffect(kind)],group:optical[kind].group}))
type Style=OpticSet&{group:string;id?:string;len?:number}
function read():Style[]{
 try{
   const entries=JSON.parse(localStorage.getItem(libraryKey)||'[]')
   return Array.isArray(entries)?entries.filter(x=>x&&x.group==='我的'&&typeof x.id==='string'&&typeof x.name==='string'&&typeof x.description==='string'&&Number.isSafeInteger(x.len)&&x.len>=1&&x.effects?.length&&validOptics(x.effects,x.len)):[]
 }catch{return []}
}
function save(items:Style[]){
 try{localStorage.setItem(libraryKey,JSON.stringify(items));return true}
 catch{toast('本地空间不足，未保存预设',true);return false}
}
export function landscape(g:CanvasRenderingContext2D){
   const sky=g.createLinearGradient(0,0,73,144)
   sky.addColorStop(0,'#245066');sky.addColorStop(.55,'#eb8e6c');sky.addColorStop(.59,'#ffd78c');sky.addColorStop(.98,'#2b526c')
   g.fillStyle=sky;g.fillRect(0,0,272,156)
   g.fillStyle='#fff5ce';g.beginPath();g.arc(88,62,27,0,Math.PI*2);g.fill()
   for(let i=0;i<3;i++){
     g.fillStyle=['#466079','#263d52','#0c202c'][i];g.beginPath();g.moveTo(0,115)
     for(let x=0;x<=272;x+=2)g.lineTo(x,83+i*11+Math.cos(x*.023+i*1.28)*22+Math.sin(x*.071+i*5.4)*6+Math.sin(x*.31))
     g.lineTo(272,156);g.lineTo(0,156);g.fill()
   }
   for(let i=0;i<29;i++){
     g.fillStyle=i%4?'#f9b979':'#ffe6bb';g.fillRect(166+i*3,106+Math.sin(4+i*.22)*9+(i%4)*3,i%3+1,2)
   }
}
export function OpticLibrary({targets,p}:{targets:Clip[];p:Project}){
 const c=targets[0],a=c&&mediaBy(p,c.asset),info=use('info')
 const [group,G]=useState('光线'),[query,Q]=useState(''),[name,N]=useState(''),[mine,M]=useState(read)
 const styles=useMemo<Style[]>(()=>[...stock,...opticSets.map(x=>({...x,group:'组合'})),...mine],[mine])
 const search=query.trim().toLowerCase(),filtered=styles.filter(x=>search?[x.name,x.description,...x.effects.map(e=>optical[e.kind].label+' '+e.kind)].join(' ').toLowerCase().includes(search):x.group===group)
 const fps=p.sequences.find(s=>s.id===p.active)!.fps
 const key=JSON.stringify([p.id,fps,...filtered.map(x=>x.id||x.name)])
 const ref=useEffectTiles({key,source:a&&info[a.hash]?.thumb?url(a,'thumb'):undefined,fallback:landscape,draw:(plate,i)=>{
   const item=filtered[i],copy=makeClip(undefined,0,30,{optics:item.effects})
   const f=item.len?Math.floor(item.len*.5):item.effects[0].kind==='shockwave'?Math.max(1,Math.round(fps*.17)):17
   return shade(plate,copy,p,272,156,156,f)
 }})
 const stack=(t:Clip,item:Style)=>[...(t.optics||[]),...(item.len?renameClock(item.effects,item.len,t.len):item.effects)]
 const {leave,show}=useTilePreview(c?.id)
 const preview=(item:Style)=>{
   if(!c||clock.playing||clock.frame<c.start||clock.frame>=c.start+c.len)return
   const optics=stack(c,item)
   if(optics.length<=opticalLimit)show({...c,optics})
 }
 const apply=async(item:Style)=>{
   if(!c)return toast('请选择时间线上的画面或调整层')
   if(targets.some(t=>stack(t,item).length>opticalLimit))return toast('每段最多叠加 10 个镜头特效，请先移除一些再添加。',true)
   leave()
   if(clock.frame<c.start||clock.frame>=c.start+c.len)gotoFrame(c.start)
   set({right:'inspector',inspectTab:'effects',opticPick:undefined,opticSlot:{id:c.id,slot:c.optics?.length||0}})
   await edit('添加'+item.name,targets.map(t=>({op:'set',id:t.id,patch:{optics:stack(t,item)}})))
 }
 const saveNow=()=>{
   if(!name.trim()||!c?.optics?.length)return
   const next:Style[]=[{id:uid(),name:name.trim(),len:c.len,group:'我的',effects:structuredClone(c.optics),description:c.optics.map(x=>optical[x.kind].label).join(' · ')},...mine]
   if(save(next)){M(next);N('');toast('已保存这组特效及其关键帧')}
 }
 return <>
   <div className="between fx-intro"><strong>镜头特效</strong><button className="link" onClick={addAdjustment}>＋ 调整层</button></div>
   <label className="opt-search"><Search size={14}/><input aria-label="搜索镜头特效" value={query} maxLength={70} onChange={e=>Q(e.target.value)} placeholder="名称、效果或用途"/>{!!query&&<Icon title="清除搜索" icon={X} size={14} onClick={()=>Q('')}/>}</label>
   <div className="opt-cats">{groups.map(k=><button key={k} aria-pressed={!search&&group===k} onClick={()=>{G(k);Q('')}}>{k}</button>)}</div>
   {group==='我的'&&!search&&<div className="opt-save"><label>保存所选镜头的特效组合</label><div className="row tight"><input type="text" aria-label="特效组合名称" maxLength={26} value={name} placeholder="为预设命名" onChange={e=>N(e.target.value)}/><Icon title="保存组合" icon={FolderHeart} onClick={saveNow} disabled={!name.trim()||!c?.optics?.length}/></div></div>}
   <div ref={ref} className="opt-gallery">{filtered.map(item=><div key={item.id||item.name}>
    <button title={item.description} aria-label={'添加'+item.name} onPointerEnter={e=>{if(!e.buttons)preview(item)}} onPointerLeave={leave} onClick={()=>apply(item)}>
      <canvas width={272} height={156}/>
      <span className="ellipsis">{item.name}</span>
      {item.effects.length>1?<b><Layers size={11}/>{item.effects.length}</b>:optical[item.effects[0].kind].motion?<b><Play size={10}/></b>:null}
    </button>
    {item.id&&<Icon icon={Trash2} size={14} className="tiny" title={'删除组合 '+item.name} onClick={()=>confirmIt('删除特效组合','仅移除本机的「'+item.name+'」，不影响工程里的片段。',()=>{const next=mine.filter(x=>x!==item);if(save(next))M(next);set({modal:undefined})},'删除')}/>}
   </div>)}</div>
   {!filtered.length&&<p>{search?'没有找到匹配的特效。':'可以把常用的效果顺序、调好的参数和动画保存在这里。'}</p>}
   <div className="fx-notes">{c?targets.length>1?'已选择 '+targets.length+' 段，点击后同时添加。':'悬停预览，点击添加。右侧可调节每个参数和动画。':'先选择画面或建立调整层，缩略图会随素材更新。'}</div>
 </>
}
