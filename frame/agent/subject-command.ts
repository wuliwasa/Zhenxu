import {type Asset,type Clip,assert,clamp} from '../core/model'
import {defaultPortrait,type Portrait,type PortraitOptions} from '../core/portrait'
import {blankSeed,seedTime,anchorFrame,validSubject,hasSeed,type Subject,type Relay,type Seed} from '../core/subject'
import type {Client} from './brain'
import {instructions,numeric} from './intents'
import {locateSubject} from './locate'

import {subjectWords} from './intents'
import {type Treatment,type Operation,plainTreatment,validTreatment} from '../core/subject'
export {subjectWords}
export type ObjectTask={reset:boolean;options:PortraitOptions;mode:Relay;label?:string;raw:string;treatment?:Treatment;reuse?:boolean}
const repairCue=/(?:补齐|填补|修补|补上?|修复)(?:缺失的?)?背景|(?:移除|消除|擦除|抹去|去除)(?:画面中的?)?(?:物体|物件|目标|「」)(?!抠像)|(?:物体|目标|物件)(?:移除|修补|擦除|消除)|擦掉目标|移除与修补/
function purpose(text:string):Treatment|undefined{
 const op:Operation=repairCue.test(text)?'repair':/黑白遮罩|输出遮罩|亮度遮罩|输出黑白蒙版/.test(text)?'alpha':/纯色覆盖|纯色填充|涂成|遮成|色块覆盖/.test(text)?'color':/马赛克|打码|像素化/.test(text)?'mosaic':/柔焦|虚化|模糊/.test(text)?'blur':/去色|黑白|褪色/.test(text)?'mute':/轮廓光|发光|高亮轮廓|霓虹/.test(text)?'neon':/压暗|变暗/.test(text)?'shade':'isolate'
 if(op==='isolate')return
 const fallback=op==='mute'||op==='color'?100:60
 const power=Number(/(?:强度|覆盖率|色块大小|补边宽度|虚化|去色|压暗)\s*(?:为|到|设为)?\s*(\d+)\s*%?/.exec(text)?.[1]??fallback)
 const span=Number(/(?:前后各?(?:参考)?|参考范围)\s*(\d+)\s*帧/.exec(text)?.[1]??plainTreatment.span)
 const color=text.match(/#[a-f0-9]{6}\b/i)?.[0]||(/涂黑|黑色|遮成黑/.test(text)?'#000000':/白色|涂白/.test(text)?'#ffffff':plainTreatment.color)
 return {op,power,span,color}
}
export function withoutSubjectStyle(text:string){
 return text.replace(/(?:背景|物体|目标)?(?:去色|轮廓发光|发光|黑白遮罩|黑白蒙版|亮度遮罩|遮罩|虚化|模糊|发光|马赛克|打码|像素化|黑白|霓虹|柔焦|压暗|移除与修补|纯色覆盖|跟踪物体|擦除物体|移除物体)(?:背景|目标|物体)?/g,' ')
}
export function objectTask(prompt:string):ObjectTask|undefined{
 const text=instructions(prompt)
 if(!subjectWords.test(text))return
 const reset=/(?:撤下|清除|取消|恢复|去掉|关闭|撤销|删除)(?:选中的?|当前)?(?:物体|物品|物件|目标|商品|跟踪)抠(?:像|图)/.test(text)
 const mode:Relay=/只跟踪|仅跟踪|单纯跟踪/.test(text)?'flow':/逐帧识别|每一?帧识别/.test(text)?'frame':/精细|精抠|高精度/.test(text)?'detail':'adaptive'
 const options:PortraitOptions={...defaultPortrait,quality:/精细|高精度|精抠/.test(text)?512:/快速|粗抠/.test(text)?256:384,feather:.65,smooth:.55,invert:/反选|反向抠|保留背景|排除物体/.test(text)}
 const feather=text.match(/羽化\s*(?:为|到|设为)?\s*([\d.]+)/),amount=text.match(/(?:边缘)?(收缩|扩展)\s*(\d+)\s*(?:像素|px)/i)
 if(feather)options.feather=+feather[1]
 if(amount)options.margin=+amount[2]*(amount[1]==='收缩'?-1:1)
 const treatment=purpose(text)
 if(treatment)options.invert=treatment.op!=='repair'&&(options.invert||/(?:背景|其余区域|其他部分).{0,5}(?:去色|模糊|虚化|黑白|压暗|打码|马赛克)|(?:去色|模糊|虚化|压暗|打码|马赛克)背景/.test(text))
 const quoted=prompt.match(/(?:抠[取出]|目标(?:是|为)?|保留|跟踪|选择|物体抠像|只把|单独给|圈出|给|把|(?:移除|消除|擦除|去除|抹去)(?:物体|物件|目标)?|物体打码|物体虚化|物体移除)[\s=:：,，]*(?:画面中的?)?\s*[“「『"'‘]([^”」』"’'\n]{1,64})[”」』"’']/)?.[1]
 const ordinary=text.match(/(?:抠[取出]|目标(?:是|为)|物体抠像\s*[:：])\s*(?:画面中的?)?([^。；;,，!！\n]{1,40})/)?.[1]?.replace(/(?:并|然后|接着|且)(?:保持|保留|导出|跟踪|生成|只).*/,'')
 const value=quoted||ordinary
 const label=value&&!/^(?:目标|选区|物体|主体|「」)$/.test(value)?value.trim():undefined
 return {mode,options,reset,label,raw:text,treatment,reuse:!label&&/沿用选区|沿用上次|原有选区|原选区|上次的?选区|已抠出的?目标/.test(text)}
}
function numbers(value:string){
 const text=value.split(/\s*[,，、]\s*|\s+/).filter(Boolean)
 assert(text.length>=2&&text.every(t=>/^(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(t)),'坐标写成（横向,纵向），单位是原片像素或百分比')
 return text
}
const unit=(v:string,size:number,center=false)=>{
 if(v.endsWith('%'))return Number(v.slice(0,-1))/100
 return (Number(v)+(center?.5:0))/size
}
const selector=/(保留点|排除点|选取点|添加点|点选|选框|矩形框|目标框|参考点|坐标)\s*(?:(?:为|在|是|[:：=])\s*)?\(([^)]*)\)/g
const location=/(?:片段帧(?:号)?\s*(\d+)|第\s*(\d+)\s*帧|(?:画面)?DI\s*(\d+)|(?:片段|第)\s*(\d+(?:\.\d+)?)\s*秒)/i
export function targetKeys(request:ObjectTask,plan:Portrait,c:Clip,source:Asset,fps:number,playhead:number){
 const parts=numeric(request.raw).split(/[;。\n]/)
 const keys=new Map<number,Seed>()
 let focus=anchorFrame(plan,c,fps,clamp(playhead-c.start,0,c.len-1))
 let nominated=false
 for(const phrase of parts){
   const m=phrase.match(location)
   if(m){
     const n=m[1]?+m[1]:m[2]?+m[2]-1:m[3]?Math.round((+m[3]-c.start)/fps*c.speed*plan.fps):Math.round(+m[4]*plan.fps)
     assert(n>=0&&n<plan.count,'参考帧超出片段，请使用从 0 起算的片段帧号')
     focus=n;nominated=true
   }
   const at=seedTime(plan,focus)
   if(/从此帧隐藏|目标不可见|隐藏目标/.test(phrase)){
     keys.set(focus,{...blankSeed(at),empty:true});continue
   }
   const item=keys.get(focus)||blankSeed(at)
   for(const q of phrase.matchAll(selector)){
      const vals=numbers(q[2])
      if(q[1].includes('框')){
        assert(vals.length===4,'选框请写成（左,上,宽,高），使用原片像素或百分比')
        item.box=[unit(vals[0],source.w),unit(vals[1],source.h),unit(vals[2],source.w),unit(vals[3],source.h)]
      }else{
        assert(vals.length===2,'参考点请写成（横向,纵向），使用原片像素或百分比')
        item.points.push([unit(vals[0],source.w,true),unit(vals[1],source.h,true),q[1]==='排除点'?0:1])
      }
      keys.set(focus,item)
   }
 }
 if(!keys.size&&/选框|保留点|参考点|选取点|排除点|目标框/.test(request.raw))throw Error('需要明确的坐标，例如「保留点 (40%,50%)」或「选框 (120,60,90,80)」')
 return {keys,focus,nominated}
}
export async function objectSettings(request:ObjectTask,plan:Portrait,c:Clip,source:Asset,fps:number,playhead:number,client:Client|undefined,notes:string[]):Promise<Subject>{
 const {keys,focus,nominated}=targetKeys(request,plan,c,source,fps,playhead)
 if(![...keys.values()].some(k=>hasSeed(k)&&!k.empty)){
   const label=request.label
   assert(label,'请写明目标，例如「物体抠像，抠出“左边的黄色圆盘”」。也可写「保留点 (40%,50%)」。')
   const frames=new Set(nominated?[focus]:[focus,Math.floor(plan.count*.5),Math.floor(plan.count*.75)])
   for(const frame of frames){
      if(keys.get(frame)?.empty)continue
      const found=await locateSubject(client,source,plan,seedTime(plan,frame),label,notes)
      if(found){
        const extra=keys.get(frame)?.points||[]
        if(extra.length){found.points.push(...extra);delete found.choice}
        keys.set(frame,found);break
      }
      if(!client||client.calls>=client.maxCalls)break
   }
   assert([...keys.values()].some(k=>hasSeed(k)&&!k.empty),'在检查的参考画面中没有找到可靠的「'+label+'」轮廓。可改用另一帧，或在原片上点选目标。')
 }
 if(request.treatment)assert(validTreatment(request.treatment),'强度请用 1 到 100 的整数，修补前后参考范围为 1 至 90 帧')
 const subject:Subject={mode:request.mode,...(request.treatment?{treatment:request.treatment}:{}),anchors:[...keys.values()].sort((a,b)=>a.time-b.time)}
 assert(validSubject(subject),'请检查原片坐标、参考帧与选框范围。每个可见参考帧至少需要一个保留点或选框。')
 return subject
}
