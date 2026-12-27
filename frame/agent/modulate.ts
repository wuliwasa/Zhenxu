import {type Project,type Sequence,type Clip,assert,end,clamp,mediaBy} from '../core/model'
import {surface} from '../core/layers'
import {idle,join,controlledKey,allowed,validBindings} from '../core/control'
import {bakeRig} from '../core/rig'
import {type Program,type Axis,type Band,bands,normal,expression,validProgram,levels} from '../core/modulate'
import {traceLevels} from '../desktop/modulate'
import {Job} from '../desktop/jobs'
import {instructions,type Goal} from './intents'
import {mixerLanes} from './sound'

export const requestsSignal=(text:string)=>/表达式|(?:音频|声音|音量|音轨|人声|音乐|低频|高频)(?:驱动|联动|响应|控制动画)|(?:跟着|跟随|随着|随|跟)(?:第?\s*\d+\s*条?)?(?:声音|音轨|音频|人声|低频|配乐|音乐|音量|鼓点).{0,12}(?:弹跳|跳动|放大|旋转|变化|缩放|律动|起伏|抖动|摆动|透明)/.test(text)
export function wantsSignal(prompt:string){return requestsSignal(instructions(prompt))}
function ruleText(prompt:string):Partial<Record<Axis,string>>{
 const props:Record<string,Axis>={水平位移:'x',横向:'x',水平:'x',垂直位移:'y',纵向:'y',垂直:'y',缩放:'scale',旋转:'rotation',不透明度:'opacity',透明度:'opacity'}
 const lines:Partial<Record<Axis,string>>={}
 for(const m of prompt.matchAll(/(水平位移|横向|水平|垂直位移|纵向|垂直|缩放|旋转|不透明度|透明度)\s*表达式(?:为|是|使用|改为|设为|[:：\s])*[「“"']([^」”"'\n]+)[」”"']/g)){
   if(!instructions(prompt).includes(m[1])&&!instructions(prompt).includes('表达式'))continue
   expression(m[2]);lines[props[m[1]]]=m[2]
 }
 return lines
}
export async function reactMotion(p:Project,s:Sequence,goal:Goal,targets:Clip[],notes:string[],owner?:Job,building=false){
 const raw=instructions(goal.prompt),job=owner||new Job('trace-level','声音驱动',()=>{})
 const videos=s.tracks.filter(t=>!t.hidden).flatMap(t=>t.clips.filter(c=>!c.hidden&&allowed(c,t)))
 const textOnly=/标题|字卡|文字|字幕/.test(raw)&&!/画面和|视频和|文字和画面|文字和视频/.test(raw)
 const explicit=!!goal.selected?.length||!!goal.range||/所选|选中|第\s*\d+\s*(个)?(镜头|段)/.test(raw)
 const all=building||/全部|全片|所有/.test(raw)
 const frame=goal.frame||0
 const group=videos.filter(c=>{
   if(textOnly&&c.type!=='text')return false
   if(!textOnly&&/画面|视频|镜头/.test(raw)&&c.type==='text')return false
   if(all)return true
   if(explicit)return targets.includes(c)
   if(textOnly)return c.start<=frame&&end(c)>frame
   return targets.includes(c)
 })
 assert(group.length,'选择能查看且未锁定的字幕或画面，或将播放头移到目标片段。')
 if(/(?:清除|移除|删除|解除|取消|关闭|停用|启用|开启|恢复).{0,8}(?:声音驱动|表达式|音频驱动|音量联动)/.test(raw)){
   const turn=/停用|关闭|启用|开启|恢复/.test(raw),off=/停用|关闭/.test(raw)
   let count=0
   for(const c of group)if(c.bindings){
      c.bindings=c.bindings.flatMap(b=>{
        const q=b.control
        if(!q.program||!/表达式/.test(raw)&&!q.program.signal)return [b]
        count++
        if(!turn&&q.name.startsWith('响应 · ')&&!q.motion&&q.poses.length===1&&q.poses[0].x===0&&q.poses[0].y===0&&q.poses[0].opacity===1&&q.poses[0].scale===1&&!q.poses[0].rotation)return []
        return [{...b,control:{...q,program:turn?{...q.program,off}:undefined}}]
      })
      if(!c.bindings.length)delete c.bindings
   }
   assert(count,'目标片段还没有设置对应的联动。')
   notes.push((turn?(off?'停用':'启用'):'清除')+'运动表达式 · '+count+' 层')
   return new Set(group.map(c=>c.id))
 }
 const first=Math.min(...group.map(c=>c.start)),last=Math.max(...group.map(end))
 const lines=ruleText(goal.prompt),provided=Object.keys(lines).length
 if(!provided){
   if(/表达式/.test(raw)&&!/(?:音量|音频|声音|音乐|人声|配乐|音轨|低频|鼓点)/.test(raw))throw Error('请写明属性与公式，例如 缩放表达式“value + 0.1*sin(t*tau)”。')
   const pct=raw.match(/(\d+(?:\.\d+)?)\s*%/),strength=pct?clamp(+pct[1]/100,.001,1):/轻微|轻轻/.test(raw)?.05:.12
   if(/透明|明暗/.test(raw))lines.opacity='value * (1 - '+(pct?strength:.6)+' * (1 - amp))'
   if(/旋转|摇摆|摆动/.test(raw))lines.rotation='value + '+clamp(Number(raw.match(/(\d+(?:\.\d+)?)\s*度/)?.[1]||12),0,720)+' * amp * sin(tau * t)'
   if(/跳动|弹跳|起伏|上跳/.test(raw))lines.y='value - '+(pct?strength:.065)+' * amp'
   if(/抖动|震动/.test(raw))lines.x='wiggle(7, '+(pct?strength:.024)+' * amp, 3)'
   if(!Object.keys(lines).length||/缩放|放大|缩小/.test(raw))lines.scale='value * (1 '+(/缩小/.test(raw)?'-':'+')+' '+strength+' * amp)'
 }
 const program:Program={rate:s.fps,lines}
 if(Object.values(lines).some(x=>/\b(?:amp|sample)\b/i.test(x))){
    const channel=/左声道/.test(raw)?'left':/右声道/.test(raw)?'right':'avg'
    const band:Band=/低频|鼓点/.test(raw)?'low':/高频/.test(raw)?'high':/人声|中频/.test(raw)?'mid':'mix'
    const [,low,high]=bands[band]
    const trackLabel=raw.match(/第?\s*\d+\s*条?音轨|(?:配乐|背景音乐|音乐|人声|旁白|音效|原声)轨(?:道)?/)?.[0]
    const track=trackLabel?mixerLanes(p,s,trackLabel.replace(/\s/g,''))[0].id:undefined
    const response=program.response={...normal}
    const rel=raw.match(/(?:回落|释放)(?:时间|为)?\s*(\d+)\s*(?:毫秒|ms)/)
    if(rel)response.release=clamp(+rel[1],0,5000)
    const attack=raw.match(/(?:起效|上升|响应)(?:时间|为)?\s*(\d+)\s*(?:毫秒|ms)/)
    if(attack)response.attack=clamp(+attack[1],0,5000)
    const signal=program.signal=await traceLevels(p,s,{from:first,to:last,track,low,high,band,channel},job,(q,d)=>job.update(.54+.06*q,d))
    const arr=levels(program)!
    assert(arr.some(v=>v>.001),'声音未达到起效阈值，请在控制层的声音驱动里降低阈值。')
    notes.push('提取「'+signal.name+'」'+bands[band][0]+' · '+arr.length+' 帧，保留原有声音与关键帧。')
 }
 assert(validProgram(program),'表达式时间或数值超限。')
 for(const c of group){
   const k=controlledKey(s,c,clamp(frame-c.start,0,c.len-1))
   const q=idle(last-first,'响应 · '+(program.signal?'声音':'公式'),clamp(k.x,-2,3),clamp(k.y,-2,3))
   q.program=program
   c.bindings=[...c.bindings||[],join(c,q,first)]
   assert(validBindings(c.bindings),'超过单个片段可使用的控制层数。')
   bakeRig(s,c,mediaBy(p,c.asset)||surface(s.w,s.h))
 }
 notes.push('已接入 '+group.length+' 段，逐段围绕自己的轴心联动。可在控制层打开表达式继续调整。')
 return new Set(group.map(c=>c.id))
}
