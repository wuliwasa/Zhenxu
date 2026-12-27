
import {assert,clamp} from './model'

/** Five successive portions of the film. Weights describe screen time,
 * pace is the preferred median shot duration, and movement is relative
 * to the submitted footage. No music, render assets or source paths. */
export type Arc={name:string;beats:string[];weight:number[];pace:number[];motion:number[];marks:boolean}
const curve=(name:string,beats:string,weight:number[],pace:number[],motion:number[]):Arc=>({name,beats:beats.split(' '),weight,pace,motion,marks:true})
export const arcs=[
 curve('剧情推进','引子 交代 冲突 转折 余韵',[10,24,28,22,16],[1.7,3.6,2.2,1.55,3.75],[63,25,64,88,24]),
 curve('动作预告','抢眼开场 铺垫 追逐 高潮 落点',[12,21,28,27,12],[.95,2.3,1.25,.78,2.55],[90,32,78,97,30]),
 curve('商品展示','亮相 场景 细节 演示 全貌',[14,19,29,23,15],[1.75,2.7,1.85,1.45,3.5],[62,35,25,80,15]),
 curve('情绪短片','环境 人物 累积 爆发 留白',[16,23,24,20,17],[4.6,3.2,2.65,1.8,5.2],[12,30,47,78,8]),
 curve('纪实观察','定位 过程 细部 结果 回望',[17,26,18,24,15],[4.4,3.7,2.8,3.9,5.6],[21,49,23,61,19]),
 curve('旅途记录','抵达 环境 沿途 体验 离开',[11,22,26,25,16],[1.8,3.6,2.1,1.55,3.95],[73,22,51,86,18]),
 curve('节奏快剪','起拍 展开 变奏 加速 收束',[12,21,26,27,14],[.85,1.35,.96,.6,1.9],[81,46,69,94,42]),
 curve('漫画短剧','悬念 对话 反应 揭示 定场',[11,27,21,24,17],[1.6,3.35,2.3,1.65,3.4],[78,22,47,83,16])
] as const
export const arcTrigger=/(?:导演剪辑|导演模式|导演式剪辑)/
export const arcWidths=[['weight','分段占比',1,100,1,'%'],['pace','建议镜长',.2,30,.05,'秒'],['motion','运动偏好',0,100,1,'%']] as const
export function copyArc(q:Arc):Arc{
 return {...q,beats:[...q.beats],weight:[...q.weight],pace:[...q.pace],motion:[...q.motion]}
}
export function readArc(text:string):Arc|undefined{
 if(!arcTrigger.test(text))return
 const compact=text.replace(/\s/g,'')
 const specified=compact.match(/(?:导演剪辑|导演模式|导演式剪辑)[·.，,:：]?(.{4})/)?.[1]
 const exact=arcs.findIndex(v=>specified===v.name)
 const k=exact<0?arcs.findIndex(v=>compact.includes(v.name)):exact
 const inferred=/预告|动作|打斗|战斗|武侠/.test(compact)?1:/产品|广告|商品|种草|带货/.test(compact)?2:/情绪|抒情|唯美|慢剪/.test(compact)?3:/纪实|纪录/.test(compact)?4:/旅|风光|游记|vlog/i.test(compact)?5:/快剪|高燃|卡点/.test(compact)?6:/漫画|漫剧/.test(compact)?7:0
 const q=copyArc(arcs[k<0?inferred:k])
 for(const [key,title,lo,hi] of arcWidths){
   const raw=compact.match(new RegExp(title+'[=：:]?([0-9./]+)'))?.[1]
   if(!raw)continue
   const values=raw.split('/').map(Number)
   assert(values.length===5&&values.every(v=>Number.isFinite(v)&&v>=lo&&v<=hi),'请检查'+title+'，需填写 5 个 '+lo+' 到 '+hi+' 的数值，用 / 分隔。')
   q[key]=values
 }
 if(/省略段落标记|隐藏段落标记|关闭段落标记/.test(compact))q.marks=false
 return q
}
export function arcPrompt(q:Arc){
 const def=arcs.find(v=>q.name===v.name)!
 const custom=arcWidths.flatMap(([key,title])=>def[key].some((a,i)=>a!==q[key][i])?[title+'='+q[key].join('/')]:[])
 return ['导演剪辑 · '+q.name,...custom,...(q.marks?[]:['关闭段落标记'])].join('，')
}
/** Strip only our leading command. Preserve quoted titles and subsequent actions. */
export function arcBody(prompt:string){
 return prompt.replace(/^\s*(?:导演剪辑|导演式剪辑|导演模式)\s*[·.，,：:]?\s*(剧情推进|动作预告|商品展示|情绪短片|纪实观察|旅途记录|节奏快剪|漫画短剧)?(?:[，,]\s*(?:(?:分段占比|建议镜长|运动偏好)=[0-9./]+|关闭段落标记))*[，,。\s]*/,'').trim()
}
export function explicitCount(text:string){
 const m=/(?:剪成|拆成|总共|排序成|使用|剪出|保留|正好|安排|控制在|要|选取|用|共|取|只选|仅选|选|含|分成|做成|给我)(?:出|精选|不同的?|画面|刚好|一共|总共|为|约|\s)*(\d{1,3})\s*(?:个|段)?(?:画面镜头|镜头|分镜)(?!表)/.exec(text)
 return m?clamp(+m[1],1,500):/一镜到底|一个镜头到底|单镜到底/.test(text)?1:0
}
export const amount=(rows:number[])=>rows.reduce((k,n)=>k+n,0)
export const cutCount=(q:Arc,seconds:number)=>Math.max(1,Math.round(amount(q.weight.map((v,i)=>v/q.pace[i]))*seconds/amount(q.weight)))
export type Part={stage:number;motion:number;pace:number;weight:number;start:number;end:number}

