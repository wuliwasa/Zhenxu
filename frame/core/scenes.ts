import {type Asset,type Clip,type Sequence,frameAt,assert,clamp,end} from './model'
import type {Op} from './edit'
export const sceneNames={cut:'硬切',mix:'叠化',fade:'渐暗与渐亮',manual:'手动'}
export type SceneKind=keyof typeof sceneNames
export type Boundary={sec:number;n:number;kind:SceneKind;score:number;from:number;to:number}
export type SceneFeature=[time:number,score:number,signature:string,motion:number,dark:boolean,look?:number[]]
export type SceneIndex={profile?:SceneFeature[];step?:number;frames:number;rows:Boundary[];start:number;stop:number}
export type ScenePoint=Boundary&{f:number}
export type Policy={sensitivity:number;minimum:number;gradual:boolean}
export const defaultPolicy:Policy={sensitivity:50,minimum:.32,gradual:true}
export const sceneModes={split:'拆成片段',mark:'添加标记',select:'记为选段'}
export type SceneAction=keyof typeof sceneModes
export const scenesRequest=/(?:按|检测|识别|找出|拆分|划分|标记|自动拆|拆成)(?:照|实际|出|所有|全部|每个|每次|原有的?|原片|真实|里面的?|视频|画面的?|的|各个|不同的?|原始|自然|一下|这段|这个)*(?:切镜|切点|镜头边界|场景(?:切换|变化|转换|分割|切点|拆分|分切|分段|切分)|镜头(?:切换|变化|转换|分割|切点|拆分|分切|分段|切分|拆开|分开|切开|拆成|分成)|换镜)|(?:自动|智能|按|识别|检测)(?:照|出|原片|原有的?|不同的?|每个|视频|所有|原始|这段|真实|自然)*(?:分镜拆分|分镜切点|转场位置|切镜点|场景拆|场景切|场景分|镜头拆|镜头切|镜头分)|场景检测|切镜检测|镜头检测|检测镜头|镜头识别|识别镜头|镜头分割|拍摄镜头拆|按镜头切|按场景切|自动分镜(?!表)/
export function scenePolicy(text:string,rate:number){
 const v=/(?:最短|至少|最短镜头时长|不得短于|不短于|低于|少于|间隔|镜头长度)(?:时长|镜头|长度|持续|为|不要|不能|少于|小于|低于|[:：]|\s)*(\d+(?:\.\d+)?)\s*(帧|秒)/.exec(text)
 const k=/(?:灵敏度|敏感度)(?:为|设为|调成|调到|[:：]|\s)*(\d{1,3})/.exec(text)
 return {sensitivity:k?clamp(+k[1],0,100):/高灵敏|尽量多找|精细拆|细分/.test(text)?78:/保守|明显的|明显切点/.test(text)?26:50,
   minimum:v?clamp(+v[1]/(v[2]==='帧'?rate:1),0,120):defaultPolicy.minimum,gradual:!/只(?:要|认|识别|找|按|拆)?硬切|忽略(?:叠化|转场|淡入淡出)|不(?:含|要|处理|识别)(?:叠化|转场|渐变)/.test(text)}
}
export function sceneThreshold(n:number){return .92-clamp(n,0,100)*.00765}
export function scenePoints(raw:SceneIndex,c:Clip,fps:number,opt:Policy):ScenePoint[]{
 const score=sceneThreshold(opt.sensitivity)
 const step=Math.max(1,Math.ceil(opt.minimum*fps-.0001))
 const u:ScenePoint[]=[]
 const typeBias=(x:ScenePoint)=>x.score+(x.kind==='cut'?.025:0)
 for(const row of raw.rows){
   if(row.score<score||(!opt.gradual&&row.kind!=='cut'))continue
   const f=c.start+Math.ceil((row.sec-c.offset)*fps/c.speed-0.0001)
   if(f<c.start+step||f>end(c)-step)continue
   const next={...row,f}
   const last=u.at(-1)
   if(last&&f-last.f<step){
     if(typeBias(next)>typeBias(last))u[u.length-1]=next
   }else u.push(next)
 }
 return u
}
export function sceneOperations(c:Clip,a:Asset,s:Sequence,list:ScenePoint[],action:SceneAction,protect:boolean):Op[]{
 const points=[...list].sort((a,b)=>a.f-b.f)
 assert(points.length>0,'请至少保留一个切点。')
 assert(points.length<=4999,'本次镜头过多，可提高最短时长或分段处理。')
 let previous=c.start
 for(const row of points){
   assert(Number.isSafeInteger(row.f)&&row.f>previous&&row.f<end(c),'存在重合、越界或无效的分镜位置。')
   assert(Object.hasOwn(sceneNames,row.kind)&&Number.isFinite(row.sec)&&Math.abs(row.sec-frameAt(c,row.f,s.fps))<=c.speed/s.fps+.0001,'素材时码与时间线切点不匹配。')
   previous=row.f
 }
 if(action==='mark'){
   return points.map((r,i)=>({op:'marker',frame:r.f,text:'镜头 '+String(i+2).padStart(3,'0')+' · '+sceneNames[r.kind],source:{asset:a.id,t:frameAt(c,r.f,s.fps)}}))
 }
 if(action==='select'){
   const times=[c.offset,...points.map(x=>x.kind==='manual'?frameAt(c,x.f,s.fps):x.sec),Math.min(a.duration,c.offset+c.len*c.speed/s.fps)]
   const items=(a.selects||[]).slice()
   const n=items.length
   for(let i=0;i<times.length-1;i++){
     const start=times[i],stop=times[i+1]
     if(start>=stop||items.some(q=>Math.abs(q.start-start)<.00001&&Math.abs(q.end-stop)<.00001))continue
     items.push({start,end:stop,name:'镜头 '+String(i+1).padStart(3,'0')})
   }
   assert(items.length>n,'这些镜头已保存在原片选段中。')
   assert(items.length<=5000,'每份素材最多保存 5000 个选段，先移除部分选段或改用时间线标记。')
   return [{op:'selects',id:a.id,items}]
 }
 const ops:Op[]=[]
 if(protect&&a.audio&&!c.muted)ops.push({op:'keepAudio',id:c.id})
 ops.push({op:'sceneCuts',id:c.id,frames:points.map(x=>x.f)})
 return ops
}
