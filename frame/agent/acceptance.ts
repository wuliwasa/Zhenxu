
import {type Report,type Asset,type Clip,type Project,type Sequence,lengthOf,end,stepSec,ratioSizes,active,assert,clamp} from '../core/model'
import {movies} from '../core/delivery'
import type {Criterion} from '../core/signoff'
import {requestedShots,wantsOriginal,wantsSeam} from './selection'
import {auditPace} from './pace'
import {activeStabilizer} from '../core/steady'
import type {Goal} from './intents'
import {createHash} from 'node:crypto'
export function sequenceDigest(p:Project,s:Sequence){
 // New play ranges, timeline markers and renaming a sequence don't alter the program.
 const {name,marks,in:lo,out:hi,...timeline}=s
 const ids=new Set(s.tracks.flatMap(t=>t.clips.map(x=>x.asset)))
 const media=p.media.filter(a=>ids.has(a.id)).map(a=>[a.id,a.hash,a.size,a.stamp]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
 return createHash('sha256').update(JSON.stringify({timeline,media,luts:p.luts})).digest('hex')
}
export function acceptance(p:Project,list:Sequence[],reports:Report[],goal:Goal){
 const sources=new Map(p.media.map(a=>[a.id,a]))
 for(const [index,s] of list.entries()){
   const r=reports[index],n=lengthOf(s)
   const checks:Criterion[]=[]
   const note=(name:string,actual:string,ok:boolean|undefined=true,detail?:string,f=0)=>{
     checks.push({name,status:ok===false?'check':ok?'ok':'info',actual,detail,f})
     if(ok===false&&!r.issues.some(x=>x.name===name&&x.f===f))r.issues.push({name,kind:'warn',f,detail:detail||actual})
   }
   if(goal.pace?.sheet){
     const q=auditPace(p,s,goal)
     note('参照镜头起点',(q.rows.length-q.missing.length)+' / '+q.rows.length+' 镜',!q.missing.length,
       q.missing.length?'检查后续修改是否移动过切点。':'按时间线帧率换算，叠化计入原切点。',q.missing[0]?.at||0)
     note('参考素材隔离','画面与声音均未上轨')
     note('参照总帧数',n+' / '+q.expected+' 帧',n===q.expected,'后续变速、增删镜头可能改变成片时长。')
   }
   const needsDuration=goal.target>0&&['story','mix','talk','shorts'].includes(goal.mode)
   const len=stepSec(n/s.fps)
   if(needsDuration){
      const gap=Math.abs(n-Math.round(goal.target*s.fps))
      const allow=/严格|精确|不得超过|不超过|正好|恰好/.test(goal.prompt)?1:Math.max(2,Math.round(Math.min(1,goal.target*.06)*s.fps))
      note('目标时长',len+' / '+goal.target+' 秒',gap<=allow, gap>allow?'成片 '+len+' 秒，目标 '+goal.target+' 秒。请复核整句保留及素材余量。':undefined,Math.max(0,Math.min(n-1,Math.round(goal.target*s.fps))))
   }else note('节目时长',len+' 秒 · '+n+' 帧')
   const expected=goal.paired?(index%2?'9:16':'16:9'):goal.ratio,size=ratioSizes[expected]
   note(r.moviePlan?.shortEdge?'工程画幅':'成片画幅',s.w+' × '+s.h+(size?' · '+expected:''),!size||s.w*size[1]===s.h*size[0],'时间线尺寸 '+s.w+' × '+s.h+(size?'，要求 '+expected:''))
   if(goal.mode==='shorts'||goal.paired){
     const target=(goal.mode==='shorts'?goal.count:1)*(goal.paired?2:1)
     note('交付数量',list.length+' / '+target+' 条',list.length===target,'实际 '+list.length+' 条，要求 '+target+' 条。请核对独立片段是否充足。')
   }
   const pics:Clip[]=[],sound:Clip[]=[],caps:Clip[]=[]
   for(const t of s.tracks)for(const c of t.clips){
      if(t.type==='video'&&!t.hidden&&!c.hidden&&!c.adjustment)pics.push(c)
      if(!t.muted&&!c.muted&&!c.freeze&&sources.get(c.asset!)?.audio)sound.push(c)
      if(t.type==='text'&&c.caption&&!t.hidden&&!c.hidden&&c.text?.trim())caps.push(c)
   }
   if(pics.length){
      const ordered=pics.slice().sort((a,b)=>a.start-b.start)
      let last=0,missed=0,first=-1
      for(const c of ordered){if(c.start>last){missed+=c.start-last;if(first<0)first=last}last=Math.max(last,end(c))}
      missed+=Math.max(0,n-last)
      checks.push({name:'画面覆盖',status:missed?'check':'ok',actual:(n-missed)+' / '+n+' 帧',detail:'可见素材片段覆盖区间，透明区域及合成内容需看成片。',f:first<0?Math.min(last,n-1):first})
      const plate=pics.filter(c=>c.freeze&&c.note?.includes('画面素材不足'))
      if(plate.length)note('定格补足',stepSec(plate.reduce((total,c)=>total+c.len,0)/s.fps)+' 秒',false,plate[0].note,plate[0].start)
   }
   const requested=goal.captions&&['talk','story','mix','shorts','subtitles'].includes(goal.mode)
   if(caps.length||requested)note('对白字幕',caps.length+' 条',!requested||caps.length>0,requested&&!caps.length?'未生成有效字幕。请核对说话内容、静音和所选语言。':undefined)
   if(['mix','story','talk'].includes(goal.mode)){
     const main=s.tracks.slice().reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>!c.hidden&&!c.repair&&!c.adjustment))?.clips.filter(c=>!c.repair&&!c.hidden&&!c.adjustment)||[]
     const count=requestedShots(goal)
     if(count)note('主画面镜头数',main.length+' / '+count+' 镜',main.length===count,'请核对镜头数量、必留素材及最短时长。')
     if(!goal.pace&&wantsSeam(goal)){
       const seams=main.filter((c,i)=>i>0&&c.fadeIn>0&&c.inFx!=='none')
       note('镜头转场',seams.length+' 处',seams.length>0,'缺少可衔接镜头或转场所需画面余量。')
     }
   }
   if(pics.some(activeStabilizer))note('画面防抖',pics.filter(activeStabilizer).length+' 段')
   const soundNeed=wantsOriginal(goal)||/旁白|保留(?:人物)?原声|保留(?:所有)?对白|完整配音|配音配画|声音不动/.test(goal.prompt)&&!/不要旁白|去掉旁白|关闭旁白/.test(goal.prompt)
   if(soundNeed||sound.length)note('声音片段',sound.length+' 段',!soundNeed||sound.length>0,soundNeed&&!sound.length?'要求保留的声音在有效音轨中没有找到。':undefined)
   if(soundNeed&&r.measurement){
     const m=r.measurement,heard=!!m.audio&&(m.maxDb??-100)>-89
     note('复听成片信号',m.audio?(m.maxDb==null?'无可测信号':m.maxDb+' dBFS'):'无音频流',heard,'请核查声音来源、静音状态和原片信号。')
   }
   if(goal.normalize&&r.output){
     const actual=r.measurement?.lufs
     note('交付响度',(actual??'未测得')+' / '+goal.normalize+' LUFS',actual!=null&&Math.abs(actual-goal.normalize)<=1,'成片响度偏离目标超过 1 LU 或未测得有效信号，需确认原声时长和可用峰值空间。')
   }
   if(r.frames!=null)note('成片帧数',r.frames+' / '+n+' 帧',r.frames===n,'编码后帧数 '+r.frames+'，时间线 '+n+' 帧。')
   const plan=r.moviePlan
   const edge=plan?.shortEdge||Math.min(s.w,s.h)
   const scale=edge/Math.min(s.w,s.h),width=Math.round(s.w*scale/2)*2,height=Math.round(s.h*scale/2)*2
   if(plan&&r.output){
      if(plan.surround)note('环绕声交付','5.1 · 48 kHz',r.checks.some(x=>x.includes('已核实声道布局')),'未验证六声道总混，请复核交付版本。')
      note('主交付文件',movies[plan.movie]+' · '+width+' × '+height)
      for(const [k,title] of [['reviewCopy','审片版'],['cleanCopy','净版'],['wavTracks','独立音轨'],['wavMix','总混 WAV']] as const){
        if(!plan[k])continue
        const count=r.attachments?.filter(a=>a.role===k).length||0
        note('另交'+title,count+' 份',count>0,'本次未生成'+title+'，请查看交付记录。')
      }
      if(plan.subtitlePolicy==='sidecar')note('外挂字幕','单独 SRT',!!r.attachments?.some(a=>a.role==='srt'),'缺少单独的对白字幕文件。')
   }
   const earliest=new Set(r.issues.filter(i=>i.kind!=='info').map(i=>i.name))
   if(r.output)checks.push({name:'成片检查',status:earliest.size?'check':'ok',actual:earliest.size?'有 '+earliest.size+' 类提示':'已复检',f:r.issues.find(i=>i.kind!=='info')?.f||0})
   r.delivery={width,height,fps:s.fps,checks,frames:n,fingerprint:sequenceDigest(p,s)}
   r.issues.sort((a,b)=>a.f-b.f)
 }
}