/** Allocate the requested whole frames by a bounded proportional fit.
 * An exact target is obtained whenever the capacities can accommodate it.
 * No active shot gets a zero length, and one shot cannot borrow source
 * frames from its neighbour. */
export function fitFrames(ideal:number[],cap:number[],target:number,minimum=1){
 const n=ideal.length
 assert(cap.length===n&&target>=n&&Number.isSafeInteger(target)&&Number.isSafeInteger(minimum)&&minimum>=1&&ideal.every(v=>Number.isFinite(v)&&v>0)&&cap.every(v=>Number.isSafeInteger(v)&&v>0),'镜头排布数据有误，请检查片段数量和总时长。')
 if(!n)return []
 const count=Math.min(amount(cap),target)
 const floor=Math.min(minimum,Math.floor(count/n))
 const base=cap.map(x=>Math.min(x,floor))
 if(count===amount(base))return base
 if(count===amount(cap))return cap.slice()
 let lo=0,hi=0
 for(let i=0;i<n;i++)hi=Math.max(hi,cap[i]/ideal[i])
 const test=(k:number,i:number)=>Math.max(base[i],Math.min(ideal[i]*k,cap[i]))
 for(let j=0;j<44;j++){
    const k=(lo+hi)*.5
    let sum=0
    for(let i=0;i<n;i++)sum+=test(k,i)
    if(sum<count)lo=k
    else hi=k
 }
 const raw=ideal.map((_,i)=>test(lo,i))
 const result=raw.map(Math.floor)
 const order=ideal.map((_,i)=>i).filter(i=>result[i]<cap[i]).sort((a,b)=>(raw[b]-result[b])-(raw[a]-result[a])||a-b)
 let left=count-amount(result)
 for(const i of order){
   if(left<=0)break
   result[i]++;left--
 }
 assert(!left,'镜长分配未收敛，请调整目标时长。')
 return result
}
export function arcSlots(q:Arc,n:number):Part[]{
 if(!n)return []
 const weights=q.weight.map((v,i)=>v/q.pace[i])
 const counts=n>=5?fitFrames(weights,[n,n,n,n,n],n):[0,0,0,0,0]
 if(n<5)for(const i of [[0],[2],[0,4],[0,2,4],[0,1,3,4]][n])counts[i]++
 const size=amount(q.weight.filter((v,i)=>counts[i]))
 const result:Part[]=[]
 let t=0
 for(const [i,num] of counts.entries()){
    for(let k=0;k<num;k++){
      const weight=q.weight[i]/(num*size)
      const swing=num<3?1:1+.11*Math.sin(k*2.4)
      result.push({stage:i,motion:q.motion[i]*.01,pace:q.pace[i],weight:weight*swing,start:t,end:t+weight})
      t+=weight
    }
 }
 return result
}
export function arcTimeline(q:Arc,n:number,length:number,fps:number,cap?:number[]){
 const parts=arcSlots(q,n)
 const limit=cap||Array(n).fill(length)
 const lengths=fitFrames(parts.map(t=>t.weight),limit,length,Math.max(1,Math.round(.28*fps)))
 let pos=0
 return lengths.map((len,i)=>{
    const first=pos;pos+=len
    return {...parts[i],first,len}
 })
}

export const pinLabels=['固定首镜','固定尾镜'] as const
export type PinLabel=typeof pinLabels[number]
const pinPattern=(key:PinLabel)=>new RegExp('(^|[，,。；;\\n])\\s*'+key+'\\s*(?:素材)?\\s*[「“"]([^」”"\\n]+)[」”"]','g')
/** The choice stays visible as a named source in an editable instruction.
 * Never turn a file path or a number from a model into an asset ID. */
export function pinnedName(text:string,key:PinLabel){
 const values=Array.from(text.matchAll(pinPattern(key)))
 return values[0]?.[2]?.trim()||''
}
export function changePin(text:string,key:PinLabel,name:string){
 const body=text.replace(pinPattern(key),'').replace(/^[，,。；;\s]+/,'').trim()
 if(!name)return body
 return key+'「'+name+'」'+(body?'，'+body:'')
}
export function resolvePin(text:string,key:PinLabel,pictures:{id:string;name:string}[]){
 const count=Array.from(text.matchAll(pinPattern(key))).length
 assert(count<=1,key+'只能指定一份素材。')
 const value=pinnedName(text,key).toLocaleLowerCase()
 if(!value)return
 const matches=pictures.filter(a=>a.name.toLocaleLowerCase()===value)
 assert(matches.length===1,matches.length?key+'有同名素材，请缩小范围或换一个文件名。':key+'的素材不在本次可用范围内。请检查名称和选材。')
 return matches[0]
}
