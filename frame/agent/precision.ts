import {active,assert,mediaBy,findClip,type Clip,type Project} from '../core/model'
import type {Op} from '../core/edit'
import {type TrimMode,preciseTrim,trimContext,commonBounds,precisionNames,paired} from '../core/precision'
import type {Goal} from './intents'

export const trimHint=/(?:滑移(?:素材|内容|原片)?|滑动位置|整体滑动|滑动镜头|(?:向|往)[前后左右]滑动|前切点|后切点|滚动(?:修剪|剪辑|切点|剪点)|波纹(?:修剪|片头|片尾|裁切)|修剪(?:片头|片尾)|原片入点(?:提前|推后|往|向)|(?:前|后)剪点(?:提前|推后|往|向))/
export function trimRequest(p:Project,g:Goal,text:string,chosen:Clip[],notes:string[],picked:Set<string>){
 if(!trimHint.test(text)||/滑动变焦|滑动特效/.test(text))return
 const s=active(p)
 const candidate=chosen.filter(c=>c.type==='video'&&!c.adjustment)
 const target=candidate.length===1?candidate[0]:chosen.length===1?chosen[0]:null
 assert(target,'精剪请指定单个镜头，或选中需要联动的音画组合。')
 const ctx=trimContext(p,target.id)
 const offset=text.match(/(?:提前|后移|延后|推迟|推后|前移|缩短|延长|外延|向[前后左右]|往[前后左右]|滑移|滑动|修剪|减去|减少|增加|裁掉|剪掉|收短|[+-]).{0,9}?([+-]?\d+(?:\.\d+)?)\s*(帧|秒|毫秒)/)
 assert(offset,'请给出精剪方向及相对量，例如「第二个镜头的后切点提前 4 帧」。')
 const amount=Math.round(Math.abs(+offset[1])*(offset[2]==='帧'?1:offset[2]==='毫秒'?s.fps/1000:s.fps))
 assert(amount>0,'调整量需要至少一帧。')
 let mode:TrimMode
 const front=/(?:前切点|前剪点|入点|片头|头部)/.test(text)
 if(/滑移|原片入点/.test(text))mode='slip'
 else if(/滑动/.test(text))mode='slide'
 else if(/波纹/.test(text))mode=front?'rippleHead':'rippleTail'
 else if(/滚动|[前后](?:切点|剪点)/.test(text))mode=front?'rollLeft':'rollRight'
 else mode=front?'head':'tail'
 const left=/提前|前移|往前|向前|向左|往左|-\s*\d/.test(offset[0])
 const right=/推迟|延后|后移|往后|向后|推后|向右|往右|\+\s*\d/.test(offset[0])
 const shorten=/缩短|减去|减少|裁掉|剪掉|收短/.test(offset[0])
 const longer=/延长|外延|增加/.test(offset[0])
 assert(left!==right||shorten!==longer,'精剪需要明确提前或推后。')
 const delta=(left||!right&&(shorten!==front)?-1:1)*amount
 const protect=g.protect||/原声不变|原声不动|声音不动|只调画面|只动画面/.test(g.prompt)
 const pair=paired(p,ctx)
 const linked=!protect&&!!pair.length&&!/单独|只调这一段|解除联动/.test(text)
 const group=linked?[ctx,...pair]:[ctx]
 assert(chosen.every(c=>group.some(x=>x.clip.id===c.id)||protect&&c.type==='audio'),'请仅选择同一组内起止一致的片段。')
 if(protect)assert(target.type==='video','当前任务要求原声不变，不能修改音频片段。')
 const range=commonBounds(group,mode)
 assert(!range.why,range.why||'')
 assert(delta>=range.lo&&delta<=range.hi,precisionNames[mode]+'的可用范围为 '+range.lo+' 到 '+range.hi+' 帧，未越界取样。')
 const ops:Op[]=group.flatMap(x=>preciseTrim(p,x,mode,delta))
 const used=new Set(ops.flatMap(x=>x.ids||[x.id]) as string[])
 if(protect){
   const ids=[...used].filter(id=>{
     const h=findClip(s,id)
     return h?.c.type==='video'&&!h.c.muted&&!h.c.freeze&&!h.track.muted&&mediaBy(p,h.c.asset)?.audio
   })
   if(ids.length){
     ops.unshift({op:'keepAudio',ids})
     notes.push('将受影响的 '+ids.length+' 段原声保留在独立音轨。')
   }
 }
 used.forEach(id=>picked.add(id))
 notes.push(precisionNames[mode]+' '+(delta>0?'+':'')+delta+' 帧，涉及 '+used.size+' 段、'+group.length+' 轨。'+range.note)
 return ops
}
