import {active,assert,primaryInput,clamp,stepSec,type JobSpec,type Project} from '../core/model'
import {scenePolicy} from '../core/scenes'
import {type PaceSpec,readPace,newPacePolicy,excludeReferences} from '../core/pace'
import {validPolicy} from '../desktop/pace'
import {parseGoal,numeric,instructions,cleanPrompt} from './intents'
const names=/参考(?:片|样片|视频)|参照片|对标(?:片|视频)|样片/
export const paceHint=(text:string)=>{
 const cmd=instructions(text)
 return /参照剪辑|参照组片|套用节奏表|参考节奏表|按节奏表/.test(cmd)||names.test(cmd)&&/节奏|切点|仿剪|复刻|照着剪|剪辑|剪成|剪一|剪出|组片|卡点|剪同款|运镜|镜头长度|转场时长/.test(cmd)
}
function explicit(text:string){
 const v=/(?:参考片|参考样片|参考视频|参照片|样片|对标片|对标视频)(?:为|叫|用|选择|是|文件|名称|[:：]|\s)*[“「『"‘']([^”」』"’']+)[”」』"’']/.exec(text)
 const u=/[“「『"‘']([^”」』"’']+)[”」』"’'](?:来|当作|作为|做|当|为|作|是|\s)+(?:参考片|参照片|对标片|样片|参考视频|参考)/.exec(text)
 return (v||u)?.[1]?.trim()
}
const similar=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase()
export function resolvePace(p:Project,spec:JobSpec){
 const raw=spec.prompt
 if(!spec.pace&&!paceHint(raw))return
 assert(['auto','mix','story'].includes(spec.mode),'参照剪辑请用自由任务或智能混剪')
 assert(!spec.useCloud,'参照剪辑全程在本机运行，请取消本次云端分析。')
 const known=new Set(spec.ids)
 assert(!known.size||[...known].every(id=>p.media.some(a=>a.id===id)),'有素材不在当前工程中，请重新选择。')
 const allowed=known.size?p.media.filter(a=>known.has(a.id)):p.media
 const cmd=instructions(raw),text=numeric(cleanPrompt(raw)),src=active(p)
 const opts=spec.pace||{}
 const sheet=opts.sheet?readPace(opts.sheet):undefined
 const name=explicit(raw)
 const options=allowed.filter(a=>a.kind==='video'&&(opts.source?a.id===opts.source:name?similar(a.name,name)||similar(a.name.replace(/\.[a-z0-9]{1,8}$/i,''),name):a.reference))
 const wants=!!(name||opts.source||!sheet)
 if(wants){
    assert(options.length,name||opts.source?'未找到指定的参考片，请核对完整文件名和所选素材范围。':'请在素材库将一条视频标为「仅作参考」，或写明参考片“完整文件名”。')
    assert(options.length===1,'有多条参考片，请指定唯一的文件名或在参照剪辑中选择一条。')
 }
 const ref=wants?options[0]:undefined
 assert(!ref||!ref.offline&&!ref.changed,'参考片已经移走或变更，请先重连。')
 const avoid=excludeReferences(p.media,ref?.id)
 const seen=new Set<string>()
 const assets=allowed.filter(a=>{
   if(avoid.has(a.id)||!primaryInput(a))return false
   const hash=a.sample||a.hash
   if(seen.has(hash))return false
   seen.add(hash);return true
 })
 assert(assets.some(a=>a.kind==='video'||a.kind==='image'),'请在任务范围内加入参考片以外的画面。')
 const rules=scenePolicy(text,src.fps)
 if(!/最短|不短于|间隔|至少|少于|低于|镜头长度/.test(text))rules.minimum=newPacePolicy.minimum
 const weight=/(?:色调|色彩|色相|色温|配色|调色|颜色)(?:强度|匹配|跟随|到|为|设为|约|\s)*(\d{1,3})\s*%/.exec(cmd)
 const match=opts.match||(/按(?:照)?(?:素材|导入|文件)(?:的)?顺序|依次取/.test(cmd)?'order':/优先(?:匹配)?(?:颜色|色彩|色调|色相)|按(?:照)?(?:颜色|色彩|色调)(?:来)?(?:选|配)|(?:色调|色彩|颜色)优先/.test(cmd)?'tone':'movement')
 const shortage=opts.shortage||(/严格|不足(?:时)?(?:报错|停止|终止|提醒|暂停|退出)|不(?:能|准|要|许)?(?:定格|补帧|补足)/.test(text)?'strict':/允许(?:重复|复用)|(?:不足|不够).*?(?:重复|复用)/.test(cmd)?'reuse':'hold')
 const grade=opts.grade??(weight?clamp(+weight[1]*.01,0,1):/跟随(?:色调|色彩)|匹配(?:色调|颜色|色彩)|统一到参考片/.test(cmd)?.42:0)
 assert(['order','tone','movement'].includes(match)&&['reuse','hold','strict'].includes(shortage)&&Number.isFinite(grade)&&grade>=0&&grade<=1,'参照剪辑设置无效')
 assert(opts.pins==null||Array.isArray(opts.pins)&&opts.pins.length<=1200&&opts.pins.every(x=>x&&assets.some(a=>a.kind!=='audio'&&x.asset===a.id)),'指定的镜头素材已移除、为参考片或超出范围。')
 const pace:PaceSpec={sheet,source:ref?.id,pins:opts.pins,policy:validPolicy(opts.policy||rules),match,grade,shortage,
   drive:opts.drive??/跟随运镜|补(?:上|出)?运镜|匹配运镜|模拟运镜|运镜跟随|静图运镜/.test(cmd),
   blend:opts.blend??!/只(?:用|做|要)?硬切|全部硬切|不(?:加|做|用|要|保留)(?:原有)?(?:转场|叠化)|忽略转场/.test(text),
   marks:opts.marks??/保留标记|切点标记|标记切点|加标记|镜号标记/.test(cmd),
   silent:opts.silent??(/(?:关闭|去掉|静音|去除|关掉|关|移除|关停)(?:素材|视频|原片)?原声|(?:素材|视频|原片)?原声(?:静音|关闭)|只要画面|全片静音/.test(cmd)||/不(?:用|要|需要)?(?:素材|视频|原片)原声/.test(text))}
 for(const x of [pace.drive,pace.blend,pace.marks,pace.silent])assert(typeof x==='boolean','节奏表选项不正确')
 const prompt=raw.replace(/(?:最短|最短镜头|最短镜头时长|镜头长度|镜头间隔)(?:为|约|至少|不少于|持续|[:：]|\s)*\d+(?:\.\d+)?\s*(?:秒|帧)/g,'')
 const goal=parseGoal({...spec,mode:'mix',prompt,pace},src)
 const target=goal.target||(sheet?sheet.length/sheet.fps:ref!.duration)
 assert(target>0&&target<=86400,'参照成片时长需在一天以内。')
 goal.target=target
 assert(!(pace.silent&&goal.protect),'保留原声与关闭素材原声相冲突。')
 const notes=[(sheet?'使用已校正的节奏表，共 '+sheet.rows.length+' 镜。':'从「'+ref!.name+'」测量切点与镜头变化。')+'只分析参考片的数值，画面和声音均不进入新时间线。',
    '按'+({order:'素材顺序',tone:'色调优先',movement:'运动优先'}[match])+'配画，目标 '+stepSec(target)+' 秒。'+(pace.blend?'按余量还原转场。':'全部硬切。')+(pace.grade?'色调匹配 '+Math.round(grade*100)+'%。':'')+(pace.drive?'为静止画面补运镜。':'')+(pace.silent?'关闭素材原声。':'保留素材原声。'),
    '优先保留 '+(opts.pins?.length||0)+' 个指定镜头。'+({hold:'画面不足时定格补齐。',reuse:'画面不足时允许复用，仍不够时定格补齐。',strict:'画面不足时停止，不重复也不定格。'}[shortage])]
 return {src,prompt,goal,assets,notes}
}
