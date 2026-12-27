import {type Project,type Sequence,type Clip,mediaBy,assert} from '../core/model'
import {guessLens,matchWorld,type MatchDraft} from '../core/registration-kit'
import type {MatchStats,MatchSettings} from '../core/registration'
import {cameraTrack,processTask} from '../desktop/tracking'
import {locateRect} from '../desktop/locate'
import type {Job} from '../desktop/jobs'
import type {RegisterRequest} from './registration-command'
import type {Pin} from '../core/pin'
import type {World} from '../core/world'
import {reportError} from '../desktop/system'
export async function register(p:Project,s:Sequence,c:Clip,reg:RegisterRequest,phrase:string|undefined,j:Job,notes:string[],limit:number):Promise<World>{
 const a=mediaBy(p,c.asset)!
 const video=a.kind==='video'&&!c.freeze&&c.len>1
 const specify=reg.anchor??(reg.quad?0:undefined)
 const candidates=specify!=null?[specify]:[...new Set([.5,.22,.78].map(r=>Math.round((c.len-1)*r)))].slice(0,Math.min(3,limit+1))
 const fixed=reg.quad
 let why=''
 for(const [i,f] of candidates.entries()){
    await j.checkpoint()
    try{
       let q=fixed
       if(!q){
          const {proposals}=await locateRect(p,s,c.id,f,j)
          const chosen=proposals[reg.rank-1]
          assert(chosen,'指定位置没有识别到完整矩形。')
          assert(!video||chosen.features>=8,'矩形内部缺少可跟踪纹理。')
          q=chosen.q
       }
       let pins:Pin[]=[{f,q}]
       if(video){
          const {plane}=await j.phase(.04+i*.12,.16+i*.12,'',()=>cameraTrack(p,c.id,f,q!,j,s))
          assert(!plane.truncated&&plane.missed.length<=Math.floor(plane.count*.035)&&plane.mean>=.52,'跟踪平面移出视野或纹理不足。')
          assert(plane.keys.length>1,'仅得到一个参考帧，无法确认运动。')
          if(plane.step>1)notes.push('平面长镜头每 '+plane.step+' 帧取样，其余帧插值。')
          if(plane.missed.length)notes.push('跟踪置信度偏低的片段内帧号（从 1 算起）为 '+plane.missed.slice(0,15).map(x=>x+1).join('、')+'，请人工复核。')
          pins=plane.keys
       }
       const guess=reg.auto?guessLens(pins,s.w,s.h,reg.aspect):undefined
       const settings:MatchSettings={w:s.w,h:s.h,len:c.len,aspect:reg.aspect,lens:reg.lens??guess?.value??40,height:600,soft:reg.soft}
       const run=(o:MatchSettings)=>processTask<MatchStats>({mode:'camera-fit',pins,o},j.signal)
       let solved=await run(settings)
       const max=Math.max(2,Math.min(s.w,s.h)*.006)
       if(limit&&settings.soft>0&&solved.max>max){
          const exact=await run({...settings,soft:0})
          if(exact.max<solved.max*.8){
            solved=exact;settings.soft=0
            notes.push('相机复查发现平滑后贴合变差，已关闭平滑并重新计算。')
          }
       }
       assert(solved.max<=max*2&&solved.mean<=max,'偏差过大，请检查实物的宽高比、焦距与四角。')
       if(solved.max>max)notes.push('较大的偏差出现在所选片段第 '+(solved.worst+1)+' 帧，请检查跟随位置。')
       const draft:MatchDraft={id:c.id,pins,settings,shape:reg.shape,word:phrase||'',f}
       const doc=matchWorld(draft,solved,s.fps)
       const source=fixed?'指定四角':'识别第 '+reg.rank+' 个矩形'
       notes.push('平面相机跟踪 · 片段第 '+(f+1)+' 帧'+source+'，'+pins.length+' 组标记 → '+solved.camera.length+' 个相机关键帧。'+(guess?'估算':reg.lens==null?'默认':'指定')+'焦距 '+settings.lens+' mm。')
       notes.push('贴合复查 · '+solved.count+' 处测量，各帧四角最大偏差的均值 '+solved.mean.toFixed(2)+' px，峰值 '+solved.max.toFixed(2)+' px。对比依据是跟踪标记，仍需看原片确认遮挡与漂移。')
       return doc
    }catch(e){
       j.check()
       why=reportError(e)
       if(i+1<candidates.length)notes.push('参考帧 '+(f+1)+' · '+why+' 自动换帧重试。')
    }
 }
 throw Error('未能确认跟随位置。'+why+' 可右键视频打开「平面相机跟踪」，手动校准四角。')
}
