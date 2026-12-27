import {active,clamp,end,assert,type Project,type Sequence,type Clip,type Track,mediaBy} from '../core/model'
import {moves,presetPath,bakeRig,validRig,asKeyframes,fillAmount,rigEligible,startingDepth,type LayerRig} from '../core/rig'
import {shutterPatch} from './shutter'
import {type Goal,instructions} from './intents'

export function wantsRig(raw:string){return /分层运镜|视差运镜|分层相机|空间运镜|视差镜头|2\.5D.{0,5}(?:相机|摄像|运镜|镜头)|滑动变焦|取消运镜|停用运镜|移除运镜|启用运镜|运镜转为关键帧|删除运镜/i.test(instructions(raw))}
function preset(text:string){
 if(/滑动变焦|希区柯克|推拉变焦/.test(text))return 5
 if(/后拉|后退|拉远|退后/.test(text))return 6
 if(/斜向|斜推/.test(text))return 7
 if(/绕|环绕|弧线/.test(text))return 3
 if(/升起|升高|上升|俯看|俯视/.test(text))return 4
 if(/横移|平移|横向|穿行|左移|右移|向左|向右/.test(text))return 2
 return 1
}
const angle=(text:string,rx:RegExp,lo:number,hi:number)=>{
 const val=Number(text.match(rx)?.[1]??'')
 return Number.isFinite(val)&&val?clamp(val,lo,hi):undefined
}
export function directRig(p:Project,s:Sequence,goal:Goal,targets:Clip[],notes:string[]){
 const raw=instructions(goal.prompt),name=preset(raw)
 const selection=targets.filter(c=>c.type==='video'&&!c.adjustment)
 const at=goal.frame??0
 const anchor=selection.find(c=>c.start<=at&&at<end(c))||selection[0]
 assert(anchor,'请先选中运镜所需的画面图层')
 const group=anchor.rig?.path.link
 const cursor=clamp(at,anchor.start,end(anchor)-1)
 const action=raw.replace(/(?:取消|删除|移除|清除|去掉|关闭|停用|启用|开启)(?:运动模糊|动态模糊|运动拖影)/g,'')
 const unset=/取消|删除|移除|清除|去掉/.test(action)
 const bake=/转(?:成|为)?(?:普通)?关键帧/.test(raw),toggle=/停用|关闭|启用|开启|恢复运镜/.test(action)
 const old=unset||bake||toggle
 const all=/全部|所有图层|全片|多层|前后景|同一时刻/.test(raw)
 const list=s.tracks.flatMap((t,index)=>t.clips.filter(c=>rigEligible(t,c)&&(
    selection.length>1?selection.includes(c):old&&group?c.rig?.path.link===group:
    c===anchor||(all||!goal.selected?.length)&&c.start<=cursor&&end(c)>cursor
 )).map(c=>({c,t,index})))
 assert(list.length,'请先解锁并显示要运镜的图层')
 const selected=new Set(list.map(({c})=>c.id))
 if(old){
    let changed=0
    for(const {c} of list){
      if(!c.rig)continue
      if(unset)delete c.rig
      else if(bake)Object.assign(c,asKeyframes(s,c,mediaBy(p,c.asset)!))
      else c.rig={...c.rig,off:/停用|关闭/.test(raw)}
      changed++
    }
    assert(changed,'所选片段还没有分层运镜')
    notes.push((unset?'移除':bake?'转换为普通关键帧':/停用|关闭/.test(raw)?'停用':'启用')+' · '+changed+' 个图层的运镜')
    return selected
 }
 const start=Math.min(...list.map(({c})=>c.start)),stop=Math.max(...list.map(({c})=>end(c)))
 const path=presetPath(stop-start,name)
 const amount=/轻微|轻柔|缓慢/.test(raw)?.65:/强烈|大幅/.test(raw)?1.4:1
 const reverse=/向左|左移|从右到左/.test(raw)?-1:1
 for(const pose of path.poses){
   pose.x*=amount*reverse;pose.y*=amount;pose.yaw*=amount*reverse;pose.pitch*=amount;pose.roll*=amount
   pose.z=clamp(pose.z*amount,-.64,.38);pose.lens=1+(pose.lens-1)*amount
 }
 const last=path.poses.at(-1)!
 const extra={yaw:angle(raw,/偏航\s*([-+]?[\d.]+)/,-20,20),pitch:angle(raw,/俯仰\s*([-+]?[\d.]+)/,-20,20),roll:angle(raw,/滚转\s*([-+]?[\d.]+)/,-90,90)}
 for(const n of ['yaw','pitch','roll'] as const)if(extra[n]!=null)last[n]=extra[n]!
 const z=angle(raw,/(?:推拉|推近|推进|前推)\s*([-+]?[\d.]+)\s*%/,-64,38)
 if(z!=null)last.z=z/100
 const defocus=/远景虚焦|背景虚焦|背景失焦|景深/.test(raw)?angle(raw,/(?:虚焦|失焦|景深)\s*([\d.]+)/,0,50)||5:0
 const layers=Array.from(new Set(list.map(x=>x.index)))
 let risk=0
 for(const {c,index} of list){
   const far=layers.at(-1)===index,a=mediaBy(p,c.asset)!
   const rig:LayerRig={path,rate:1,offset:c.start-start,distance:startingDepth(layers.indexOf(index),layers.length),enlarge:1,soft:far?defocus:0}
   if(far&&!/不裁|不放大|不缩放|原构图|保持原始画幅|完整画面|不要铺满/.test(goal.prompt)){
      const amount=fillAmount(s,c,a,rig)
      if(amount&&amount<1.63)rig.enlarge=amount
      else risk++
   }
   const shutter=shutterPatch(c,raw);if(shutter)c.shutter=shutter
   assert(validRig(rig),'请检查运镜参数');Object.assign(c,{rig});bakeRig(s,c,a)
 }
 notes.push('分层运镜 · '+moves[name][0]+'。联动 '+layers.length+' 层、'+list.length+' 个片段，保留图层原动画。'+(risk?risk+' 个背景按原构图保留，请复核边缘。':''))
 return selected
}
