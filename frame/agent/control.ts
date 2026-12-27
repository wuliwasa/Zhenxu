
import {type Project,type Sequence,type Clip,mediaBy,clamp,assert,end,uid} from '../core/model'
import {type Oscillation,allowed,newMod,motionPreset,keyControl,position,center,idle,join,modNames,linked,validBindings,controlledKey} from '../core/control'
import {surface} from '../core/layers'
import {asKeyframes,bakeRig} from '../core/rig'
import {type Goal,instructions} from './intents'
export const controlPhrase=/控制层|空对象|(?:文字|标题|图层|图形|视频|画面|多层)(?:一起|联动|同步)(?:位移|旋转|移动|缩放|抖动|升起|摆动|漂浮|环绕)/
export const wantsControl=(raw:string)=>controlPhrase.test(instructions(raw))
export function directControl(p:Project,s:Sequence,goal:Goal,targets:Clip[],notes:string[]){
 const raw=instructions(goal.prompt),at=goal.frame||0
 const eligible=s.tracks.filter(t=>!t.hidden).flatMap(t=>t.clips.filter(c=>allowed(c,t)&&!c.hidden))
 const anchor=targets.find(c=>eligible.includes(c)&&!!c.bindings?.length)||targets.find(c=>eligible.includes(c))
 const id=anchor?.bindings?.at(-1)?.control.id
 const remove=/(?:移除|解除|删除|清空|取消|去掉)(?:全部|所有|这组|当前)?(?:关联|控制层|空对象)/.test(raw)
 const bake=/(?:转为|转成|转到|转换为|烘焙)(?:普通|独立|动画)?关键帧/.test(raw)
 const disabling=/(?:停用|禁用|关闭|旁通)(?:当前|这组)?(?:控制层|空对象)/.test(raw)
 const enable=/(?:启用|打开|恢复)(?:当前|这组)?(?:控制层|空对象)/.test(raw)
 const all=/全部|全片|所有片段/.test(raw),explicit=!!goal.selected?.length||/选中|所选/.test(raw)||!!goal.range
 let group=eligible.filter(c=>all||explicit?all||targets.includes(c):c.start<=at&&end(c)>at)
 if(/只(?:对|让|给)?(?:标题|文字|字幕)/.test(raw))group=group.filter(c=>c.type==='text')
 if(/只(?:对|让|给)?(?:视频|图片|画面)/.test(raw))group=group.filter(c=>c.type==='video')
 if(remove||bake||disabling||enable){
    if(id&&!explicit&&!all)group=eligible.filter(c=>linked(c,id))
    group=group.filter(c=>!!c.bindings?.length)
    assert(group.length,'指定的图层还没有控制层。')
    for(const c of group){
      const bindings=c.bindings!,which=id&&linked(c,id)?id:bindings.at(-1)!.control.id
      if(bake)Object.assign(c,asKeyframes(s,c,mediaBy(p,c.asset)||surface(s.w,s.h)))
      else if(remove)c.bindings=/移除全部|删除所有|清空/.test(raw)?undefined:bindings.filter(b=>b.control.id!==which)
      else c.bindings=bindings.map(b=>b.control.id===which?{...b,control:{...b.control,off:disabling}}:b)
    }
    notes.push('已'+(bake?'将控制和运镜转成关键帧':remove?'移除控制':disabling?'停用控制层':'启用控制层')+' · '+group.length+' 段')
    return new Set(group.map(c=>c.id))
 }
 assert(group.length,'请在时间线上选中可用的视频、图形或文字图层。')
 const first=Math.min(...group.map(c=>c.start)),hi=Math.max(...group.map(end))
 const frames=/(?:周期|循环|每隔|每)\s*([\d.]+)\s*(秒|帧)/.exec(raw)
 const span=frames?Math.max(2,Math.round(+frames[1]*(frames[2]==='秒'?s.fps:1))):undefined
 const length=/循环|往返/.test(raw)&&span?span:hi-first
 const mode=/推近|推入/.test(raw)?1:/升起|上浮|下方入场/.test(raw)?2:/折返|滑动/.test(raw)?3:/翻旋|旋转入场/.test(raw)?4:/远离|拉远/.test(raw)?5:/环形路径/.test(raw)?6:/回稳/.test(raw)?7:0
 const pivot=(ch:'x'|'y')=>{
    if(/画面中心|居中轴|屏幕中心/.test(raw))return .5
    return clamp(group.reduce((v,c)=>v+controlledKey(s,c,clamp(at-c.start,0,c.len-1))[ch],0)/group.length,-2,3)
 }
 const q=motionPreset(idle(length,'联动 · '+group.length+' 段',pivot('x'),pivot('y')),mode,s.fps)
 if(/往返/.test(raw))q.repeat='ping'
 else if(/循环/.test(raw))q.repeat='cycle'
 const osc:Oscillation['mode']|undefined=/抖动|随机摆动|震动/.test(raw)?'noise':/呼吸/.test(raw)?'pulse':/弹跳|弹动/.test(raw)?'bounce':/钟摆|左右摆动/.test(raw)?'pendulum':/环绕|漂浮/.test(raw)?'orbit':undefined
 if(osc){
    const m=q.motion=newMod(osc,s.fps)
    const r=/轻微|轻轻|轻柔|稍微/.test(raw)?.42:/大幅|强烈/.test(raw)?1.8:1
    for(const n of ['x','y','scale','rotation'] as const)m[n]*=r
    if(span)m.period=span
    const amp=/(?:振幅|幅度)(?:为|到)?\s*([\d.]+)\s*(%|度)/.exec(raw)
    if(amp){
      if(amp[2]==='度')m.rotation=clamp(+amp[1],0,720)
      else if(osc==='pulse')m.scale=clamp(+amp[1]/100,0,.95)
      else m.x=m.y=clamp(+amp[1]/100,0,1)
    }
 }
 const rot=/(?:顺时针|逆时针|旋转|转动)(?:旋转|到|为|至|\s)*([-+]?[\d.]+)\s*(?:度|°)/.exec(raw)
 const zoom=/(放大|缩放|缩小)(?:至|到|为|\s)*([\d.]+)%/.exec(raw)
 const x=/(向右|向左|左移|右移)(?:移动|平移|移|偏移|\s)*([\d.]+)%/.exec(raw)
 const y=/(向下|向上|下移|上移)(?:移动|平移|移|偏移|\s)*([\d.]+)%/.exec(raw)
 if(rot||zoom||x||y){
   const last=position(q,q.len-1,false)
   if(rot)last.rotation=clamp(+rot[1]*(raw.includes('逆时针')?-1:1),-3600,3600)
   if(zoom)last.scale=clamp(+zoom[2]/100,.01,12)
   if(x)last.x=clamp(+x[2]/100*(x[1].includes('左')?-1:1),-3,3)
   if(y)last.y=clamp(+y[2]/100*(y[1].includes('上')?-1:1),-3,3)
   Object.assign(q,keyControl(q,last))
 }else if(!osc&&!mode&&!/静止|新建|创建|添加/.test(raw))throw Error('请说明控制层的运动方式，例如「控制层围绕画面中心顺时针旋转 30 度」。')
 for(const c of group){
   c.bindings=[...c.bindings||[],join(c,q,first)]
   assert(validBindings(c.bindings),'控制层数量或运动超出范围。')
   bakeRig(s,c,mediaBy(p,c.asset)||surface(s.w,s.h))
 }
 notes.push('建立共享控制层，关联 '+group.length+' 段并保留各自的动画。'+(osc?modNames[osc]+'，周期 '+q.motion!.period+' 帧。':''))
 return new Set(group.map(c=>c.id))
}
