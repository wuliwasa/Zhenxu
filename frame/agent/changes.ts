
import {tc,clamp,lengthOf,type Clip,type Track,type Sequence,stepSec} from '../core/model'
import type {Criterion} from '../core/signoff'
/**
 * Audit the *outcome* of a single pass, independently of the command parser.
 * Sequence/track/clip ids are intentionally regenerated on every draft. Use
 * source-in and track roles for correspondence, not volatile ids or titles.
 */
type Evidence={check:Criterion;source?:string;time?:number;type?:Clip['type'];name?:string;text?:string;start:number}
export type PassAudit={rows:Evidence[];notes:string[];changed:number}
const pos=(f:number,s:Sequence)=>tc(Math.max(0,Math.min(f,lengthOf(s)-1)),s.fps)
const pc=(v:number)=>Math.round(v*1000)/10+'%'
const db=(v:number)=>(Math.round(v*100)/100)+' dB'
const degrees=(v:number)=>stepSec(v)+'°'
const num=(v:number)=>String(stepSec(v))
const yes=(v:boolean)=>v?'开':'关'
const same=(a:any,b:any)=>a===b||JSON.stringify(a)===JSON.stringify(b)
const numericField:Partial<Record<keyof Clip,[string,(v:any)=>string]>>={
 scale:['缩放',pc],saturation:['饱和度',pc],opacity:['不透明度',pc],speed:['速度',x=>num(x)+'×'],db:['音量',db],
 fadeIn:['淡入',f=>f+' 帧'],fadeOut:['淡出',f=>f+' 帧'],rotation:['旋转',degrees],brightness:['亮度',num],
 contrast:['对比度',num],hue:['色相',degrees],blur:['模糊',num],x:['水平',pc],y:['垂直',pc],muted:['静音',yes],
 hidden:['隐藏',yes],flipX:['水平翻转',yes],flipY:['垂直翻转',yes],start:['起点',f=>f+' 帧'],len:['时长',f=>f+' 帧'],
 offset:['原片入点',v=>num(v)+' 秒'],audioIn:['声音淡入',v=>v+' 帧'],audioOut:['声音淡出',v=>v+' 帧'],
}
const categories:Partial<Record<keyof Clip,string>>={
 kinetic:'逐字动效',text:'文字',style:'文字样式',caption:'字幕',fit:'适配',blend:'混合',name:'名称',inFx:'入场',outFx:'出场',wipeIn:'入场参数',wipeOut:'出场参数',
 denoise:'降噪',voice:'人声',mask:'蒙版',rig:'运镜',optics:'镜头特效',effects:'特效',roto:'轮廓',bindings:'控制层',steady:'防抖',shutter:'运动模糊',
 pins:'角钉',keyer:'抠像',grade:'调色',crop:'裁剪',seam:'转场',freeze:'定格',note:'备注',color:'颜色',locked:'锁定',reveal:'逐字',
}
const trackFields:Partial<Record<keyof Track,string>>={db:'轨道音量',hidden:'轨道显示',muted:'轨道静音',spatial:'空间声像',rack:'效果器',mix:'混音',automation:'音轨自动化',dialogue:'语音避让',locked:'轨道锁定'}
const prop=(key:keyof Clip,a:Clip,b:Clip)=>{
 const v=a[key],x=b[key]
 if(same(v,x))return ''
 const measure=numericField[key]
 if(measure&&v!=null&&x!=null)return measure[0]+' '+measure[1](v)+' → '+measure[1](x)
 if(key==='keys'){
    const at=b.keys.at(-1)?.scale,start=b.keys[0]?.scale
    if(at!=null&&start!=null&&start!==at)return '缩放动画 '+pc(start)+' → '+pc(at)
    return a.keys.length!==b.keys.length?'关键帧 '+a.keys.length+' → '+b.keys.length:'关键帧曲线'
 }
 if(key==='asset')return '素材替换'
 if(key==='text')return '文字「'+clean(a.text||'')+'」 → 「'+clean(b.text||'')+'」'
 return categories[key]||''
}
const clean=(name:string)=>name.replace(/[\r\n]+/g,' ').slice(0,24)
function trackLink(t:Track){return t.type+'\0'+t.name}
export function changes(before:Sequence,after:Sequence,n:number,prompt:string):PassAudit{
 const rows:Evidence[]=[],notes:string[]=[]
 let changed=0
 const add=(name:string,at:number,what:string[],item?:Clip)=>{
   if(!what.length)return
   ++changed
   const detail=pos(at,after)+' · '+name+' · '+what.join('，')
   if(notes.length<80)notes.push(detail)
   if(rows.length>=12)return
   const short=what[0]+(what.length>1?' 等 '+what.length+' 项':'')
   rows.push({start:at,source:item?.asset,time:item?.offset,type:item?.type,text:item?.text,name:item?.name,check:{
     name:'第 '+n+' 步 · '+name,status:'info',f:at,actual:short,detail:prompt.slice(0,160)+'\n'+detail,
   }})
 }
 if(before.masterDb!==after.masterDb)add('总线',0,[db(before.masterDb)+' → '+db(after.masterDb)])
 if(before.w!==after.w||before.h!==after.h)add('画幅',0,[before.w+'×'+before.h+' → '+after.w+'×'+after.h])
 if(before.bg!==after.bg)add('底色',0,[before.bg+' → '+after.bg])
 if(!same(before.marks.map(m=>[m.frame,m.text]),after.marks.map(m=>[m.frame,m.text])))add('标记',after.marks.find(m=>!before.marks.some(q=>m.frame===q.frame&&q.text===m.text))?.frame||0,[before.marks.length+' → '+after.marks.length+' 处'])
 const pool=[...before.tracks]
 const primary=after.tracks.slice().reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>!c.adjustment&&!c.hidden&&!c.repair))
 for(let ti=after.tracks.length-1;ti>=0;ti--){
   const t=after.tracks[ti]
   let prior=pool.findLast(x=>trackLink(x)===trackLink(t))
   if(!prior&&before.tracks.length===after.tracks.length&&pool.includes(before.tracks[ti])&&t.type===before.tracks[ti].type)prior=before.tracks[ti]
   const title=clean(t.name)
   if(prior){
      pool.splice(pool.indexOf(prior),1)
      const dif=(Object.keys(trackFields) as (keyof Track)[]).flatMap(k=>same(t[k],prior[k])?[]:k==='db'?[db(prior.db)+' → '+db(t.db)]:[trackFields[k]!])
      if(prior.matte?.mode!==t.matte?.mode||before.tracks.findIndex(x=>x.id===prior.matte?.source)!==after.tracks.findIndex(x=>x.id===t.matte?.source))dif.push('轨道遮罩')
      if(t.name!==prior.name)dif.push('轨道改名')
      add(title,t.clips[0]?.start||0,dif)
   }else if(!t.clips.length)add(title,0,['新增轨道'])
   // Align by source position first. Preserve chronological pairing when
   // the source changes at the same cut (proxy, extraction, replacement).
   const old=prior?.clips||[],unmatched=new Set(old)
   const match=new Map<Clip,Clip>()
   const pair=(key:(c:Clip)=>string)=>{
      const at=new Map<string,Clip[]>()
      for(const c of Array.from(unmatched).reverse()){
        const k=key(c);if(!at.has(k))at.set(k,[]);at.get(k)!.push(c)
      }
      for(const c of t.clips)if(!match.has(c)){
        const old=at.get(key(c))?.pop()
        if(old){match.set(c,old);unmatched.delete(old)}
      }
   }
   pair(c=>[c.start,c.asset,c.offset].join('|'))
   pair(c=>[c.asset,c.offset,c.len,c.text].join('|'))
   pair(c=>String(c.start))
   let shot=0
   for(const [i,c] of t.clips.entries()){
     const visible=t===primary&&!c.hidden&&!c.adjustment&&!c.repair
     const label=visible?'第 '+(++shot)+' 镜':(c.caption?'字幕':title)+' '+(i+1)
     const a=match.get(c)
     if(!a)add(label,c.start,[c.text?'新增「'+clean(c.text)+'」':'新增 '+stepSec(c.len/after.fps)+' 秒'],c)
     else{
        const fields=new Set([...Object.keys(numericField),'keys','asset',...Object.keys(categories)] as (keyof Clip)[])
        const diff=Array.from(fields).map(k=>prop(k,a,c)).filter(Boolean)
        add(label,c.start,diff,c)
     }
   }
   for(const c of unmatched)add(title,c.start,['移除 '+stepSec(c.len/before.fps)+' 秒'])
 }
 for(const t of pool)add(clean(t.name),t.clips[0]?.start||0,['移除轨道'])
 if(!changed){
   notes.push('前后可比属性没有变化，可能已在目标值。请复核本步要求。')
   rows.push({start:0,check:{name:'第 '+n+' 步',actual:'未见属性变化',f:0,status:'check',detail:prompt.slice(0,200)+' · '+notes[0]}})
 }
 if(changed>rows.length)rows.push({start:rows[0].start,check:{name:'第 '+n+' 步',actual:'共 '+changed+' 处变化',f:rows[0].start,status:'info',detail:'展示前 12 处，可在返工依据中查看前 80 处。'}})
 return {rows,changed,notes}
}
/** Seek to the result even after a later pass has moved a cut. */
export function locateChanges(items:PassAudit[],final:Sequence){
 const all=final.tracks.flatMap(t=>t.clips)
 return items.flatMap(pass=>pass.rows.map(e=>{
    let start=e.start,where=''
    if(e.name!==undefined){
      const matches=all.filter(c=>c.type===e.type&&c.asset===e.source&&c.offset===e.time&&c.text===e.text)
      const candidate=matches.find(c=>c.start===e.start)||matches.sort((a,b)=>Math.abs(a.start-e.start)-Math.abs(b.start-e.start))[0]
      if(candidate)start=candidate.start
      else where='。后续步骤更改了此片段，定位到先前的时间。'
    }
    return {...e.check,f:clamp(start,0,Math.max(0,lengthOf(final)-1)),detail:e.check.detail+where}
 }))
}
