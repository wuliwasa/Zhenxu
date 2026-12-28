
import {Project,Sequence,Clip,QC,Report,active,lengthOf,end,now,mainTrack,clamp,atKey,sorted,isCovering} from './model'
import {weakLabels,frameSeed} from './subject'
import {layoutText} from './caption'
import {adjustText,textConflicts,type CaptionScope} from './caption-review'
import {readingIssues,refineReading,type ReadingScope} from './reading'
import {tempoIssues,panelIssues} from './shot-review'
export function audit(p:Project,s=active(p),lo=0,hi=lengthOf(s)):Report{
  const issues:QC[]=[],checks=['原片链接与入出点','时间线空档及短镜头','字幕边界、重叠与停留时长','轨道音量与画面可见性']
  const visible:Clip[]=[]
  const hdr=new Set<string>()
  const media=new Map(p.media.map(a=>[a.id,a]))
  for(const t of s.tracks){

    for(const c of t.clips){
      if(c.start>=hi||end(c)<=lo)continue
      const a=media.get(c.asset||'')
      const issue=(name:string,detail:string,kind:QC['kind']='warn',fix?:string)=>issues.push({name,detail,kind,clip:c.id,f:Math.max(lo,c.start),end:Math.min(hi,end(c)),fix})
      if(a?.offline||a?.changed)issue(a.offline?'原片离线':'原片已变化',a.name+'，请在素材库重连原片','block')
      if(t.type==='video'&&!c.hidden&&!t.hidden&&!c.adjustment){
        visible.push(c)
        if(a?.deform){
          if(!checks.includes('网格翻折、挤压与控制点误差'))checks.push('网格翻折、挤压与控制点误差')
          const {report,fps}=a.deform
          const base=c.offset*fps,step=c.freeze?0:c.speed*fps/s.fps
          for(const r of report?.ranges||[]){
            if(!step&&(base<r.f-1e-5||base>=r.end-1e-5))continue
            const min=Math.max(c.start,lo,step?c.start+Math.ceil((r.f-base)/step-1e-5):0)
            const max=Math.min(end(c),hi,step?c.start+Math.ceil((r.end-base)/step-1e-5):end(c))
            const key=[r.mask&1?'面翻折':'',r.mask&2?'局部挤压':'',r.mask&4?'部分越界':'',r.mask&8?'控制点偏差大于 1 像素':''].filter(Boolean).join('、')
            if(max>min)issues.push({kind:'warn',panel:'deform',name:'网格变形待复核',detail:c.name+' · '+key+'。可在网格窗口调整位置、密度或前后顺序。',f:min,end:max,clip:c.id})
          }
        }
        const portrait=a?.portrait
        if(portrait?.subject){
          if(!checks.includes('物体跟踪与修补区间'))checks.push('物体跟踪与修补区间')
          const base=c.offset*portrait.fps,step=c.freeze?0:c.speed*portrait.fps/s.fps
          const timed=(i:number,j:number,name:string,detail:string)=>{
             if(!step&&(base<i-1e-5||base>=j-1e-5))return
             const min=Math.max(c.start,lo,step?c.start+Math.ceil((i-base)/step-1e-5):0)
             const max=Math.min(end(c),hi,step?c.start+Math.ceil((j-base)/step-1e-5):end(c))
             if(max>min)issues.push({kind:'warn',panel:'subject',name,detail,f:min,end:max,clip:c.id})
          }
          for(const k of portrait.weak||[]){
             const problem=weakLabels[k.reason]
             timed(k.f,k.end,k.reason==='fill'?'修补背景待复核':'物体跟踪待复核',c.name+' · '+problem+'。'+(k.reason==='fill'?'检查补边、纹理与闪动。':'逐帧检查选区，必要时补参考点或标为隐藏。'))
          }
          for(const key of portrait.subject.anchors)if(key.automatic){
             const f=frameSeed(portrait,key.time)
             timed(f,f+1,'自动找回了物体',c.name+' · 参考帧 '+f+'。检查外观相近的物体有没有混淆。')
          }
          if(portrait.subject.treatment?.op==='mosaic')timed(0,portrait.count,'核对打码覆盖范围',c.name+' · 发布前逐帧核对打码区域，尤其是遮挡与出入画的位置。')
        }
        for(const e of c.effects||[])if(e.regions&&!e.off){
          const r=e.regions,ref=r.source
          const affected=r.areas.filter(x=>x.method&&!x.off&&c.start+x.lo<hi&&c.start+x.hi>lo)
          if(!affected.length)continue
          const face=affected.some(x=>x.method==='face')
          const rate=a?.kind==='image'||c.freeze?0:c.speed/s.fps
          const shift=ref&&(ref.hash!==a?.hash||Math.abs(c.offset-ref.first)+Math.abs(ref.step-rate)*(c.len-1)>Math.max(.01,rate*1.2))
          if(shift)issue('跟踪区域与原片时段变化',c.name+' 已换片或变速，请重新跟踪并逐帧核对区域。','warn')
          const f=r.review?.find(f=>f+c.start>=lo&&f+c.start<hi)
          if(face||f!=null)issues.push({kind:'warn',f:Math.max(lo,c.start+(f??affected[0].lo)),end:Math.min(hi,c.start+(f==null?affected[0].hi:f+1)),clip:c.id,name:face?'人脸区域需要复核':'跟踪目标可能偏移',detail:c.name+' · '+affected.length+' 段轨迹。'+(r.review?.length?'共 '+r.review.length+' 个低置信或出现、离开位置。':'')+'检查小目标、侧脸、遮挡和切镜附近，交付前逐帧确认。'})
        }
        if(a?.compound?.dirty)issue('子时间线未更新',a.name+' 使用上次发布的画面，请在子时间线更新复合片段')
        if(a?.hdr&&!hdr.has(a.id)){hdr.add(a.id);issue('HDR 转 SDR',a.name+' 将按原片传递函数映射到 Rec.709。请复核高光和肤色。','info')}
        if(c.len<=2&&!c.repair)issue('极短镜头',c.name+' 仅有 '+c.len+' 帧，请核对是否为有意的闪切')
        if(!c.keys.length&&(c.opacity===0||(c.x+c.scale<0||c.y+c.scale<0||c.x-c.scale>1||c.y-c.scale>1)))issue('片段可能不可见',c.name+' 的位置或不透明度异常')
      }
      if(t.type==='text'&&!c.hidden&&!t.hidden){
        if(!c.text?.trim())issue('空白文字','文字片段没有内容')
        const size=layoutText(c,s.w,s.h)
        if(c.caption){
          if(c.len/s.fps<.43)issue('字幕太短','停留不到 0.43 秒','warn','duration')
          if(size.lines.length>2)issue('字幕过密','当前换行超过两行','warn','resize')
        }
        const k=atKey(c,0),x=k.x*s.w,y=k.y*s.h,half=size.h*k.scale/2,wide=size.w*k.scale
        const a1=c.style?.align||'center',left=a1==='center'?x-wide/2:a1==='left'?x:x-wide
        if(y+half>s.h*.98||y-half<0||left<-.5||left+wide>s.w+.5)issue('文字可能越界','请在监看窗口确认完整显示','warn','safe')
      }
      if(!t.muted&&!c.muted&&a?.audio&&c.db+t.db+s.masterDb>10)issue('增益较高','合成增益超过 +10 dB，请检查响度')

    }
  }
  for(const issue of textConflicts(s,lo,hi))issues.push(issue)
  if(s.tracks.some(t=>t.type==='text'&&!t.hidden&&t.clips.some(c=>c.caption))){
    checks.push('字幕断句、阅读速度、短空隙与连续位置')
    issues.push(...readingIssues(s,lo,hi))
  }
  if(visible.length){
    checks.push('镜头变速与同源声画时差')
    issues.push(...tempoIssues(s,lo,hi),...panelIssues(s,media,lo,hi))
  }
  let cursor=lo
  for(const c of sorted(visible)){
    if(c.start>cursor)issues.push({kind:'warn',f:cursor,end:c.start,name:'画面空档',detail:'连续 '+(c.start-cursor)+' 帧只有背景，检查是否有意留空'})
    cursor=Math.max(cursor,end(c))
  }
  if(cursor<hi&&visible.length)issues.push({kind:'warn',f:cursor,end:hi,name:'末尾缺少画面',detail:'最后画面短于时间线，请核对尾帧'})
  if(!visible.length&&hi>lo)issues.push({kind:'info',name:'没有可见的图像素材',detail:'如果只需声音请选 WAV',f:lo})
  if(hi<=lo)issues.push({kind:'block',name:'时间线为空',detail:'请放入素材',f:0})
  return {sequence:s.id,title:s.name,revision:p.revision,date:now(),issues:issues.sort((a,b)=>a.f-b.f),checks}
}
/** The automatic repair pass changes unlocked captions on a candidate only. */
export function repairCaptions(p:Project,s:Sequence,report:Report,scope?:ReadingScope){
  return refineReading(s,report.issues,scope)+adjustText(s,report,scope)

}
