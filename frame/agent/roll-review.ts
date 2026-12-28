import {type Sequence,type Project,type QC,type Clip,type JobSpec,sorted,frameAt,audition,dimensions,track,mediaBy,lengthOf,end,uid} from '../core/model'
import {simpleVisual,type FaceSample} from '../core/sight'
import {validate,sliceClip} from '../core/edit'
import {handleAvailable} from '../core/recut'
import {reviewRounds} from './review-guard'
import {sidePanel} from '../core/shot-review'

/** Reappearance at roughly the same scale and place only prioritizes a
 * visual check. Turning away, a blink or detector loss are not confirmed
 * occlusions and must not cause an automatic splice. */
export function faceBreaks(c:Clip,fps:number,samples:FaceSample[]):QC[]{
 const out:QC[]=[]
 const faces=samples.map(z=>z.boxes.filter(b=>b[4]>=.8&&b[2]*b[3]>.009).sort((a,b)=>b[2]*b[3]-a[2]*a[3])[0])
 let last=-1
 for(let i=0;i<faces.length;i++){
  const b=faces[i]
  if(!b)continue
  if(last>=1&&i-last>=2&&i<faces.length-1&&faces[last-1]&&faces[i+1]){
    const a=faces[last],elapsed=(samples[i].f-samples[last].f)/fps
    const close=Math.hypot(a[0]+a[2]/2-b[0]-b[2]/2,a[1]+a[3]/2-b[1]-b[3]/2)<.135
    if(elapsed<=1.3&&close&&Math.min(a[2],b[2])>.67*Math.max(a[2],b[2])){
      const at=c.start+samples[Math.floor((last+i)/2)].f
      out.push({kind:'warn',clip:c.id,f:at,end:Math.min(end(c),c.start+samples[i].f),name:'面部短时失去跟踪',
        detail:'相近位置的面部在连续取样中消失后重新出现。检查是否有门框或路人挡脸，转头、主动遮镜或检测漏失可保留。'})
      if(out.length===3)break
    }
  }
  last=i
 }
 return out
}
export type RollProof={trial:Sequence;start:number;until:number;test:number[];donor:Clip;original:Clip;overlay:Clip}
export type PanelProof={panel:Clip;trial:Sequence;start:number;until:number;test:number[];original:Clip}
function usable(c:Clip){
 return simpleVisual(c)&&!c.group&&!c.locked&&!c.bindings?.length&&!c.steady&&!c.effects?.length&&!c.optics?.length&&
  !c.keys.length&&!c.freeze&&!c.repair&&!c.seam&&!c.joinTo&&!c.fadeIn&&!c.fadeOut&&!c.wipeIn&&!c.wipeOut&&!c.blend&&
  !c.shutter&&!c.keyer&&!c.grade&&!c.muteForOriginal&&c.opacity===1&&c.speed===1
}
export function permittedRoll(goal:JobSpec){
 if(goal.readingOnly||!reviewRounds(goal)||!['story','talk','mix','repair','shorts'].includes(goal.mode)||goal.pace)return false
 if(/只(?:改|修|调|做|处理)?(?:字幕|文字|配乐|声音|音频|标记|审片)|不(?:要)?(?:改变|改|动|换|调整|修改)(?:画面|镜头|剪点|切点)|保持(?:原有)?(?:画面|剪点)|原样|一镜到底|每段完整|逐帧保留|按原片|保留全部画面/.test(goal.prompt))return false
 return goal.mode!=='repair'||/精剪复审|修(?:复|正|订)?(?:镜头|剪点|切点|画面|遮挡)|避开遮挡/.test(goal.prompt)
}

// The original edit and the side image remain recoverable. Only a single
// muted secondary panel above an intact shot can be hidden in the copy.
export function trySingle(p:Project,s:Sequence,goal:JobSpec,clipId:string,at:number,ids?:Set<string>):PanelProof|undefined{
 if(!permittedRoll(goal)||goal.mode!=='repair'||goal.useCloud||!Number.isSafeInteger(at))return
 if(!/精剪复审|修复画面|修正画面/.test(goal.prompt)||/分屏|并排|双画面|双主体|同框|漫格|对比|比较|左右|画中画|保留.{0,5}(图层|叠加|素材|镜头)|不(?:要)?删/.test(goal.prompt))return
 const lanes=s.tracks.filter(t=>t.type==='video'&&!t.hidden)
 const main=lanes.find(t=>t.clips.some(c=>c.id===clipId))
 const original=main?.clips.find(c=>c.id===clipId)
 if(!main||!original||main.locked||main.matte||!usable(original)||at<original.start||at>=end(original)||ids&&!ids.has(clipId))return
 const layers=lanes.flatMap(t=>t.clips.filter(c=>!c.hidden&&c.id!==clipId&&c.start<=at&&end(c)>at).map(c=>({t,c})))
 if(layers.length!==1)return
 const {t,c}=layers[0],start=c.start,until=end(c)
 if(lanes.indexOf(t)>=lanes.indexOf(main)||t.locked||t.matte||c.locked||c.group||!c.muted||ids&&!ids.has(c.id))return
 if(c.joinTo||c.seam||c.effects?.length||c.optics?.length||c.steady||c.shutter||c.freeze||c.asset===original.asset||c.pins?.length||c.speed!==1)return
 if(s.tracks.some(k=>k.matte?.source===t.id||k.matte?.source===main.id)||s.marks.some(m=>m.frame>=start&&m.frame<until))return
 if(start<original.start||until>end(original)||c.len<s.fps*.55||c.len>s.fps*3.5||goal.range&&(start<goal.range[0]||until>goal.range[1]))return
 if(lanes.some(k=>k.clips.some(v=>!v.hidden&&v.id!==clipId&&v.id!==c.id&&v.start<until&&end(v)>start)))return
 const src=mediaBy(p,original.asset),side=mediaBy(p,c.asset)
 if(!src||!side||src.kind!=='video'||[src,side].some(a=>a.offline||a.changed||a.compound||a.art||a.layer||a.figure||a.world||a.warp||a.portrait||a.alpha))return
 const d=dimensions(original,src,s.w,s.h)
 if(d.w*original.scale<s.w*(1+2*Math.abs(original.x-.5))-.001||d.h*original.scale<s.h*(1+2*Math.abs(original.y-.5))-.001)return
 // Do not suppress an animated wipe or a picture travelling across the frame.
 for(let f=start;f<until;f++)if(!sidePanel(c,side,s,f))return
 const trial={...s,tracks:s.tracks.map(k=>k!==t?k:{...t,clips:k.clips.map(v=>v!==c?v:{...c,hidden:true})})}
 validate(audition(p,trial))
 const test=[...new Set([start-1,start,at,until-1,until])].filter(f=>f>=0&&f<lengthOf(s)).sort((a,b)=>a-b)
 return {trial,start,until,test,original,panel:c}
}
/** Try a short split edit. No destructive edits: a muted cutaway covers only
 * the rejected frames. Both clips must be within scope. A separate visual
 * comparison must still accept the result before the track is attached. */
