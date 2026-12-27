import {type Sequence,type JobSpec,end,clamp} from '../core/model'
import {cleanPrompt} from './intents'
export function reviewRounds(goal:JobSpec){
 const noFix=/只(?:做|需|要|用)?(?:审片|检查|标记|标注|报告)|仅(?:做|需)?(?:审片|检查|标记)|别修|不(?:需要|用|必|要|再)?(?:自动)?(?:修复|修正|修订|复修|返工|改动)|禁止(?:修复|修改|返工)|不修(?![剪饰])|不要修(?![剪饰])|保持原样/
 return goal.mode==='audit'||noFix.test(cleanPrompt(goal.prompt))?0:clamp(Math.round(goal.repairs??2),0,2)
}
export const fixedText=(text:string)=>/不(?:要|能|用)?(?:改变|动|调|移动|修改|改动|改|修复)(?:原有)?字幕|字幕(?:放在|固定|保持|不要动|不动|不改)|保持字幕|字幕.{0,3}(?:位置|居中|置顶|靠下|靠上|底部|顶部)|原样(?:保留)?字幕/.test(cleanPrompt(text))
export function reviewScope(src:Sequence,copy:Sequence,goal:JobSpec){
 if(goal.mode!=='repair'||(!goal.selected?.length&&!goal.range))return
 const selection=new Set(goal.selected||[])
 return mapped(src,copy,(id,start,out)=>(!selection.size||selection.has(id))&&(!goal.range||goal.range[0]<=start&&out<=goal.range[1]))
}
function mapped(src:Sequence,copy:Sequence,include:(id:string,start:number,out:number)=>boolean){
 const ids=new Set<string>()
 for(const [i,t] of src.tracks.entries()){
   const lane=copy.tracks[i]
   if(!lane||lane.type!==t.type)continue
   for(const [j,c] of t.clips.entries()){
     const v=lane.clips[j]
     if(v&&c.asset===v.asset&&c.start===v.start&&c.len===v.len&&include(c.id,c.start,end(c)))ids.add(v.id)
   }
 }
 return ids
}
/** Clone ids change even for locked tracks. Transfer permissions before adding any repair lane. */
export function transferScope(from:Sequence,to:Sequence,allowed?:Set<string>){
 return allowed&&mapped(from,to,id=>allowed.has(id))
}
