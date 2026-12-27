
import {type Clip,type Sequence,type Project,type JobSpec,clamp,assert,uid} from '../core/model'
import {layer,rectangle,circle,type Roto,type Knot,fromMask,moveKnot} from '../core/roto'
import {useMovement} from '../core/outline-flow'
import {analyzeRoto} from '../desktop/tracking'
import {Job} from '../desktop/jobs'

export const followingMask=(text:string)=>/跟踪.{0,10}(?:蒙版|轮廓)|(?:蒙版|轮廓).{0,10}(?:跟踪|跟随目标)/.test(text)
export const layeredMask=(text:string)=>/分层蒙版|多层蒙版|贝塞尔蒙版|动态蒙版|挖(?:一个|1个|出)?(?:圆|椭圆|矩形)孔/.test(text)||followingMask(text)
export function rotoPatch(c:Clip,text:string){
 const patch:Partial<Clip>={}
 if(c.type!=='video'||!layeredMask(text))return patch
 if(/(?:移除|取消|去掉|删除|关闭|清除|清空)(?:全部|所有)?(?:分层|多层|贝塞尔|动态)蒙版/.test(text)){
   patch.roto=[]
   return patch
 }
 const hole=/挖(?:出|一个|1个)?(?:椭圆|圆|矩形)?孔|镂空|挖空|扣除/.test(text)
 const force=/新建|再加|新增|另加/.test(text)
 const list=structuredClone(c.roto||[])
 if(!list.length&&followingMask(text)&&c.mask.shape!=='none'){
    list.push(fromMask(c,true))
    patch.mask={...c.mask,shape:'none',path:undefined}
 }
 const soft=text.match(/羽化(?:设为|到|为|\s)*([\d.]+)\s*%/)
 const radius=text.match(/(?:半径|半宽)(?:设为|到|为|\s)*([\d.]+)\s*%/)
 const size=radius?clamp(+radius[1]/100,.01,.5):hole?.14:.26
 const width=text.match(/(?:宽度|宽)(?:设为|到|为|\s)*([\d.]+)\s*%/)
 const height=text.match(/(?:高度|高)(?:设为|到|为|\s)*([\d.]+)\s*%/)
 const rx=width?clamp(+width[1]/200,.01,.74):size
 const ry=height?clamp(+height[1]/200,.01,.74):clamp(size*1.25,.02,.46)
 const leftRight=/从左(?:至|向|到)右|向右移动|左移到右|右移/.test(text)
 const rightLeft=/从右(?:至|向|到)左|向左移动|左移/.test(text)
 const vertical=/从上(?:至|向|到)下|向下移动|下移/.test(text)?1:/从下(?:至|向|到)上|向上移动|上移/.test(text)?-1:0
 if(!list.length||force||hole){
   if(hole&&!list.length)list.push(layer('画框',rectangle(.5,.5,.45,.42)))
   const square=hole?/矩形孔/.test(text):/矩形|方形/.test(text)
   const nodes=square?rectangle(.5,.5,rx,ry):circle(.5,.5,rx,ry)
   list.push(layer(square?'矩形':'椭圆',nodes,hole||/减去/.test(text)?'cut':/相交/.test(text)?'in':/排除/.test(text)?'xor':'add'))
 }
 assert(list.length<=8,'分层蒙版已有八层，请先删除不需要的轮廓')
 const top=list.at(-1)!
 if(soft||/羽化/.test(text))top.feather=soft?clamp(+soft[1]/100,0,.2):.018
 if(/反选|反向蒙版/.test(text))top.inverse=true
 if((leftRight||rightLeft||vertical)&&c.len>1&&!followingMask(text)){
   const dx=Math.max(.06,.44-rx)*(leftRight?1:rightLeft?-1:0),dy=Math.max(.04,.41-ry)*vertical
   const center=top.keys[0].nodes
   const shape=(v:number)=>center.map(k=>moveKnot(k,dx*v,dy*v))
   top.keys=[{f:0,nodes:shape(-1),ease:[0,1]},{f:c.len-1,nodes:shape(1)}]
 }
 patch.roto=list
 return patch
}
export async function trackFromPrompt(p:Project,s:Sequence,c:Clip,patch:Partial<Clip>,text:string,goal:JobSpec,notes:string[],job:Job){
 const m=patch.roto?.at(-1)
 if(!m||!followingMask(text))return
 const anchor=clamp((goal.frame??c.start)-c.start,0,c.len-1)
 const side=/仅向前|只向前/.test(text)?'before':/仅向后|只向后/.test(text)?'after':'both'
 const {outline}=await analyzeRoto(p,s,c.id,anchor,m,side,/局部形变|柔性|柔软/.test(text),job)
 assert(outline.warnings.length<outline.samples*.27,'跟踪失去目标的时间过长，已保留原版。可在分层蒙版中重新选择参考帧。')
 m.keys=useMovement(m,outline,c.len)
 notes.push('跟踪「'+c.name+'」内的'+m.name+'轮廓，生成 '+outline.keys.length+' 个关键帧。')
 const tag='蒙版跟踪待复核'
 let last=-Infinity
 for(const f of outline.warnings){
   if(f-last>=s.fps)s.marks.push({id:uid(),frame:f+c.start,kind:'warn',text:tag+' · '+c.name.slice(0,40)})
   last=f
 }
 if(outline.warnings.length)notes.push(outline.warnings.length+' 个采样点置信度偏低，已标记对应区间。')
}
