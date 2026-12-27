import {promises as f} from 'node:fs'
import type {Client} from './brain'
import {reviewRounds} from './review-guard'
import {objectTask,objectSettings} from './subject-command'
import type {Op} from '../core/edit'
import {type Project,type Clip,type Asset,active,mediaBy,assert} from '../core/model'
import {portraitPlan,defaultPortrait,type PortraitOptions} from '../core/portrait'
import {makePortrait,matchesOutput,matchingSelection} from '../desktop/portrait'
import {treatmentTitle,validTreatment,seedFrames,treatmentNames} from '../core/subject'
import {type Interpolation,interpolation,combinedRate,type WarpOptions,originalRange,speedPresets,makeWarp} from '../core/retime'
import {Projects,checkAssets} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {buildWarpAsset} from '../desktop/retime'
import {log} from '../desktop/system'
import {instructions,type Goal} from './intents'
const patterns:[RegExp,string][]=[
 [/快慢快|先快后慢再快|先快再慢再快/,'快慢快'],[/子弹时间/,'子弹时间'],[/冲刺变速|冲刺曲线|曲线变速.{0,5}冲刺/,'冲刺'],[/两次节拍|双节拍/,'两次节拍'],[/慢到快|由慢到快|慢变快|加速离场|逐渐加速/,'加速离场'],[/快到慢|由快到慢|快变慢|减速驶入|逐渐减速/,'驶入']
]
export function portraitRequest(text:string){
 const phrase=/(?:人像|人物|人形|主体|自动|智能|发丝)(?:智能|自动)?抠[像图]|抠(?:出|取|下)(?:人物|人像|人形|主体|人)|提取(?:人物|人像)(?:轮廓)?|(?:去掉|去除|移除|抠除|抠掉)(?:原有|人物|画面|人物的|人像的)?背景(?!音|声)|仅保留人物|只保留人像|去掉人像保留背景/
 if(!phrase.test(text)||/(?:不要|禁止|别|不用|避免)(?:自动|智能)?(?:人物|人像|主体)?(?:抠[像图出]|提取|去掉背景)/.test(text))return
 const reset=/(?:撤下|删除|移除|关掉|关掉|去掉|取消|撤销|关闭)(?:当前|选中的?)?(?:片段)?(?:的)?(?:人物|主体|人像|智能|自动)?抠[像图]/.test(text)
 const options:PortraitOptions={...defaultPortrait,quality:/精细|高精度|精抠/.test(text)?512:/快速|粗抠/.test(text)?256:384,invert:/反向抠|保留背景|去掉人像|移除人物|抠除人像/.test(text)}
 return {reset,options}
}
export function warpRequest(text:string){
 const reset=/恢复原速|恢复(?:为)?原片速度|清除变速|取消变速/.test(text)
 const positive=/取消倒放|取消反向播放|恢复正放|改回正放|正向播放|改成正放/.test(text)
 const reverse=/倒放|反向播放|倒着放|逆向播放/.test(text)
 const preset=patterns.find(([r])=>r.test(text))?.[1]||(/曲线变速|速度曲线/.test(text)?'快慢快':'')
 const method:Interpolation|undefined=/关闭补帧|重复帧|帧采样/.test(text)?'hold':/帧混合|混合帧/.test(text)?'blend':/快速光流|光流快速/.test(text)?'flowFast':/光流|智能补帧|平滑补帧|运动补帧|补中间帧|补帧/.test(text)?'flow':undefined
 const pitch=/保留音高|保持音高|保持原调|音高不变|不变调|变速不变音|声音不变调|不升调/.test(text)?true:/跟随变调|音高跟随|跟随音高/.test(text)?false:undefined
 if(!positive&&!reverse&&!preset&&!reset&&!method&&pitch===undefined)return
 const speed=(method||pitch!==undefined)&&!preset&&!reset?Number(/(\d+(?:\.\d+)?)\s*倍/.exec(text)?.[1]??(/慢放|慢动作|慢镜头|慢速|降速/.test(text)?.5:0)):0
 return {reset,method,speed,pitch,reverse:positive?false:reverse?true:undefined,preset,ripple:!/取消联动|独立变速/.test(text)}
}
export type TimePlan=(clips:Clip[],goal:Goal,notes:string[])=>Promise<Op[]>
/** Stage independent local media; the repository only sees one atomic commit at the end. */
export class TimeStaging{
 added:Asset[]=[]
 dependencies=new Set<string>()
 saved=false
 async release(){
   if(!this.saved)for(const a of this.added)await f.unlink(a.path).catch(log)
 }
 plan(p:Project,repo:Projects,job:Job,client?:Client):TimePlan{
  const epoch=repo.epoch,projectFile=repo.file
  return async (clips,goal,notes)=>{
   const mode=warpRequest(instructions(goal.prompt))
   const target=objectTask(goal.prompt)
   const portrait=target||portraitRequest(instructions(goal.prompt))
   const silhouette=async (prior:Op[]):Promise<Op[]>=>{
     if(!portrait)return prior
     const permitted=(a:Asset)=>!goal.ids?.length||goal.ids.includes(a.id)||this.added.includes(a)
     const visual=clips.filter(c=>c.type==='video'&&!c.adjustment)
     assert(visual.length,'请选择需要抠像的画面片段')
     for(const [index,before] of visual.entries()){
       await job.checkpoint()
       const cmd=prior.find(o=>o.op==='retime'&&o.id===before.id)
       const c=cmd?{...before,asset:cmd.asset,len:cmd.len,offset:cmd.offset}:before
       const {source,options}=portraitPlan(p,c,active(p).fps,portrait.options)
       const a=mediaBy(p,c.asset)
       assert(a&&permitted(a)&&permitted(source),'请同时授权当前片段和抠像对应的原片')
       if(portrait.reset)assert(a.portrait&&(!target||a.portrait.subject),'所选片段没有对应的抠像副本')
       this.dependencies.add(a.id);this.dependencies.add(source.id)
       const check=async()=>{
          job.check()
          assert(repo.epoch===epoch&&repo.p?.id===p.id&&(this.added.includes(source)||mediaBy(repo.p!,source.id)?.hash===source.hash),'抠像期间工程已切换或原片已移除')
          const checked={...source}
          await checkAssets([checked]);assert(!checked.offline&&!checked.changed,'请先重新链接抠像原片')
       }
       await check()
       if(target&&!target.reset){
         if(target.reuse){
           const old=a.portrait
           assert(old?.subject,'片段还没有物体选区。请先用名称、点或选框定位。')
           if(target.treatment)assert(validTreatment(target.treatment),'局部效果强度或参考帧数量超出范围')
           const anchors=seedFrames(old.subject,options).map(({f,...k})=>k)
           assert(anchors.some(k=>!k.empty),'裁切后选区的参考帧已不在片段内，请重新选取目标。')
           Object.assign(options,{quality:old.quality,feather:old.feather,margin:old.margin,smooth:old.smooth})
           options.subject={mode:old.subject.mode,anchors,...(target.treatment?{treatment:target.treatment}:{})}
         }else options.subject=await objectSettings(target,options,c,source,active(p).fps,goal.frame||0,client,notes)
         if(!target.reuse&&target.mode!=='flow'&&reviewRounds(goal)>0&&!/不(?:要)?(?:自动)?找回|不(?:要)?(?:自动)?补参考帧|保持参考帧/.test(goal.prompt))options.subject.recover=reviewRounds(goal) as 1|2
         await check()
       }
       const title=portrait.reset?'撤下抠像':treatmentTitle(options)
       job.say(title+' · '+(index+1)+' / '+visual.length+' · '+before.name.slice(0,80))
       let dst=portrait.reset?source:p.media.find(x=>permitted(x)&&matchesOutput(x,options))
       if(!dst){
         const progress={check:()=>job.check(),signal:job.signal,update:(v:number,d?:string)=>job.update(.06+.51*(index+v)/visual.length,d)}
         dst=await makePortrait(projectFile,source,options,progress,check,true,p.media.find(x=>permitted(x)&&matchingSelection(x,options)))
         p.media.push(dst);this.added.push(dst)
       }
       const recovered=dst.portrait?.subject?.anchors.filter(k=>k.automatic)
       if(target&&recovered?.length&&dst.portrait)notes.push('已自动补充参考帧 '+recovered.map(k=>Math.round((k.time-dst!.portrait!.first)*dst!.portrait!.fps)).join('、')+'。请检查是否为同一物体。')
       if(target&&dst.portrait?.weak?.length&&dst.notes)notes.push('抠像 · '+dst.notes)
       if(target&&dst.portrait?.reference!=null)notes.push('移除与修补 · 前后帧背景参考覆盖率约 '+(dst.portrait.reference*100).toFixed(1)+'%，请复核遮挡边缘。')
       if(target?.treatment?.op==='mosaic'){
          if(goal.export&&dst.portrait?.weak?.length)throw Error('打码存在跟踪不稳的区间，已停止自动导出。请在「物体抠像」中补参考帧，逐帧确认后导出。')
          notes.push('马赛克按跟踪选区应用。发布前请逐帧检查是否有遗漏。')
       }
       prior.push({op:'portrait',id:c.id,before:a.id,asset:dst.id,offset:portrait.reset?options.first:0})
     }
     notes.push((portrait.reset?'已撤下抠像，恢复 '+visual.length+' 段原片。':target?'已生成 '+visual.length+' 段'+(target.treatment?treatmentNames[target.treatment.op]:'物体透明')+'副本。可右键打开物体抠像，调整保留点、选框和参考帧。':'使用本机人像模型处理 '+visual.length+' 段画面，保留原片、画幅与混音。请复核发丝与快速动作边缘。'))
     return prior
   }
   if(!mode)return silhouette([])
   const fps=active(p).fps,scope=new Set(goal.ids)
   const eligible=clips.filter(c=>c.type!=='text'&&(!goal.protect||c.type!=='audio')&&!c.freeze&&mediaBy(p,c.asset)?.kind!=='image')
   assert(eligible.length,'倒放或曲线变速需要未锁定的视频或音频片段')
   const edits=eligible.map(c=>{
     const a=mediaBy(p,c.asset)
     assert(a&&(!scope.size||scope.has(a.id)&&(!a.warp||scope.has(a.warp.source))),'请授权所选片段和对应的变速原片')
     const old=originalRange(p,c,fps)
     const takeRate=c.speed!==1&&!!(mode.method||mode.pitch!==undefined||mode.speed)
     const opts:WarpOptions={takeRate,method:mode.method||old.method,pitch:mode.pitch??old.pitch,curve:mode.preset?speedPresets[mode.preset]:mode.speed?[[0,mode.speed],[1,mode.speed]]:takeRate?combinedRate(old.curve,c.speed):old.curve,reverse:mode.reverse??old.reverse,reset:mode.reset,ripple:mode.ripple}
     const {source,warp,len}=makeWarp(p,c,fps,opts)
     assert(!source.compound?.dirty,'请先更新复合片段，再对它应用变速')
     this.dependencies.add(c.asset!);this.dependencies.add(source.id)
     return {source,warp,c,len,takeRate}
   })
   const commands:Op[]=[]
   for(const [i,{source,warp,c,len,takeRate}] of edits.entries()){
     await job.checkpoint()
     const check=async()=>{
       job.check()
       assert(repo.epoch===epoch&&repo.p?.id===p.id&&mediaBy(repo.p!,source.id)?.hash===source.hash,'任务期间原片已移除或切换，未提交变速')
       const a={...source}
       await checkAssets([a]);assert(!a.offline&&!a.changed,'变速原片已更改，请先重新链接原片')
     }
     await check()
     const title=mode.reset?'恢复原速':((warp.reverse?'倒放':'')+(mode.preset||'')+(mode.method?interpolation[mode.method]:'')||'正放')
     job.say(title+' · '+(i+1)+' / '+edits.length+' · '+c.name.slice(0,80))
     const plain=!warp.method&&!warp.reverse&&warp.curve.every(x=>x[1]===1)
     let a=plain?source:p.media.find(a=>a.warp&&(!scope.size||scope.has(a.id)||this.added.includes(a))&&!a.offline&&!a.changed&&JSON.stringify(a.warp)===JSON.stringify(warp))
     if(a&&a!==source){
       const copy={...a};await checkAssets([copy]);if(copy.changed||copy.offline)a=undefined
     }
     if(!a){
       const progress={check:()=>job.check(),signal:job.signal,checkpoint:()=>job.checkpoint(),update:(v:number,d?:string)=>job.update(.06+.51*(i+v)/edits.length,d)}
       a=await buildWarpAsset(projectFile,source,warp,title,progress,check)
       this.added.push(a)
       p.media.push(a)
     }
     commands.push({op:'retime',id:c.id,before:c.asset,asset:a.id,offset:a===source?warp.first:0,len,takeRate,ripple:mode.ripple})
     if(mode.reset&&c.speed!==1)commands.push({op:'speed',ids:[c.id],value:1,ripple:mode.ripple})
   }
   notes.push('已处理 '+edits.length+' 个片段，'+(mode.reset?'恢复原速。':(mode.preset?'使用「'+mode.preset+'」速度曲线，':'')+(mode.speed?mode.speed+' 倍，':'')+(mode.pitch?'保留原声音高，':'')+(mode.method?'应用'+interpolation[mode.method]+'，':'')+(mode.reverse===true?'倒序播放。':mode.reverse===false?'恢复正放。':'保留原有方向。'))+'可在时间属性里重新编辑。')
   return silhouette(commands)
  }
 }
}
