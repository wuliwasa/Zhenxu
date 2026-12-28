import {end,tc,type Clip,type Project,type Report,type Sequence,type QC,type Asset} from '../core/model'
import {frameBox,canReframe,type Attention} from '../core/framing'
import {views,simpleVisual,moveCaptions,protectFaces,type FaceView} from '../core/sight'
import {fixedText,reviewRounds} from './review-guard'
import {Sight} from '../desktop/sight'
import {type Job} from '../desktop/jobs'
import {log} from '../desktop/system'
import {type Goal} from './intents'
import {hasPack} from '../desktop/model-packs'
import {faceBreaks} from './roll-review'

type Adjusted=Map<Clip,Attention[]>
const newCuts=new Set(['talk','story','shorts','mix'])
/** Evaluate untransformed base plates and caption rectangles only. No attempt to identify a person. */
export async function inspectSight(p:Project,list:Sequence[],goal:Goal,job:Job,notes:string[],reports:Report[],adjusted:Adjusted,restrict?:Set<string>){
 if(goal.faceCheck===false||/不(?:要|需|用)?(?:进行)?(?:人脸|面部)(?:检查|复核|检测|识别)|关闭人脸/.test(goal.prompt))return
 const mode=goal.mode,auto=newCuts.has(mode)
 if(!auto&&!['repair','audit','subtitles'].includes(mode)&&!adjusted.size)return
 const media=new Map(p.media.map(a=>[a.id,a]))
 const noMoveText=fixedText(goal.prompt)
 const noReframe=/不(?:要)?(?:重构图|移动|改动画面|改画面|动画面|处理画面|跟随)|原样|保持构图|居中裁切|中心裁切|不裁切/.test(goal.prompt)
 if(!hasPack('faces')){
    notes.push('未安装人脸位置包，未检查挡脸与面部裁切。字幕边界与时间线仍在本机检查。')
    return
 }
 const writable=reviewRounds(goal)>0
 const changeText=writable&&!noMoveText&&(auto||['repair','subtitles'].includes(mode))
 const changesAllowed=!goal.readingOnly&&goal.autoFrame!==false&&!noReframe
 const eye=new Sight(job)
 try{
 for(const [i,s] of list.entries()){
   const report=reports[i]
   const hasCaps=s.tracks.some(t=>t.type==='text'&&!t.hidden&&t.clips.some(c=>c.caption&&!c.hidden))
   const matte=new Set(s.tracks.map(t=>t.matte?.source))
   const pictures=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&!t.matte&&!matte.has(t.id))
   const items=pictures.flatMap(t=>t.clips.flatMap(c=>{
     const a=media.get(c.asset||'')
     if(!simpleVisual(c)||!a||a.offline||a.changed||a.figure||a.layer||a.kind==='audio')return []
     const reframe=adjusted.has(c),covered=c.fit==='cover'&&frameBox(s,c,a).window<.9
     if(!reframe&&!hasCaps&&!covered&&mode!=='repair'&&mode!=='audit')return []
     if(mode==='edit'&&!reframe)return []
     return [{c,t,a,reframe,covered}]
   })).sort((a,b)=>a.c.start-b.c.start)
   if(!items.length)continue
   const v:FaceView[]=[],issues:QC[]=[]
   let frames=0,matching=0,better=0,skipped=0,worked=0
   // A bounded, evenly-spaced pass covers the beginning, middle and end of longer sequences.
   const count=Math.min(144,items.length)
   for(let r=0;r<count;r++){
     await job.checkpoint()
     const index=Math.round(r*(items.length-1)/Math.max(1,count-1))
     const {c,t,a,reframe,covered}=items[index]
     job.update(.671+.033*(i+r/count)/list.length,`本机检查裁切与字幕位置 · ${r+1} / ${count}`)
     const cap=Math.max(3,Math.min(180,Math.floor(1460/count)))
     const points=await eye.inspect(s,c,a,cap,reframe||covered||mode==='repair'||mode==='audit'||c.len>=s.fps*3?6:3).catch(e=>{job.check();log('人脸位置',e);return []})
     if(!points.length){skipped++;continue}
     worked++
     frames+=points.length
     matching+=points.filter(v=>v.boxes.some(b=>b[4]>=.72)).length
     if(!points.some(v=>v.boxes.length))continue
     const overlap=pictures.some(tr=>tr!==t&&tr.clips.some(x=>!x.adjustment&&!x.hidden&&x.start<end(c)&&end(x)>c.start))
     if(!overlap&&a.kind==='video')issues.push(...faceBreaks(c,s.fps,points))
     if(covered||reframe){
       const possible=writable&&(!restrict||restrict.has(c.id))&&changesAllowed&&!t.locked&&!c.locked&&!c.group&&!overlap&&!s.marks.some(m=>m.frame>=c.start&&m.frame<end(c))&&(reframe||mode==='repair'&&canReframe(c))
       const result=protectFaces(s,c,a,points,/固定取景|固定构图/.test(goal.prompt),adjusted.get(c))
       if(result.patch&&possible){
          Object.assign(c,result.patch);better++
          if(better<=12)notes.push(`${tc(c.start,s.fps)} · ${c.name} 人物构图复修。${result.before.total} 个取样位置，估计面部裁切占比 ${(result.before.loss*100).toFixed(1)}% → ${(result.after.loss*100).toFixed(1)}%，保留 ${c.keys.length} 个关键帧。`)
       }
       const check=possible?result.after:result.before
       if(check.loss>.065||check.clipped>Math.ceil(check.total*.1))issues.push({name:'面部可能超出画幅',clip:c.id,kind:'warn',f:c.start+check.position,end:end(c),detail:`${c.name} · ${check.clipped}/${check.total} 个有效取样位置可能裁掉人物，请核对取景。`})
     }
     if(hasCaps&&!overlap)v.push(...views(s,c,a,points))
   }
   const text=moveCaptions(s,v,changeText,notes,restrict)
   if(better||text.touched){
      const message=`${s.name} · 同一批画面复核后，调整 ${better} 个取景和 ${text.touched} 条字幕。`
      notes.push(message);job.say(message)
   }
   report.checks.push(`本机人物构图抽检 ${worked}/${items.length} 段 · ${frames} 帧，${matching} 帧检测到面部 · 检查 ${text.processed} 条字幕${skipped?' · '+skipped+' 段取样失败':''}`)
   report.issues.push(...issues,...text.issues)
   report.issues.sort((a,b)=>a.f-b.f)
 }
 }finally{eye.close()}
}
