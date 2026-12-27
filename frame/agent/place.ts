
import path from 'node:path'
import {type Clip,type Project,type Sequence,type JobSpec,active,assert,mediaBy,findClip,seqClone,fades,audition,dimensions,isCovering,tc,end} from '../core/model'
import {arrange,arrangeOps,localPatch,type LayerBox} from '../core/canvas-layout'
import {layoutIntent} from '../core/layout-intent'
import {apply,type Op} from '../core/edit'
import {layoutText,revealText} from '../core/caption'
import {lineRuns} from '../core/typography'
import {controlledKey} from '../core/control'
import {rigFrame} from '../core/rig'
import {instructions} from './intents'

/** Only the active frame is measured. Locked/hidden/excluded targets are not replaced by other clips. */
function measure(s:Sequence,c:Clip,f:number){
 const addon=path.resolve(__dirname,'../node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node')
 const {CanvasElement}=require(addon)
 const g=new CanvasElement(4,4).getContext('2d') as CanvasRenderingContext2D
 const sty=c.style!,{size,lines:full}=layoutText(c,s.w,s.h)
 const lines=revealText(full,c.reveal,f+(c.typeTime?.offset||0))
 const runs=lineRuns(c,lines,f)
 const w=Math.max(1,...runs.map(parts=>parts.reduce((sum,run)=>{
   g.font=(run.italic?'italic ':'')+(run.bold?'bold ':'')+size+'px "'+sty.font+'","Microsoft YaHei",sans-serif'
   return sum+g.measureText(run.text).width+(sty.spacing||0)*size*Array.from(run.text).length
 },0)))
 const h=lines.length*size*1.32,pad=sty.box?size*.2:0
 return {w:w+2*pad,h:h+pad*.6,anchor:(w*(sty.align==='center'?.5:sty.align==='right'?1:0)+pad)/(w+2*pad)}
}
export function pictureBox(p:Project,s:Sequence,c:Clip,frame:number):LayerBox{
 const f=frame-c.start,fade=fades(c,f)
 const asset=mediaBy(p,c.asset)
 assert(c.type==='text'||c.type==='video'&&asset&&!asset.offline&&!asset.changed,'请检查参与排版的素材')
 const key=c.type==='video'?rigFrame(s,c,asset!,f).k:controlledKey(s,c,f)
 const dim=c.type==='text'?measure(s,c,f):{...dimensions(c,asset!,s.w,s.h),anchor:.5}
 const scale=key.scale*fade.zoom
 return {id:c.id,cx:(key.x+fade.slide)*s.w,cy:key.y*s.h,r:key.rotation*Math.PI/180,anchor:dim.anchor,t:c.type==='text'?'text':'video',w:dim.w*scale,h:dim.h*scale}
}
export function arrangeRequest(p:Project,goal:JobSpec){
 const x=instructions(goal.prompt),plan=layoutIntent(x,!!goal.selected?.length)
 if(!plan)return
 const origin=active(p),frame=goal.frame||0
 const ids=[...new Set(goal.selected||[])]
 if(!ids.length&&/(?:当前帧|此帧|播放头|当前画面).{0,7}(?:所有|全部)(?:可见)?(?:画面|图层|文字|标题)|(?:所有|全部)(?:图层|文字|标题).{0,6}(?:当前帧|此帧|播放头)/.test(x)){
   const only=/所有文字|全部文字|所有标题|全部标题/.test(x)
   for(const t of origin.tracks)if(!t.hidden&&t.type!=='audio'&&(!only||t.type==='text'))for(const c of t.clips)if(!c.hidden&&!c.adjustment&&isCovering(c,frame))ids.push(c.id)
 }
 assert(ids.length,'请先在预览或时间线上选择要排版的图层，在它们共同出现的帧执行')
 assert(!/删除|剪掉|拆分|曲线变速|转场|反转|降低音量|调色|抠像|旋转|缩放到|倍速|移动到第/.test(x),'排版和时序、变换或效果调整需要分开指定，当前时间线未改动。')
 const selected=ids.map(id=>{
    const row=findClip(origin,id)
    assert(row&&isCovering(row.c,frame),'请把播放头放在所选图层共同出现的帧')
    const {c,track}=row
    assert(!c.locked&&!track.locked,'选区含锁定图层，未调整排版')
    assert(!c.hidden&&!track.hidden&&!c.adjustment&&c.type!=='audio','请选择当前帧可见的画面和文字图层')
    if(goal.range)assert(goal.range[0]<=c.start&&goal.range[1]>=end(c),'选中的图层超出入出点范围')
    return [origin.tracks.indexOf(track),track.clips.indexOf(c)]
 })
 let s=seqClone(origin,'排版 '+(p.revision+1))
 const mapped=selected.map(([i,j])=>s.tracks[i].clips[j].id)
 const notes=[tc(frame,s.fps)+' · '+mapped.length+' 层 · '+({selection:'按选区',frame:'按画框',title:'按安全框',last:'按最后选中层'} as const)[plan.mode]]
 for(const action of plan.ops){
   const clips=mapped.map(id=>findClip(s,id)!.c)
   const boxes=clips.map(c=>pictureBox(p,s,c,frame))
   const deltas=arrange(boxes,s,action,plan.mode)
   const ops:Op[]=[]
   for(const c of clips){
     const d=deltas.get(c.id)
     if(!d)continue
     const patch=localPatch(p,s,c,frame,d,s)
     if(Object.keys(patch).length)ops.push(c.keys.length?{op:'key',frame,id:c.id,patch}:{op:'set',id:c.id,patch})
   }
   if(ops.length)s=active(apply(audition(p,s),ops,'剪辑助手',arrangeOps[action],false,true).p)
   notes.push(arrangeOps[action]+' · '+(ops.length?'调整 '+ops.length+' 层':'已对齐'))
 }
 return {s,picked:new Set(mapped),notes}
}