export function tryRoll(p:Project,s:Sequence,goal:JobSpec,clipId:string,at:number,ids?:Set<string>):RollProof|undefined{
 if(!permittedRoll(goal)||!Number.isSafeInteger(at))return
 const lane=s.tracks.find(t=>t.type==='video'&&t.clips.some(c=>c.id===clipId))
 if(!lane||lane.hidden||lane.locked||lane.matte||s.tracks.some(t=>t.matte?.source===lane.id))return
 const ordered=sorted([...lane.clips]),index=ordered.findIndex(c=>c.id===clipId),original=ordered[index]
 if(!original||at<original.start||at>=end(original))return
 const left=at-original.start<end(original)-at
 const donor=ordered[index+(left?-1:1)]
 if(!donor||!usable(original)||!usable(donor))return
 const [a,b]=left?[donor,original]:[original,donor]
 const [lo,hi]=goal.range&&goal.mode==='repair'?goal.range:[0,lengthOf(s)]
 if([a,b].some(c=>c.start<lo||end(c)>hi||ids&&!ids.has(c.id)||!c.asset||!mediaBy(p,c.asset)||mediaBy(p,c.asset)?.offline||mediaBy(p,c.asset)?.changed))return
 const pad=Math.max(1,Math.round(s.fps*.06))
 // Keep two safety frames inside the neighbouring handle at the cut. An
 // isolated 1–2 frame insert would itself be flagged as a flash by QC.
 const start=left?original.start:Math.min(at-pad,end(original)-3),until=left?Math.max(at+pad+1,original.start+3):end(original),n=until-start
 if(n<3||n>Math.min(original.len*.35,Math.round(s.fps*.5))||!handleAvailable(audition(p,s),a,b,donor,n))return
 if(s.marks.some(m=>m.frame>=start-1&&m.frame<=until))return
 if(s.tracks.some(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>c.id!==original.id&&c.id!==donor.id&&!c.hidden&&c.start<until&&end(c)>start)))return
 // Do not replace any of a line in a way that could change visible lip sync.
 const asset=mediaBy(p,donor.asset)!,src=mediaBy(p,original.asset)!
 if(src.kind!=='video'||asset.kind!=='video'||asset.compound||src.compound||src.figure||asset.figure||asset.layer||src.layer)return
 // A narrow letterboxed insert would let the rejected image show through.
 const size=dimensions(donor,asset,s.w,s.h)
 if(asset.alpha||asset.portrait||asset.warp||src.warp||asset.art||src.art||asset.world||src.world||
   size.w*donor.scale<s.w*(1+2*Math.abs(donor.x-.5))-.001||size.h*donor.scale<s.h*(1+2*Math.abs(donor.y-.5))-.001)return
 const overlaps=s.tracks.filter(t=>!t.hidden&&t.type==='text').flatMap(t=>t.clips.filter(c=>c.caption&&!c.hidden&&c.start<until&&end(c)>start))
 if(overlaps.length&&((!lane.muted&&!original.muted&&src.audio)||(!lane.muted&&!donor.muted&&asset.audio)))return
 const overlay=sliceClip(donor,start,until,s.fps,uid())
 Object.assign(overlay,{start,len:n,offset:Math.max(0,frameAt(donor,start,s.fps)),muted:true,db:-60,fadeIn:0,fadeOut:0,inFx:'none',outFx:'none',
   name:'剪点复修 · '+donor.name.slice(0,70),note:'覆盖 '+start+'–'+(until-1)+' 帧。静音补画面，隐藏此轨可查看原镜。',color:'#247b87'})
 const trial={...s,tracks:[...s.tracks]},patch=track('video','剪点复修')
 patch.clips=[overlay];trial.tracks.splice(trial.tracks.indexOf(lane),0,patch)
 if(lengthOf(trial)!==lengthOf(s))return
 validate(audition(p,trial))
 const test=[...new Set([start-1,start,at,until-1,until])].filter(f=>f>=0&&f<lengthOf(s)).sort((a,b)=>a-b)
 return {trial,start,until,test,donor,original,overlay}
}
