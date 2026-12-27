import {type Project,active,lengthOf,assert,type HistoryRow} from '../core/model'
import {type CompareSpec,type Comparison,checkBounds,validRequest,reviewSize,components} from '../core/conform'
import {full,pixelAt,type Region} from '../core/review'

const fields=new Set('project sequence revision asset from to shift short deep subs epsilon minimum scope area lag requestId'.split(' '))
/** Never allow a historical project outside the editor. A revision can reference
 * footage that no longer belongs to the authorized selection. */
export function externalCheck(p:Project,x:any){
 const s=active(p)
 assert(x&&typeof x==='object'&&Object.keys(x).every(k=>fields.has(k))&&typeof x.asset==='string'&&x.asset,'验版仅支持已授权的视频作为基准')
 const spec:CompareSpec={id:x.project,sequence:x.sequence,revision:x.revision,asset:x.asset,at:x.from??0,stop:x.to??lengthOf(s),
   shift:x.shift??0,short:x.short??540,deep:x.deep??false,subs:x.subs??true,epsilon:x.epsilon??(x.deep?32:8),minimum:x.minimum??12,scope:x.scope??'all',area:x.area??full,lag:x.lag??3}
 validRequest(p,spec)
 const {w,h}=reviewSize(s,spec.short)
 assert(checkBounds(w,h,spec.area,spec.scope).total>=spec.minimum,'所检区域小于最少变化像素')
 return spec
}
export function checkReport(result:Comparison,width:number,height:number,offset:number){
 const {spec,w,h,items,runs,checked,flagged,offsets,peak,start,stop,fps}=result
 assert(Number.isSafeInteger(offset)&&offset>=0&&offset<=items.length,'验版报告页码无效')
 const page=items.slice(offset,offset+32).map(d=>({from:d.start,to:d.end,frame:d.at,code:d.code,shift:d.shift,confidence:d.confidence,box:d.box,
   pin:[d.x,d.y],pixel:pixelAt([d.x,d.y],width,height),pixels:d.pixels,fraction:d.fraction,component:components[d.plane],delta:d.peak,mean:d.mean}))
 return {project:spec.id,sequence:spec.sequence,revision:spec.revision,asset:spec.asset,fps,width,height,w,h,deep:spec.deep,subs:spec.subs,epsilon:spec.epsilon,minimum:spec.minimum,
  from:start,to:stop,shift:spec.shift,partial:start!==spec.at||stop!==spec.stop,checked,flagged,offsets,peak,runs,returned:items.length,
  truncated:runs>items.length,items:page,next:offset+page.length<items.length?offset+page.length:null}
}

export function isVersionCheck(text:string){
 const prompt=text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/g,'')
 return !/(?:不要|不用|别|无需|跳过)(?:再|做|进行)?(?:逐帧)?(?:验版|比对|对版|比较)/.test(prompt)&&
   /(?:逐帧(?:检查版本|比对|验版|对版|比较)|(?:^|[，,。\s])(?:请|帮我)?(?:验版|对版)|(?:和|对照|相比|跟|与)\s*(?:上一?版|v\s*\d+|历史版本|基准视频).{0,20}(?:查差异|找差异|比对|比较|找不同|查错位|检查差异|有何变化|有什么变化))/i.test(prompt.trim())
}
export type CheckOrder={spec:CompareSpec;brightness:number;label:string;notes:string[]}
/** Resolve only an explicit baseline, a single chosen video, or an available
 * prior revision. Never guess between multiple videos sharing a name. */
