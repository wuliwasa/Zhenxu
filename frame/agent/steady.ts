import {type Clip,type Sequence,type Project,mediaBy,assert,clamp} from '../core/model'
import {type Smoothing,steadyDefault,motionMap,covers} from '../core/steady'
import type {Job} from '../desktop/jobs'
import {traceCamera} from '../desktop/steady'
export {steadyRequest} from '../core/steady'
import {steadyRequest} from '../core/steady'
const negative=/(?:取消|停用|移除|删除|解除|关闭|去掉)(?:视频|片段|镜头|智能|自动|手持|原有的?|选中的?|画面|的|一键)*(?:防抖|稳像|稳定画面|画面稳定)/
export async function stabilize(p:Project,s:Sequence,items:Clip[],text:string,notes:string[],job?:Job,strict=true){
 if(!steadyRequest.test(text))return
 const targets=items.filter(c=>c.type==='video'&&!c.adjustment&&!c.freeze&&!c.locked&&c.len>=3&&mediaBy(p,c.asset)?.kind==='video')
 if(strict)assert(targets.length,'防抖需要未锁定的视频片段。')
 if(negative.test(text)){
   for(const c of targets)delete c.steady
   notes.push('移除 '+targets.length+' 个镜头的防抖设置。')
   return true
 }
 const strength=/(?:防抖|稳像|稳定画面|防抖强度|稳定强度|稳像强度|强度)(?:为|设为|设成|到|调到|至|[:：]|\s)*(\d+(?:\.\d+)?)\s*%/.exec(text)
 const cap=/(?:最多|上限|限制|裁掉|裁切|裁边|放大不超过|缩放不超过)(?:放大|缩放|裁边|裁切|为|设为|到|至|[:：]|\s)*([\d.]+)\s*(%|倍)/.exec(text)
 const zoom=cap?+cap[1]/(cap[2]==='%'?100:1):undefined
 const radius=/(?:平滑|防抖窗口|抑制窗口)(?:时间|周期|窗口|范围|半径|为|设为|到|至|[:：]|\s)*(\d+(?:\.\d+)?)\s*秒/.exec(text)
 const bg=/避开人物|忽略主体|忽略中央|只看背景|以背景为准|忽略前景|看背景/.test(text)
 const params:Smoothing={
   mode:/固定机位|锁机位|三脚架|固定镜头/.test(text)?'fixed':/不处理旋转|不转动|仅平移|只校正平移/.test(text)?'xy':'natural',
   amount:strength?clamp(+strength[1]/100,0,1):/轻度|轻微|轻一点/.test(text)?.56:/强力|强防抖|大幅|尽量稳/.test(text)?1:steadyDefault.amount,
   radius:radius?clamp(+radius[1],.05,3):steadyDefault.radius,
   zoom:zoom==null?steadyDefault.zoom:clamp(zoom<1?zoom+1:zoom,1,2)
 }
 let reduced=0,low=0,total=0
 const measured=targets.reduce((n,c)=>n+c.len,0)
 for(const c of targets){
    job?.check()
    const a=mediaBy(p,c.asset)!
    const path=c.steady&&c.steady.path.background===bg&&covers(c.steady,c,s.fps)?c.steady.path:(await traceCamera(a,c,s.fps,bg,{
       signal:job?.signal||new AbortController().signal,check:()=>job?.check(),update:(r,msg)=>job?.update(.31+.14*(total+c.len*r)/measured,msg)
    })).path
    c.steady={...params,path}
    total+=c.len
    const info=motionMap(c.steady)
    reduced+=info.reduced
    low+=info.weaks.length
 }
 if(targets.length)notes.push('本机稳像 '+targets.length+' 段，保留可调整的运动轨迹。'+(reduced?'边缘保护限制 '+reduced+' 个采样点的强度。':'')+(low?'有 '+low+' 个低置信度点，请检查遮挡。':''))
 return true
}
