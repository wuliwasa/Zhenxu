import {assert, type Sequence, lengthOf} from '../core/model'
import {impactOp,impactPresets,type ImpactId} from '../core/impact'
import type {Op} from '../core/edit'

// Named quick effects share the inspector's preset definitions. The caller first strips
// quoted titles and instructions that were explicitly negated.
const labels=new Map<string,ImpactId>(impactPresets.map(t=>[t.name,t.id]))
labels.set('速度线','speedlines')
labels.set('气流冲击','shockwave')
labels.set('能量冲击','shockwave')
labels.set('shockwave','shockwave')
labels.set('speedlines','speedlines')
const matcher=new RegExp([...labels.keys()].sort((a,b)=>b.length-a.length).join('|'),'gi')
const generateImpact=new RegExp('生成一(?:个|层|道|次)?\\s*(?='+matcher.source+')','gi')
// “生成一个冲击波” describes the layer, not a request to reassemble the whole film.
export const assemblyIntent=(text:string)=>text.replace(generateImpact,'添加')
export function impactHint(text:string){
 return !!text.match(matcher)
}
const fields=new Set(['op','kind','start','seconds','strength','x','y'])
export function directImpact(s:Sequence,item:Op):Op{
 assert(Object.keys(item).every(key=>fields.has(key)),'冲击与氛围特效只接受 kind、start、seconds、strength、x、y')
 const preset=impactPresets.find(t=>item.kind===t.id)
 assert(preset,'未找到指定的冲击或氛围预设')
 const {start,seconds,strength,x,y}=item
 assert(Number.isSafeInteger(start)&&start>=0&&start<lengthOf(s),'特效起点超出时间线')
 assert(seconds===undefined||Number.isFinite(seconds)&&seconds>=.1&&seconds<=30,'特效时长范围为 0.1 到 30 秒')
 for(const number of [strength,x,y])assert(number===undefined||Number.isFinite(number)&&number>=0&&number<=100,'特效强度和中心坐标应在 0 至 100 之间')
 return impactOp(s,preset.id,start,{seconds,strength,x,y})
}
const center=/(?:中心|冲击点|爆发点|圆心)(?:位置|坐标|定在|设在|设为|放在|为|在|到|[:=]|\s)*\(?\s*(-?\d+(?:\.\d+)?)\s*(?:%[\s,、]*|[,、\s]+)(-?\d+(?:\.\d+)?)\s*%?/
const side=/(?:中心|冲击点|爆发点|圆心)(?:位置|定在|设在|设为|放在|为|在|到|[:=]|\s)*(左上|左下|右上|右下|左侧|右侧|上方|下方|正中|中间)/
export function timedImpact(s:Sequence,positive:string,start:number,stop?:number){
 const hits=positive.match(matcher)
 if(!hits?.length)return
 assert(!/取消|删除|移除|去掉|关闭|撤销|清空|禁用|清除|保留已有|重置|旁路/.test(positive),'要移除或调整特效，请先选中对应的特效层再操作')
 assert(!/切一刀|分割|定格|加标记|打标|加文字|加标题|片名|剪掉|变速|音量|静音|淡入|淡出|调色|旋转|缩放/.test(positive),'请用 → 将定时特效与其他剪辑操作分开')
 assert(hits.length===1,'请分别指定每个特效的时间点，例如「在第 1 秒加冲击波，在第 3 秒加浮空余烬」')
 const duration=/(?:持续|时长|长达|长度|维持|保持|用时|延续|播放)?(?:约|为|是|设为|设成|[:=]|\s)*(-?\d+(?:\.\d+)?)\s*(秒钟?|帧|s\b)/i.exec(positive)
 const specified=duration?+duration[1]/(duration[2]==='帧'?s.fps:1):undefined
 if(stop!==undefined&&specified!==undefined)assert(Math.round(specified*s.fps)===stop-start,'特效区间和持续时间不一致')
 const seconds=stop!==undefined?(stop-start)/s.fps:specified
 const intensity=/(?:强度|混合|浓度|力度)(?:为|调到|设为|[:=]|\s)*(-?\d+(?:\.\d+)?)/.exec(positive)
 const strength=intensity?Number(intensity[1]):/轻微|轻度|柔和|少量/.test(positive)?40:undefined
 const pos=center.exec(positive),region=side.exec(positive)?.[1]
 const x=pos?+pos[1]:region?region.includes('左')?20:region.includes('右')?80:50:undefined
 const y=pos?+pos[2]:region?region.includes('上')?20:region.includes('下')?80:50:undefined
 const op=directImpact(s,{op:'impact',kind:labels.get(hits[0].toLowerCase()),start,seconds,strength,x,y})
 return {op,label:hits[0]}
}
