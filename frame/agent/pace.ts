import {type Sequence,type Project,type Asset,type Mark,type Clip,type Transcript,assert,newKey,clamp,active,audition,mainTrack,uid,stepSec,end,makeClip,lengthOf} from '../core/model'
import {type PaceLook,type SelectionPreview,paceSchedule,excludeReferences,movementName} from '../core/pace'
import {processTask} from '../desktop/tracking'
import {type MaterialSlice,type Matching,choosePace} from '../core/pace-match'
import {type Palette,matchColors,matchPatch} from '../core/profile'
import {handles,frozen} from '../core/motion'
import {apply,type Op} from '../core/edit'
import {chartFor,measureSource} from '../desktop/pace'
import {checkAssets} from '../desktop/projects'
import type {Job} from '../desktop/jobs'
import type {Row} from './coverage'
import {instructions,type Goal} from './intents'
import {assemble} from './cutter'
import {resolvePace} from './pace-command'
import {reviewRounds} from './review-guard'

function palette(x:PaceLook):Palette{
 const [r,g,b]=x.rgb
 const mean=.2126*r+.7152*g+.0722*b
 return {points:x.points,mean,u:b-mean,v:r-mean,spread:.12,gray:x.rgb,confidence:0}
}
function drive(c:Clip,a:PaceLook,b:PaceLook){
 if(c.len<3||a.stability<.35||b.movement>.14||Math.max(Math.abs(a.dx),Math.abs(a.dy),Math.abs(a.zoom))<.035)return false
 const shift=(x:number)=>clamp(x*.44,-.085,.085)
 const x=shift(a.dx),y=shift(a.dy),z=shift(a.zoom)
 const size=1.01+Math.max(Math.abs(x),Math.abs(y))
 c.fit='cover'
 c.keys=[{...newKey(c,0),x:.5-x/2,y:.5-y/2,scale:size+Math.max(-z,0),ease:[.12,.88]},
    {...newKey(c,c.len-1),x:.5+x/2,y:.5+y/2,scale:size+Math.max(z,0)}]
 return true
}
function asRow(clip:Clip,src:MaterialSlice,fps:number):Row{
 const line=clip.note||''
 return {clip,line,shot:{a:src.asset,start:clip.offset,end:clip.offset+clip.len/fps,point:src.point,score:src.rating,sig:src.sig,motion:src.look.movement,line}}
}
export function auditPace(p:Project,s:Sequence,goal:Goal){
 const deny=excludeReferences(p.media,goal.pace?.source)
 const leak=s.tracks.flatMap(t=>t.clips).find(c=>c.asset&&deny.has(c.asset))
 assert(!leak,'候选版误用了参考素材，已中止。请检查后续插入指令。')
 const sheet=goal.pace?.sheet
 assert(sheet,'参考切点缺失')
 const rows=paceSchedule(sheet,s.fps,goal.target)
 const video=s.tracks.find(t=>t.type==='video'&&t.name==='主画面')||mainTrack(s,'video')
 const cuts=new Set(video.clips.filter(c=>!c.hidden&&!c.adjustment&&!c.repair).map(c=>c.start+(c.seam?.right||0)))
 const missing=rows.filter(r=>!cuts.has(r.at))
 const held=video.clips.filter(c=>c.freeze&&c.note?.includes('画面素材不足')).reduce((a,b)=>a+b.len,0)
 return {rows,missing,held,expected:rows.at(-1)!.at+rows.at(-1)!.length}
}
function soundtrack(sources:Asset[],goal:Goal,seconds:number,fps:number,notes:string[]){
 const cmd=instructions(goal.prompt)
 const assets=sources.filter(a=>a.kind==='audio')
 const music=(a:Asset)=>/配乐|背景音乐|music|BGM|伴奏|音乐/i.test(a.name)
 const voice=/配音|录音|旁白|解说|人声轨/.test(cmd)?assets.find(a=>!music(a)):undefined
 if(!voice&&/添加旁白|铺上旁白|加入旁白|配上旁白|导入旁白/.test(cmd))throw Error('请把实际旁白音频也加入本次所选素材。')
 const wantsBed=/配乐|BGM|铺(?:上)?音乐|背景音乐|加(?:入)?音乐/i.test(cmd)
 const bed=wantsBed?(assets.find(music)||assets.find(a=>a!==voice)):undefined
 if(wantsBed&&!bed)throw Error('请把要使用的配乐文件加入本次所选素材。')
 const audio:Clip[]=[]
 if(voice){
   const len=Math.min(Math.round(fps*seconds),Math.round(voice.duration*fps))
   assert(len>0,'旁白时长不足')
   audio.push(makeClip(voice,0,fps,{len}))
   notes.push('旁白使用「'+voice.name+'」的前 '+stepSec(len/fps)+' 秒。'+(voice.duration>seconds+.05?'声音长于画面，请复核尾句。':''))
 }
 if(bed)notes.push('配乐来自「'+bed.name+'」，单独放在配乐轨。')
 return {audio,bed}
}
async function assignment(p:Project,goal:Goal,assets:Asset[],notes:string[],j:Job){
 const opts=goal.pace!,s=active(p),fps=s.fps
 const ref=p.media.find(a=>a.id===opts.source)
 const media=ref?[ref,...assets]:assets
 await checkAssets(media)
 assert(media.every(a=>!a.offline&&!a.changed),'参考或候选素材已移动或变更。请先重连原片。')
 const report=(base:number,span:number,info:string)=>({signal:j.signal,check:()=>j.check(),update:(v:number,m:string)=>j.update(base+span*v,info+' · '+m)})
 const sheet=opts.sheet||await chartFor(ref!,fps,report(.32,.045,'参考片'),opts.policy)
 opts.sheet=sheet
 const plan=paceSchedule(sheet,fps,goal.target)
 const sources=assets.filter(a=>a.kind!=='audio')
 const known=new Map(sources.map(a=>[a.id,a]))
 const slices:MaterialSlice[]=[]
 for(const [i,a] of sources.entries()){
   await j.checkpoint()
   const span=.17/sources.length
   const src=await measureSource(a,s,report(.365+i*span,span,'配画 '+(i+1)+' / '+sources.length))
   if(!src.length)notes.push(a.name+' 未找到完整可用画面。')
   for(const q of src)slices.push(q)
 }
 assert(slices.length*plan.length<=35000000,'候选镜头太多。请精简所选素材范围，或增加参考片最短镜头时长。')
 j.update(.54,'分配 '+slices.length+' 个候选镜头，检查方向和入点')
 const rounds=reviewRounds(goal)
 const fit=plan.length>40||plan.length*slices.length>6000?
   await processTask<Matching>({mode:'pace',plan,slices,fps,opts:{...opts,sheet:undefined},rounds},j.signal,v=>j.update(.54+.044*v,'按时长和方向分配候选镜头 · '+Math.round(v*100)+'%')):
   choosePace(plan,slices,fps,opts,rounds)
 return {s,fps,opts,known,fit,plan,slices}
}
export async function chooseShots(p:Project,spec:import('../core/model').JobSpec,j:Job){
 const v=resolvePace(p,spec)
 assert(v,'请选择一份节奏表')
 const {slices,fit}=await assignment(p,v.goal,v.assets,v.notes,j)
 return {message:'已配画 '+fit.picks.length+' 镜，未写入时间线',options:fit.picks.map((q,row):SelectionPreview=>{
    const x=slices[q.i]
    return {row,asset:x.asset,offset:q.offset,length:q.len,hold:q.hold,reuse:q.reused,movement:movementName(x.look)}
 })}
}
export async function buildPaced(p:Project,goal:Goal,assets:Asset[],tr:Map<string,Transcript>,notes:string[],j:Job){
 const {s,fps,opts,known,fit,plan,slices}=await assignment(p,goal,assets,notes,j)
 const picks=fit.picks
 const rows:Row[]=[],marks:Mark[]=[],heads:Clip[]=[],tails:Clip[]=[]
 let animated=0,held=0,repeat=0
 for(const [i,slot] of plan.entries()){
    const q=picks[i],slice=slices[q.i],a=known.get(slice.asset)!
    const note='参照 '+(i+1)+' · '+movementName(slot)+'　选用 '+movementName(slice.look)+(q.pin?' · 指定':'')+(q.reused?' · 复用':'')
    const c=makeClip(a,slot.at,fps,{len:q.len||q.hold,offset:q.offset,muted:!!opts.silent,note})
    if(!goal.protect&&!c.muted&&a.audio)c.audioIn=c.audioOut=Math.min(1,Math.floor(c.len/3))
    if(opts.grade)Object.assign(c,matchPatch(c,matchColors(palette(slice.look),palette(slot),'参照剪辑 · '+(i+1),opts.grade,true)))
    if(opts.drive&&drive(c,slot,slice.look))animated++
    if(opts.marks)marks.push({id:uid(),kind:'note',frame:slot.at,text:note})
    heads.push(c)
    if(q.len)rows.push(asRow(c,slice,fps))
    if(q.reused)repeat++
    if(q.hold){
       const plate=q.len?frozen(c,end(c)-1,q.hold,s):c
       plate.start=slot.at+q.len
       if(!q.len){plate.freeze=a.kind==='video'||undefined;plate.muted=true}
       plate.note=note+' · 画面素材不足，定格 '+q.hold+' 帧'
       rows.push(asRow(plate,slice,fps))
       held+=q.hold
    }
    tails.push(rows.at(-1)!.clip)
 }
 const ops:Op[]=[]
 let joins=0,fades=0,reduced=0
 if(opts.blend)for(let i=1;i<plan.length;i++){
    const row=plan[i],l=tails[i-1],r=heads[i]
    if(!row.width||row.join==='cut')continue
    if(row.join==='fade'){
       const left=Math.min(Math.ceil(row.width/2),Math.floor(l.len/2))
       const right=Math.min(Math.floor(row.width/2),Math.floor(r.len/2))
       l.fadeOut=left;r.fadeIn=right
       if(goal.protect){l.audioOut=0;r.audioIn=0}else{l.audioOut=left;r.audioIn=right}
       if(left+right)fades++
       if(left+right<row.width)reduced++
       continue
    }
    let n=Math.min(row.width,Math.floor(l.len/2),Math.floor(r.len/2))
    while(n>0){
       const h=handles(p,s,l,r,n)
       if(h.possible&&(l.freeze||h.left<=picks[i-1].spareOut)&&(r.freeze||h.right<=picks[i].spareIn))break
       n--
    }
    if(n){ops.push({op:'transition',id:l.id,right:r.id,style:'fade',frames:n,preserveAudio:goal.protect});joins++}
    if(n!==row.width)reduced++
 }
 const {audio,bed}=soundtrack(assets,goal,goal.target,fps,notes)
 const base=assemble(p,goal,[],tr,'参照剪辑',notes,{duration:goal.target,cover:{rows,audio,marks},bed})
 const result=ops.length?active(apply(audition(p,base),ops,'剪辑助手','参照转场').p):base
 const check=auditPace(p,result,goal)
 let covered=0
 for(const c of mainTrack(result,'video').clips){
   assert(c.start<=covered,'时间线存在未覆盖画格，本次未提交。')
   covered=Math.max(end(c),covered)
 }
 assert(covered===check.expected,'主画面总长异常，本次未提交。')
 assert(!check.missing.length&&lengthOf(result)===check.expected,'时间线与节奏表不一致，本次未提交。')
 notes.push('逐一核对 '+plan.length+' 个镜头起点与 '+check.expected+' 帧总长。参考片未上轨。候选 '+slices.length+' 段，复用 '+repeat+' 镜，定格 '+held+' 帧。')
 if(fit.passes)notes.push('对运动、色调与相邻重复检查 '+fit.passes+' 轮，交换 '+fit.swaps+' 对镜头。平均偏差 '+(fit.prior/plan.length).toFixed(3)+' → '+(fit.loss/plan.length).toFixed(3)+'。')
 if(opts.drive)notes.push('已为 '+animated+' 段静止或低运动画面添加位置与缩放关键帧。')
 if(opts.blend)notes.push('还原叠化 '+joins+' 处，渐暗渐亮 '+fades+' 处。'+(reduced?'有 '+reduced+' 处因余量或镜头长度不足缩短或改成硬切。':''))
 return result
}
