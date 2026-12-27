
import {type Clip,type Sequence,type Project,clamp,assert,findClip} from '../core/model'
import {flat} from '../core/looks'
import {baseBands,bandNames,baseWheels} from '../core/grading'
import {matchShots} from '../desktop/match'
import {Job} from '../desktop/jobs'
import {instructions,type Goal} from './intents'

export function selective(c:Clip,raw:string){
 const text=instructions(raw)
 const grade=c.grade||flat
 const sec={...grade.secondary}
 let used=false
 if(/(?:重置|还原|移除|取消|删除|清除)(?:HSL|色轮|色彩匹配|白平衡|二级调色|局部调色)/i.test(text)){
   if(/色彩匹配/.test(text))delete sec.match
   if(/色轮/.test(text))delete sec.wheels
   if(/HSL|局部调色/i.test(text))delete sec.bands
   return {...grade,secondary:/二级调色/.test(text)?undefined:sec,...(/白平衡/.test(text)?{warmth:0,tint:0}:{})}
 }
 const avoid=/灰度|黑白/
 for(const clause of text.split(/[，,、；。;\n]/)){
   const region=/(阴影|暗部|中间调|中间色|高光|亮部|全局色轮)(?:色轮)?(?:稍微|略微|轻微|微微|稍|往|向|偏|加|调成|调到|调为|带点|加点|推向|染|色调|偏向|一点|\s)*(洋红|青|橙|红|紫|绿|黄|蓝)/.exec(clause)
   if(region){
     const i=/阴影|暗部/.test(region[1])?0:/中间/.test(region[1])?1:/高光|亮部/.test(region[1])?2:3
     const angle=baseBands()[bandNames.indexOf(region[2])].hue*Math.PI/180
     const strength=clamp(Number(clause.match(/(\d+)%/)?.[1]??(/微|稍/.test(clause)?11:26))/100,0,1)
     const w=structuredClone(sec.wheels||baseWheels())
     w[i]=[strength*Math.sin(angle),strength*Math.cos(angle),w[i][2]]
     sec.wheels=w;used=true
   }
   if(avoid.test(clause))continue
   const name=/(洋红|红|橙|黄|绿|青|蓝|紫)(?:色|调|区|通道)|肤色/.exec(clause)
   if(!name)continue
   const i=name[0]==='肤色'?1:bandNames.indexOf(name[1])
   const bands=structuredClone(sec.bands||baseBands())
   const k=bands[i]
   const quantity=clause.match(/([+-]?\d+(?:\.\d+)?)\s*(?:%|度|°)/)?.[1]
   const neg=/减少|减弱|降低|压低|调低|削弱|降饱和|偏暗|暗一|变暗|压暗|调暗|变淡|变浅|淡一|减|去色/.test(clause)
   const value=Number(quantity??(/稍|微/.test(clause)?9:20))*(neg?-1:1)
   if(/饱和|去色|浓一|淡一|变淡|增色/.test(clause))k.saturation=/去色/.test(clause)?-1:clamp(value/100,-1,2)
   else if(/色相/.test(clause))k.rotate=clamp(value,-180,180)
   else if(/明度|明亮度|亮度|变亮|提亮|压暗|变暗|调暗|亮一|暗一/.test(clause))k.lift=clamp(value/100,-1,1)
   else continue
   sec.bands=bands;used=true
 }
 if(used)return {...grade,secondary:sec}
}
export function requestsMatch(prompt:string){
 return /(?<!取消|重置|移除|删除|清除)(?:自动(?:校准|调整|校正)?白平衡|(?:对齐|统一|匹配)(?:镜头间|其他|其余|剩余|全片|所有|全部|选中|片段|镜头|画面|的|之间)*(?:颜色|调色|色调|色温|色彩)|(?:颜色|色彩|色调)(?:自动)?(?:对齐|统一|匹配))/.test(instructions(prompt))
}
export async function matchSequence(p:Project,s:Sequence,goal:Goal,job:Job,notes:string[],picked?:Set<string>){
 const text=instructions(goal.prompt)
 const auto=/自动(?:校准|调整|校正)?白平衡/.test(text)
 const lanes=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>!c.hidden&&c.asset))
 const main=lanes.at(-1)?.clips.filter(c=>c.asset&&!c.hidden)||[]
 const index=Number(/(?:按|参考|以|跟随|沿用|照着|对齐到|匹配到)?第\s*(\d+)\s*(?:个)?(?:镜头|段|镜)(?:的|来|为参考|为基准|作参考)?/.exec(text)?.[1]||(/末镜|最后一(?:个)?镜/.test(text)?main.length:1))-1
 const source=auto?undefined:main[index]?.id
 assert(auto||source,'没有找到指定的参考镜头')
 const only=/选中|所选|选择的|只改这/.test(text)
 const change=(only?lanes.flatMap(t=>t.clips):/所有轨|全部画面轨|跨轨/.test(text)?lanes.flatMap(t=>t.clips):main)
   .filter(c=>!c.hidden&&c.asset&&(!only||picked?.has(c.id)))
 const amount=Number(text.match(/(?:强度|匹配|统一)(?:颜色|色彩|色调|为|到|\s)*(\d+)\s*%/)?.[1]||80)/100
 const result=await matchShots(p,s,{targets:change.map(c=>c.id),source,amount,auto,protect:!/不(?:用|要)?保护肤色/.test(goal.prompt)},job,.61,.028)
 for(const x of result.changes)Object.assign(findClip(s,x.id)!.c,x.patch)
 notes.push(result.message)
}
