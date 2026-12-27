import {type Clip,type Sequence,end,lengthOf} from '../core/model'
import {type Op} from '../core/edit'
import {type Goal,instructions} from './intents'

/** Classify the object of a deletion before creating any operation. Unrecognized requests never fall through to deleting footage. */
export function eraseRequest(raw:string) {
 const text=instructions(raw).replaceAll(/\s+/g,'')
 if(!/(?:删除|去掉|移除|删掉|裁掉|剪掉|剪去|清空|清除)/.test(text))return
 for(let phrase of text.split(/[！!，,。；;、\n]/)){
   if(/不删|保留(?:这些|选中的?)?(?:镜头|片段|原片)|只删(?:除|掉)?(?:特效|动画|蒙版)/.test(phrase))continue
   phrase=phrase.replace(/^(?:请|帮我|麻烦|给我|然后|接着|只|直接|帮忙|把|将)+/,'').replace(/(?:一下|掉了|就好|吧|即可|就行|然后导出|并导出)$/,'')
   const clean=phrase.match(/^(?:选择)?((?:选中的?|这些|这个|这段|当前的?|第\d+(?:个镜头|段|个片段|镜头))?(?:镜头|片段|视频片段|视频|音频片段)?)?(?:删除|去掉|移除|删掉|裁掉|剪掉|剪去)(.*)$/)
   if(!clean)continue
   const target=(clean[1]||'')+clean[2]
   const bounds=/^(?:选中的?|当前的?|这些|这个|此)?(?:片段|镜头|视频|第\d+段|第\d+个镜头)?(?:的)?(开头|头|末尾|结尾|片尾|片头|前|最后|后)(?:的)?(\d+(?:\.\d+)?)(秒钟?|帧|s)(?:的)?(?:画面|片段)?$/i.exec(target)
   if(bounds)return {kind:'trim' as const,tail:/尾|后/.test(bounds[1]),amount:Number(bounds[2]),frames:bounds[3]==='帧',indexed:/第\d+/.test(target)}
   if(/^(?:(?:选中的?|已选的?|选择的?|当前的?|所选的?|这个|这些|这段|此)(?:镜头|片段|视频片段|视频|音频片段)?|第\d+(?:个镜头|段|个片段|镜头)(?:片段|视频|镜头)?|镜头|片段|视频片段|音频片段)?$/.test(target))return {kind:'clip' as const,indexed:/第\d+/.test(target)}
 }
}
export function eraseOps(s:Sequence,goal:Goal,clips:Clip[],notes:string[]):Op[]|undefined{
 const req=eraseRequest(goal.prompt)
 if(!req)return
 const explicit=req.indexed||!!goal.selected?.length
 if(req.kind==='clip'){
   if(!explicit||!clips.length)throw Error('请选中要删除的具体片段，或说明镜头编号。')
   if(goal.protect)throw Error('删除片段也会移除其中的原声。请先分离要保留的音频。')
   notes.push('只删除指定的 '+clips.length+' 个片段，保留其余片段的时间位置。')
   return [{op:'delete',ids:clips.map(x=>x.id)}]
 }
 const k=Math.round(req.amount*(req.frames?1:s.fps))
 if(!k)throw Error('裁切时长不足一帧')
 if(goal.protect)throw Error('保留原声位置时，请先手动分离原声再裁切画面。')
 if(explicit){
   if(!clips.length||clips.some(c=>c.len<=k))throw Error('裁切会移除整个选中片段，请缩短裁切时长。')
   return clips.map(c=>({op:'trim',id:c.id,...(req.tail?{end:end(c)-k}:{start:c.start+k})}))
 }
 if(k>=lengthOf(s))throw Error('裁切会移除整条时间线，请缩短裁切时长。')
 return [{op:'range',start:req.tail?lengthOf(s)-k:0,end:req.tail?lengthOf(s):k,ripple:true}]
}

export function eraseTitles(s:Sequence,goal:Goal,clips:Clip[],notes:string[]):string[]|undefined{
 const text=instructions(goal.prompt).replaceAll(/\s+/g,'')
 const target=/(?:去掉|移除|删掉|删除|清空|清除)(所有|全部|选中的?|当前的?|原来的?|原|现有的?)?(对白字幕|字幕|片名|标题|文字)(?=$|[，。!！、,；;]|然后|并|再|吧)/.exec(text)
 if(!target)return
 const caption=target[2].includes('字幕')
 const all=target[1]==='所有'||target[1]==='全部'||/^(?:全部|所有)/.test(text)
 const ids=new Set(clips.filter(c=>c.type==='text').map(c=>c.id))
 const targets=s.tracks.filter(t=>t.type==='text'&&!t.locked).flatMap(t=>t.clips.filter(c=>{
   if(c.locked||target[2]!=='文字'&&!!c.caption!==caption)return false
   if(all)return true
   if(ids.size&&goal.selected?.length)return ids.has(c.id)
   if(goal.selected?.length||goal.range)return clips.some(x=>c.start<end(x)&&end(c)>x.start)
   if(caption&&!target[1]?.startsWith('当前'))return true
   return c.start<=(goal.frame||0)&&end(c)>(goal.frame||0)
 }))
 if(!targets.length)throw Error('范围内没有匹配且未锁定的'+target[2]+'，未删除任何片段。')
 notes.push('已匹配 '+targets.length+' 条'+target[2]+'。')
 return targets.map(x=>x.id)
}