export function planVersionCheck(p:Project,history:HistoryRow[],text:string,picked:string[]):CheckOrder{
 const s=active(p),total=lengthOf(s),versions=history.filter(x=>x.revision<p.revision).sort((a,b)=>b.revision-a.revision)
 assert(total>0,'验版需要时间线上已有画面')
 const quoted=text.match(/[“「"]([^”」"]+)[”」"]/u)?.[1]?.trim()
 const prompt=text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/g,'').toLowerCase()
 const revision=prompt.match(/(?:v|版本)\s*0*([0-9]+)/)
 const previous=/上(?:一)?版|上一个版本|历史版/.test(prompt)
 const byAsset=!!quoted||/选中(?:的)?(?:视频|素材)|所选|基准(?:视频|素材)|参考(?:片|文件|视频)/.test(prompt)
 const available=p.media.filter(a=>a.kind==='video'&&!a.offline&&!a.changed)
 let asset:string|undefined,baseline:number|undefined,label:string
 assert(!(byAsset&&revision),'请只指定一个基准，可选历史版本或已导入视频')
 if(byAsset||!revision&&!previous&&picked.length){
   const found=quoted?available.filter(a=>a.name===quoted||a.name.replace(/\.[^.]+$/,'')===quoted):available.filter(a=>picked.includes(a.id))
   assert(found.length===1,quoted?'请用引号写出唯一的已导入视频名，含扩展名':'请在素材库选中一条基准视频，或在要求中用引号写明文件名')
   asset=found[0].id;label=found[0].name
 }else{
   const item=revision?versions.find(v=>v.revision===+revision[1]):versions[0]
   assert(item,'未找到所选历史版本。可先导入基准视频，再用引号指定文件名。')
   baseline=item.revision;label='v'+item.revision+' · '+item.label
 }
 const deep=/(?:10\s*(?:位|bit)|单像素|精查)/.test(prompt)&&!/8\s*(?:位|bit)/.test(prompt)
 const short=/原画|原尺寸|4k|单像素|精查/.test(prompt)?0:/1080\s*p/.test(prompt)?1080:/720\s*p/.test(prompt)?720:/快速|270\s*p/.test(prompt)?270:540
 const epsilon=prompt.match(/容差\s*(?:为|设为|=|[:：])?\s*(\d+)/)
 const minimum=prompt.match(/(?:最少|至少|最小)\s*(?:变化|为|=|[:：])?\s*(\d+)\s*(?:px|像素)/)
 const offset=prompt.match(/(?:基准|参考|上版)?\s*(?:时间)?(?:偏移|延后|提前|后移|前移)\s*([+-]?\d+)\s*帧/)
 const lag=prompt.match(/(?:搜索|错位)\s*(?:范围)?\s*(?:±|\+\/-)?\s*(\d+)\s*帧/)
 const bounds=prompt.match(/(?:di|帧号)\s*(\d+)\s*(?:到|至|[-–~])\s*(?:di)?\s*(\d+)/)
 const selected=/入出点|入点到出点|标记区间/.test(prompt)
 assert(!selected||s.in!=null&&s.out!=null,'请先在时间线设置入点和出点')
 const area=prompt.match(/(?:框内|框外|区域|方框)\s*[（(]?\s*(\d+)\s*[,，]\s*(\d+)\s*[,，]\s*(\d+)\s*[,，]\s*(\d+)/)
 const scope=/框外|排除区域/.test(prompt)?'outside':area?'inside':'all'
 assert(area||!/框内|框外|指定区域|排除区域/.test(prompt),'范围写成「框内 (左, 上, 宽, 高)」，使用本版像素坐标')
 const rect:Region=area?[+area[1]/s.w,+area[2]/s.h,+area[3]/s.w,+area[4]/s.h]:full
 const spec:CompareSpec={id:p.id,sequence:s.id,revision:p.revision,asset,baseline,at:bounds?+bounds[1]:selected?s.in!:0,stop:bounds?+bounds[2]+1:selected?s.out!:total,
  shift:offset?+offset[1]*(/前移|提前/.test(offset[0])?-1:1):0,short,deep,subs:!/(?:略过|跳过|不含|忽略|隐藏|去掉|不看|不带)(?:对白)?字幕/.test(prompt),epsilon:epsilon?+epsilon[1]:/无容差|零容差/.test(prompt)?0:/单像素|精查/.test(prompt)?2:deep?32:8,minimum:minimum?+minimum[1]:/单像素|精查/.test(prompt)?1:12,
  scope,area:rect,lag:/不查错位|关闭错位/.test(prompt)?0:lag?+lag[1]:3}
 validRequest(p,spec)
 const {w,h}=reviewSize(s,short)
 assert(checkBounds(w,h,spec.area,spec.scope).total>=spec.minimum,'所检区域过小，请检查坐标和最少变化像素设置')
 return {spec,brightness:/2[.．]35|提亮暗部/.test(text)?2.35:1,label,notes:['DI '+spec.at+' – '+(spec.stop-1)+' · '+w+' × '+h+' · '+(deep?10:8)+' 位',
   '容差 '+spec.epsilon+' · 至少 '+spec.minimum+' px · '+(spec.subs?'含对白字幕':'忽略对白字幕'),
   (area?(scope==='outside'?'框外':'框内')+' '+area.slice(1).join(', '):'完整画面')+' · 基准偏移 '+spec.shift+' 帧 · '+(spec.lag?'查错位 ±'+spec.lag+' 帧':'不查错位')]}
}
