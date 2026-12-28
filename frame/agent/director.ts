
import path from 'node:path'
import {promises as f} from 'node:fs'
import {registerSource} from './registration-command'
import {plateReel} from '../core/plate-clips'
import {pinsFor} from './arc-placement'
import {sceneArc,wholeAssembly,describeArc,direct} from './direct'
import type {StageVote} from './arc-select'
import {arcTrigger} from '../core/direction'
import {galleries,gridMode} from '../core/plate-kit'
import {plateInputs} from './plate-command'
import {fieldStyles} from '../core/field3d'
import {direction as taskDirection,isSong,musicReview,pictureEnd} from '../core/direct-review'
import {scorePlan} from '../core/scoring'
import {apply as applyScore} from '../core/edit'
import {Asset,Project,Sequence,Transcript,JobSpec,Report,QC,Clip,Word,primaryInput,audition,active,lengthOf,seqClone,mainTrack,sequence,makeClip,uid,end,tc,clamp,assert,stepSec,usableName,sorted,now} from '../core/model'
import {validate} from '../core/edit'
import {excludeReferences} from '../core/pace'
import {resolvePace} from './pace-command'
import {buildPaced,auditPace} from './pace'
import {inspectSight} from './sight'
import type {Attention} from '../core/framing'
import {audit,repairCaptions} from '../core/quality'
import {letterRequest,directLetters,applyLetters,reviewLetters} from './letter-command'
import {fixedText,reviewScope,reviewRounds} from './review-guard'
import {templateCommand} from '../core/template-command'
import {builtinRecipe} from '../core/template-styles'
import {makeFromRecipe} from './templates'
import {maskFaces} from './face'
import {faceIntent} from '../core/face-intent'
import {completeSelection} from './selection'
import {voiceRequest,describeVoices,newCameras,direction} from './voice-request'
import {directCam} from './direct-cam'
import {pureScenePass,sceneSequence} from './scenes'
import {stabilize} from './steady'
import {Job} from '../desktop/jobs'
import {Media,extractJPEG,mediaFile} from '../desktop/media'
import {Projects,checkAssets} from '../desktop/projects'
import {readJson} from '../desktop/system'
import {frameVersions} from '../desktop/framing'
import {chooseSpoken,conformDialogue,requestForTimeline} from './dialogue'
import {requestsMatch,matchSequence} from './grading'
import {autoSync,wantsSync} from './align'
import {wantsRhythm,followRhythm} from './rhythm'
import {decodeScene} from './world-command'
import {addScene} from './world'
import {addArt,collectArt,artOnly} from './art'
import {TimeStaging} from './retime'
import {readMatches,boardAssembly} from './board'
import {reactMotion,wantsSignal} from './modulate'
import {versions,decorate} from './style'
import {deliver,repairLimit} from './repair'
import {reviewOptics} from './optic-check'
import {acceptance} from './acceptance'
import {handoff} from '../desktop/signoff'
import {safeFolder} from '../desktop/guard'
import {render} from '../desktop/render'
import {reviewShots,boardLine} from '../core/shot-review'
import {desks,editorialBrief} from '../core/editorial-guides'
import {transcript,createCaptions} from '../desktop/speech'
import {exists,cfg,reportError,log,atomic,uniquePath} from '../desktop/system'
import {Chat,Client,ImageInput,think,objectSchema,nums,str,available} from './brain'
import {instructions,cleanPrompt} from './intents'
import {recut} from './storyline'
import {overlay,requestInserts} from './inserts'
import {layerIntent,onExisting,layerOptions,foleyFor,bedSound} from './layer-plan'
import {layerCut} from './layer-cut'
import {cutaway} from './layer-inserts'
import {transferScope} from './review-guard'
import {clipTags,pairCues,voicePlan,cueRequest,visualOrder,type Row} from './coverage'
import {materialScope,visualSelection,talkPlan,interviewWindows,nonOverlapping} from './selection'
import {analyze,Shot,withLines} from './analyze'
import {captionRequest,chosenCaptions,styleCaptions} from './captions'
import {titleCommand} from './title-command'
import {addCard} from '../core/title-templates'
import {meshAction} from './mesh-command'
import {animateMesh} from './mesh'
import {stemTask,describeSplit} from './isolation-command'
import {divideSound} from './isolation'
import {frequencyTask,describeTask} from './spectral-command'
import {repairSound} from './spectral'
import {selectTimeline,parseGoal,labels,assemble,pickPlan,planEdit} from './cutter'
import {spatialInstructions} from './space'
import {wantsSpatial,spaceHint} from '../core/space-intent'
import {treatmentNames} from '../core/subject'
import {objectTask} from './subject-command'
import {deliveryPlan} from './movie'
import {changes,locateChanges,type PassAudit} from './changes'
import {flowRequest,flowParts,type PostCut} from './flow'
import {deliveryLabels} from '../core/delivery'
import {recLabel} from '../core/journal'
export type AgentOptions={library?:import('../desktop/music').MusicLibrary;client?:Chat;fast?:boolean;maxFrames:number;language:string}
type Goal=ReturnType<typeof parseGoal>
const genuine=(x:unknown)=>typeof x==='string'?x.slice(0,280):''
const short=(s:string,n=160)=>s.length>n?s.slice(0,n)+'…':s
import {analyseDialogue} from '../desktop/dialogue'
import {speaking,speakRanges,mixOf,type Activity} from '../core/sound'
async function permittedBrain(opts:AgentOptions,goal:Goal,job:Job):Promise<Client|undefined>{
  if(goal.useCloud&&['audit','edit','subtitles','repair'].includes(goal.mode))throw Error('时间线修改和审片仅在本机运行，请取消本次云端分析选项')
  if(opts.fast||goal.useAI===false||goal.readingOnly)return
  if(goal.useCloud&&!opts.client)throw Error('请在设置中配置所选模型服务')
  if(!goal.useCloud&&!await available()){job.say('本地视觉模型未就绪，使用本机剪辑规则');return}
  return {observed:req=>job.recording?.detail.requests.push({...req,model:recLabel(req.model,120)}),remote:goal.useCloud?opts.client:undefined,signal:job.signal,calls:0,maxCalls:clamp(goal.budget??4,1,12),note:v=>job.say(v),usage:count=>job.say((goal.useCloud?'授权服务':'本机模型')+' · 第 '+count+' 次分析')}
}
function buildList(p:Project,goal:Goal){
  const list=goal.ids.map(id=>p.media.find(a=>a.id===id)).filter(Boolean) as Asset[]
  if(goal.useCloud&&(!goal.ids.length||list.length!==goal.ids.length))throw Error('请选择允许模型分析的素材')
  assert(list.length===goal.ids.length,'指定素材已不在工程中，请重新选择')
  const inputs=goal.ids.length?list:p.media.filter(['audit','subtitles','edit','repair'].includes(goal.mode)?a=>!a.offline&&!a.changed:primaryInput)
  if(inputs.some(a=>a.offline||a.changed))throw Error('选中的素材有离线或变更，请重连原片')
  if(['mix','story','shorts','talk'].includes(goal.mode)&&p.media.some(a=>a.reference)){
    const skip=excludeReferences(p.media)
    const use=inputs.filter(a=>!skip.has(a.id))
    assert(!inputs.length||use.length,'所选素材都已标为仅作参考。请选择其他素材或先取消标记。')
    return use
  }
  return inputs
}
import {assessFilm} from './film-check'
import {hasPack} from '../desktop/model-packs'
import {withoutPack} from '../core/model-packs'
import {selectionProof} from './selection-proof'
import {mosaic,type Proof} from '../desktop/screen'
export {assessFilm as reviewFrames} from './film-check'
async function rankShots(pool:Shot[],assets:Asset[],goal:Goal,client:Client,job:Job,limit:number,notes:string[],brief:string,votes?:Map<Shot,StageVote>){
  if(!pool.length)return []
  const visual=(!client.remote||goal.sendVision)&&(goal.mode!=='talk'||cueRequest(goal.prompt))
  const words=!client.remote||goal.sendText
  const entries:ImageInput[]=[]
  const proof=selectionProof(pool,assets,visual?limit:0,!!client.remote)
  let triples=0
  for(const [i,x] of pool.entries()){
    await job.checkpoint()
    const a=assets.find(a=>a.id===x.a)
    const points=proof.get(x)
    if(!visual||!a||a.kind==='audio'||!points)continue
    try{
      const src=mediaFile(a,'proxy'),file=await exists(src)?src:a.path,fps=a.fps||30
      const rows:Proof[]=[]
      for(const at of points){
        await job.checkpoint()
        try{
          const frame=Math.round(at*fps),data=await extractJPEG(a,at,384,280,client.signal,file)
          rows.push({frame,data})
          job.preview?.({phase:'candidate',name:a.name,asset:a.id,frame,fps,sourceTime:at,image:'data:image/jpeg;base64,'+data.toString('base64')})
        }catch(e){job.check();log(e)}
      }
      if(!rows.length)continue
      const data=rows.length>1?await mosaic(rows,{w:a.w,h:a.h,fps},rows.length,true):rows[0].data
      if(rows.length>1)triples++
      entries.push({id:'镜头 '+(i+1)+(rows.length>1?'，同一镜头按时间排列的 '+rows.length+' 格':''),data})
    }catch(e){job.check();log(e)}
  }
  if(triples)notes.push('选镜取样 · '+triples+' 个候选已按时间排列多帧，用于核对动作落点和遮挡。')
  const tags=new Map<string,Record<string,string>>()
  if(!client.remote)for(const a of assets.filter(a=>pool.some(x=>x.a===a.id))){
    tags.set(a.id,await readJson(mediaFile(a,'tags'),{}))
  }
  const context=pool.map((x,i)=>({id:i+1,source:assets.findIndex(a=>a.id===x.a)+1,duration:stepSec(x.end-x.start),...(!client.remote?{kind:assets.find(a=>a.id===x.a)?.kind,tags:tags.get(x.a)?.[String(x.start)],notes:short(assets.find(a=>a.id===x.a)?.notes||'',90),sourceName:short(assets.find(a=>a.id===x.a)?.name||'',90)}:{}),...(words&&x.line?{line:short(x.line,160)}:{})}))
  const story=goal.mode==='story'?'聚焦起因、动作、反应和揭示时机，遵守剧本的因果关系。':goal.mode==='shorts'?'根据对白优先选择可独立成立的精彩片段，保留前提。':'兼顾画面清晰度、镜头衔接、信息密度和变化。'
  const arc=votes&&sceneArc(goal)
  const grouping=!!arc&&!client.remote
  const prompt=grouping?'在给出顺序后，用 beats 给入选镜头标出适合的段落。段落编号为 '+arc.beats.map((v,i)=>(i+1)+'='+v).join('、')+'。只有画面或提供的原话能证实时才归类，不必凑齐所有段落。beats 每项只写 {"id":候选编号,"stage":段落编号,"detail":"12字内可见内容"}。':'' 
  const basic={summary:{...str,maxLength:100},order:{...nums,maxItems:Math.min(96,pool.length)}}
  const form=grouping?objectSchema({...basic,beats:{type:'array',maxItems:Math.min(pool.length,16),items:objectSchema({id:{type:'integer'},stage:{type:'integer'},detail:{...str,maxLength:20}})}}):objectSchema(basic)
  const result=await think(client,`用户剪辑要求：${short(goal.prompt,1500)}。${brief&&words?'本地剧本资料：'+short(brief,2400):''}
按${labels[goal.mode]}选择候选素材，${goal.target?'目标 '+goal.target+' 秒。':''}${story}
${editorialBrief(goal.prompt,goal.mode)}${desks[1][1]}${desks[2][1]}${triples?'同一编号下的多格图表示同一段视频的过程，检查进入与离开时是否切断动作或遮脸。仅凭单图不得推测整段表现。':''}
候选清单（序号 id，时长单位秒，source 为来源编号）：${JSON.stringify(context)}。
按最适合的播放顺序给出所选 id，序号不得重复，不要虚构镜头，尽量覆盖时长。仅返回 {"summary":"用实际可见的证据概括选择理由，不超过80字","order":[1,3,2]${grouping?',"beats":[]':''}}。${prompt}`,entries,form,grouping?1110:560)
  if(votes&&grouping&&Array.isArray(result.beats)){
     for(const row of result.beats.slice(0,16)){
        const x=Number.isSafeInteger(row?.id)&&pool[row.id-1]
        if(!x||!Number.isInteger(row.stage)||row.stage<1||row.stage>5||votes.has(x)||!result.order?.includes?.(row.id))continue
        votes.set(x,{stage:row.stage-1,description:typeof row.detail==='string'?genuine(row.detail)?.slice(0,20)||'':''})
     }
     if(votes.size)notes.push('画面归类 · 本机模型给出 '+votes.size+' 个段落建议，经核对镜号后参与排布。')
  }
  if(genuine(result.summary)){notes.push('选镜依据 · '+genuine(result.summary));job.say(notes.at(-1)!)}
  return Array.isArray(result.order)?[...new Set(result.order.filter((n:any)=>Number.isInteger(n)&&n>=1&&n<=pool.length))] as number[]:[]
}
function trimExact(s:Sequence,total:number){
  for(const t of s.tracks){
    t.clips=t.clips.filter(c=>c.start<total)
    for(const c of t.clips)if(end(c)>total){c.len=total-c.start;c.fadeIn=Math.min(c.fadeIn,c.len);c.fadeOut=Math.min(c.fadeOut,c.len)}
  }
}
async function cut(p:Project,list:Asset[],tr:Map<string,Transcript>,goal:Goal,client:Client|undefined,opts:AgentOptions,notes:string[],job:Job,media:Media){
  const pictures=list.filter(a=>a.kind!=='audio')
  const audio=list.filter(a=>a.kind==='audio')
  const wantsVoice=cueRequest(goal.prompt)
  const candidates=audio.filter(a=>!/(?:BGM|配乐|音乐|音效|环境音|背景声)/i.test(a.name)&&(tr.get(a.id)?.words.length||wantsVoice&&/配音|录音|旁白|解说|人声/.test(a.name)))
  const explicitVoices=candidates.filter(a=>/配音|录音|旁白|解说|人声/.test(a.name))
  const voices=pictures.length&&(wantsVoice||goal.mode==='talk'&&pictures.every(a=>!tr.get(a.id)?.words.length))?(explicitVoices.length?explicitVoices:candidates):[]
  const narration=voices[0]
  const bed=pictures.length&&taskDirection(instructions(goal.prompt)).music!=='off'?audio.find(a=>!voices.includes(a)&&isSong(a))||
    audio.find(a=>!voices.includes(a)&&!foleyFor(a)&&!/配音|录音|旁白|解说|人声|台词|对白/.test(a.name)&&(wantsRhythm(goal.prompt)||/背景声/.test(instructions(goal.prompt)))):undefined
  const dialogue=list.filter(a=>a!==bed&&tr.get(a.id)?.words.length)
  const total=goal.target||voices.reduce((n,a)=>n+a.duration,0)||0
  if(goal.mode==='talk'&&dialogue.length&&!narration){
    const spans=await talkPlan(dialogue,tr,goal,client,job,notes)
    if(spans.length){
      job.say(`按逐词时间码整理出 ${spans.length} 段有效对白`)
      notes.push('依据逐词时间码优先在停顿和句末剪切，保留句首和句尾余量。')
      return [assemble(p,goal,spans,tr,'口播精剪',notes,{talk:true,bed})]
    }
  }
  let pool:Shot[]=[]
  if(goal.mode==='shorts'&&dialogue.length)pool=dialogue.flatMap(a=>interviewWindows(a,tr.get(a.id)!,total||45))
  else{
    const sources=pictures.length?pictures:audio
    let i=0
    for(const a of sources){
      await job.checkpoint()
      job.update(.32+.22*i/sources.length,'正在索引画面 '+(i+1)+' / '+sources.length)
      const result=await analyze(a,job.signal,v=>job.update(.32+.22*(i+v)/sources.length,'检测镜头变化、亮度与运动'),/逐帧(?:分析|检测|拆解|识别)|精确切镜/.test(instructions(goal.prompt))?true:undefined)
      const shots=withLines(result,a,tr.get(a.id))
      if(a.kind==='image'&&total)for(const x of shots)x.end=Math.max(4,total/sources.length)
      if(a.kind==='video')media.update(a,{analysis:true})
      pool.push(...shots)
      i++
    }
  }
  if(!pool.length)throw Error('没有足够素材生成剪辑，请选择可用片段')
  if(pool.some(x=>x.score>0)&&pool.some(x=>x.score===0)){
    pool=pool.filter(x=>x.score>0)
    notes.push('已避开未检出有效画面的素材')
  }
  job.say(`共找到 ${pool.length} 段候选素材，开始选择镜头`)
  const visual=visualSelection(pool,list,goal,goal.mode==='shorts'?Math.max(opts.maxFrames,20):opts.maxFrames)
  pool=visual.pool
  if(!pool.length)throw Error('没有符合选材要求的镜头，请调整排除条件。')
  if(visual.missing.length)notes.push('转写与素材信息中没有明确命中「'+visual.missing.join('、')+'」，建议复核实际画面。')
  if(visual.excluded.size)notes.push('已避开 '+visual.excluded.size+' 段含有指定字词的候选。')
  const arc=sceneArc(goal),votes=new Map<Shot,StageVote>()
  let order:Shot[]=[]
  const explicitOrder=visualOrder(goal)
  const fps=active(p).fps
  const plan=narration&&goal.mode!=='shorts'?await voicePlan(voices,tr,fps,goal,pool.length,client,job,notes):undefined
  const lines=plan?plan.windows.filter(w=>w.line).slice(0,32).map((w,i)=>'第 '+(i+1)+' 段 '+short(w.line,110)).join('\\n'):''
  if(client&&client.calls<client.maxCalls&&!explicitOrder&&!(goal.mode==='talk'&&!narration)){
    const chosen=visual.selected
    const subset=await rankShots(chosen,list,goal,client,job,opts.maxFrames,notes,client.remote?'':(lines?'按旁白顺序配画面。旁白转写（只用作素材）：'+lines+'\n':'')+(p.brief||''),arc?votes:undefined).catch(e=>{
      job.check();notes.push('选镜模型未完成，采用本地排序 · '+short(reportError(e)));job.say(notes.at(-1)!);return []
    })
    if(subset.length)client.selections=(client.selections||0)+subset.length
    order=subset.map(i=>chosen[i-1])
  }
  const indexes=new Map(pool.map((x,i)=>[x,i+1]))
  const shortlist=[...new Set([...visual.required,...visual.best.filter(x=>(visual.boosts.get(x)||0)>=3).slice(0,3),...order,...visual.best.slice(0,10)])]
  let ranked=explicitOrder?[]:shortlist.map(x=>indexes.get(x)!).filter(Boolean)
  job.update(.6,'排布画面、声音与字幕')
  if(goal.mode==='shorts'){
    let windows=pool
    if(!dialogue.length){
      windows=[]
      for(const a of list.filter(a=>a.kind==='video')){
        const step=total||Math.max(3,Math.min(45,a.duration/goal.count))
        for(let f=0;f<a.duration-.1;f+=step){
          const possible=pool.filter(q=>q.a===a.id&&q.point>=f&&q.point<f+step)
          const best=possible.map(x=>ranked.indexOf(pool.indexOf(x)+1)).filter(i=>i>=0)
          windows.push({a:a.id,start:f,end:Math.min(f+step,a.duration),point:f+step/2,score:best.length?2-0.02*Math.min(...best):possible.reduce((z,k)=>z+k.score,0)/Math.max(1,possible.length),motion:0,sig:'',line:''})
        }
      }
      ranked=[]
    }
    const rankIndex=new Map(ranked.map((v,i)=>[v,i]))
    const score=(a:Shot)=>{const n=rankIndex.get(indexes.get(a)!)
      return (n==null?0:Math.max(0,2.8-.09*n))+(visual.boosts.get(a)||0)*.9+a.score}
    const picked=nonOverlapping(explicitOrder?windows:[...windows].sort((a,b)=>score(b)-score(a)),goal.count)
    if(!picked.length)throw Error('没有可以切片的素材')
    if(picked.length<goal.count)notes.push('可独立使用的片段不足，只生成 '+picked.length+' 条')
    return picked.map((x,i)=>assemble(p,{...goal,target:0},[x],tr,'切片 '+String(i+1).padStart(2,'0'),notes,{talk:true,bed}))
  }
  if(plan){
    if(arc)notes.push('已优先按旁白的真实时间码配画面，跳过导演分段镜长。')
    const tags=await clipTags(pool,pictures)
    const cover=pairCues(plan,pool,pictures,shortlist,visual,tags,goal,fps,notes)
    await recut(cover.rows,pool,pictures,visual,tags,goal,fps,notes,job,client,opts.maxFrames)
    return [assemble(p,goal,[],tr,'旁白配画',notes,{duration:plan.length,bed,cover})]
  }
  const chronological=goal.mode==='story'||/全[部片]|所有|按顺序|完整/.test(goal.prompt)
  const desired=total||Math.min(pool.reduce((k,x)=>k+x.end-x.start,0),chronological?90:30)
  const explicit=wholeAssembly(goal)
  const pickedInitial=explicit?list.filter(a=>a!==bed&&a!==narration&&(!pictures.length||a.kind!=='audio')).map(a=>({a:a.id,start:0,end:a.duration||4,point:0,score:1,line:'',motion:0,sig:a.hash})):pickPlan(pool,goal,ranked,desired,chronological&&!total&&!ranked.length)
  const chosen=explicit?pickedInitial:completeSelection(goal,pool,pickedInitial,list,visual.required,visual.boosts,fps,desired,explicitOrder,!!bed,notes)
  if(!chosen.length)throw Error('没有可用画面')
  if(arc&&!explicit&&pictures.length)return [await direct(p,{arc,pool,initial:chosen,votes,desired,bed,ranked:order,ordered:explicitOrder,required:visual.required,boosts:visual.boosts},goal,notes,job,tr)]
  if(arc)notes.push('本次为完整拼接或纯音频，不改变镜长。')
  const timing={duration:explicit?(total||chosen.reduce((m,x)=>m+x.end,0)):desired,bed}
  const seq=assemble(p,goal,chosen,tr,labels[goal.mode],notes,timing)
  if(!explicit&&!explicitOrder&&pictures.length&&chosen.length<pool.length&&reviewRounds(goal)>0){
    const shots=mainTrack(seq,'video').clips
    if(shots.length===chosen.length){
       const rows:Row[]=chosen.map((shot,i)=>({shot,clip:shots[i],line:''}))
       const tags=await clipTags(pool,pictures)
       await recut(rows,pool,pictures,visual,tags,goal,fps,notes,job,client,opts.maxFrames)
       if(rows.some((r,i)=>r.shot!==chosen[i]))return [assemble(p,goal,[],tr,seq.name,[],{...timing,cover:{rows,audio:[],marks:[]}})]
    }
  }
  if(goal.mode==='talk'&&!dialogue.length)notes.push('未检测到人声，按现有画面生成候选版本')
  return [seq]
}

export function checkNew(p:Project,s:Sequence,notes:string[],job:Job,goal:JobSpec,ids?:Set<string>){
  const rounds=goal.mode==='edit'||fixedText(goal.prompt)?0:reviewRounds(goal)
  const range=goal.mode==='repair'||goal.mode==='subtitles'?goal.range:undefined
  const keepTime=/保留时码|保持(?:原始)?时间|不(?:要)?(?:修改|调整|动|改)(?:字幕)?时间/.test(goal.prompt)
  let report=audit(p,s)
  for(let i=0;i<rounds&&report.issues.some(x=>x.fix);i++){
    const specific=goal.mode==='subtitles'&&!!captionRequest(goal.prompt)
    const keepBreaks=specific||/原分句|逐句不变|不(?:要)?(?:合并|合句|重分|改.{0,2}断句)|保持断句|双语/.test(goal.prompt)
    const copy={...s,tracks:s.tracks.map(t=>t.type==='text'?structuredClone(t):t)},count=repairCaptions(p,copy,report,{ids,range,keepTime:keepTime||specific,keepBreaks,keepPosition:specific})
    if(!count)break
    const test=audit(p,copy)
    if(test.issues.length>=report.issues.length)break
    const old=new Set(report.issues.map(x=>[x.clip,x.name,x.f].join('|')))
    if(test.issues.some(x=>x.kind!=='info'&&!old.has([x.clip,x.name,x.f].join('|'))))break
    const gone=report.issues.filter(x=>x.fix&&!test.issues.some(y=>x.clip===y.clip&&x.name===y.name&&x.f===y.f))
    if(gone.length)notes.push('字幕复检 · '+gone.slice(0,10).map(x=>tc(x.f,s.fps)+' '+x.name).join('、')+(gone.length>10?' 等 '+gone.length+' 项':''))
    s.tracks=copy.tracks;report=test
    notes.push(`第 ${i+1} 轮自动返工 · 修订 ${count} 处字幕，剩余 ${report.issues.length} 项提示`)
    job.say(notes.at(-1)!)
  }
  report.notes=notes
  if(report.issues.some(x=>x.kind==='block'))throw Error('工程检查未通过 · '+report.issues.find(x=>x.kind==='block')?.detail)
  return report
}
export async function runAgent(repo:Projects,media:Media,spec:JobSpec,opts:AgentOptions,job:Job){
  const work=new TimeStaging()
  try{return await produce(repo,media,spec,opts,job,work)}
  finally{await work.release()}
}
async function detailSpeech(p:Project,seqs:Sequence[],goal:Goal,notes:string[],job:Job){
 if(goal.protect||['audit','repair','subtitles'].includes(goal.mode)||goal.mode==='edit'&&!/避让/.test(goal.prompt)||/整段避让|不分句/.test(goal.prompt))return
 const cache=new Map<string,Activity[]>()
 for(const s of seqs){
   if(!s.tracks.some(t=>!t.muted&&mixOf(t).role!=='voice'&&mixOf(t).duck>0))continue
   for(const t of s.tracks){
     if(t.locked||t.muted||mixOf(t).role!=='voice'||!t.clips.length||t.clips.some(c=>c.locked)||t.clips.every(c=>!speaking(c)))continue
     const key=s.fps+'|'+t.clips.map(c=>[c.asset,c.offset,c.len,c.speed,c.muted,c.freeze,speaking(c)].join(',')).join(';')
     if(cache.has(key)){t.dialogue=cache.get(key);continue}
     try{
       const frames=await analyseDialogue(p,s,t,job,(v,d)=>job.update(.65+v*.015,d))
       t.dialogue=frames;cache.set(key,frames)
       notes.push(t.name+' · 按人声停顿分成 '+speakRanges(p,{...s,tracks:[t]}).length+' 段触发避让，配乐在停顿间回升。')
     }catch(e){
       job.check();notes.push(t.name+' · 保留原避让范围，未更新分句。'+short(reportError(e)))
     }
   }
 }
}
function prepare(p:Project,spec:JobSpec){
  const src=active(p)
  const raw=(spec.prompt||'').trim()
  const pace=resolvePace(p,spec)
  if(pace){
    const {prompt}=pace
    return {...pace,scene:undefined,splitAudio:undefined,sound:undefined,mesh:undefined,
      decorations:{art:[],clean:prompt,other:false},captionWork:captionRequest(prompt),inserts:false,overExisting:false,spokenRequest:undefined,sync:false,template:undefined}
  }
  const layered=layerIntent(raw)&&!['audit','repair','subtitles'].includes(spec.mode)
  if(layered&&onExisting(raw,!!lengthOf(src),spec.mode)){
    const goal=parseGoal({...spec,mode:'edit',prompt:raw},src)
    assert(!goal.useCloud,'给现有时间线分层时只在本机分析，请关闭云端选材。')
    goal.ratio='';goal.paired=false;goal.target=0
    goal.captions=goal.captions&&(spec.captions===true||/(?:识别|生成|补上|添加|加上|加)(?:对白|中文|语音)?字幕/.test(instructions(raw)))
    if(!/(?:选中|所选|选择的)(?:的)?(?:画面|片段|镜头|视频)|只(?:处理|改|剪|做)(?:选中|所选)/.test(instructions(raw)))goal.selected=[]
    else {
      goal.selected=(goal.selected||[]).filter(id=>src.tracks.some(t=>t.type==='video'&&t.clips.some(c=>c.id===id&&c.asset&&!c.audioOnly&&!c.adjustment)))
      assert(goal.selected.length,'先选择要分层的画面片段，或改用当前时间线。')
    }
    const notes=['复制当前画面与混音，保留原时间线。分层时避开现有叠画。']
    return {src,prompt:raw,goal,scene:undefined,splitAudio:undefined,sound:undefined,mesh:undefined,decorations:{art:[],clean:raw,other:false},captionWork:undefined,inserts:false,overExisting:false,spokenRequest:undefined,sync:false,assets:buildList(p,goal),notes,template:undefined}
  }
  const graphic=titleCommand(src,spec)
  if(graphic){
    const goal=parseGoal({...spec,mode:'edit',prompt:raw,useCloud:false},src)
    const notes=[graphic.label+' · '+tc(graphic.op.start,src.fps)+'，独立文字轨道。原画面、声音和对白字幕不变。']
    goal.target=0;goal.captions=false;goal.protect=true;goal.normalize=undefined
    return {graphic,src,prompt:raw,goal,scene:undefined,splitAudio:undefined,sound:undefined,mesh:undefined,decorations:{art:[],clean:raw,other:false},captionWork:undefined,inserts:false,overExisting:false,spokenRequest:undefined,sync:false,assets:buildList(p,goal),notes,template:undefined}
  }
  if(['auto','edit','mix','talk'].includes(spec.mode)&&voiceRequest(raw)){
    const goal=parseGoal({...spec,mode:'edit',prompt:raw},src)
    assert(!goal.useCloud,'对话导播只在本机分析，请关闭本次云端分析。')
    goal.protect=true;goal.normalize=undefined;goal.target=0
    const prompt=raw,notes=['只改节目轨画面。机位、录音、混音和旧时间线保留。','核对机位覆盖和原片时码。全景可用时，持续近黑的画面'+(reviewRounds(goal)?'允许改切全景。':'仅报告。')]
    const assets=buildList(p,goal)
    if(!newCameras(src,prompt))direction(p,src,goal)
    else if(goal.range)throw Error('先建立同步时间线，再指定节目入出点导播。')
    return {src,prompt,goal,scene:undefined,splitAudio:undefined,sound:undefined,mesh:undefined,decorations:{art:[],clean:prompt,other:false},captionWork:undefined,inserts:false,overExisting:false,spokenRequest:undefined,sync:true,assets,notes,template:undefined}
  }
  const scene=spec.mode==='auto'||spec.mode==='edit'?decodeScene(raw):undefined
  if(scene){
    const goal=parseGoal({...spec,mode:'edit',prompt:raw},src)
    assert(!goal.useCloud,'三维合成在本机执行，请关闭本次云端分析。')
    const prompt=raw,notes=['在新时间线上'+(scene.revise?'重绘所选三维合成':'添加独立三维轨道')+'，保留旧版。抽查主体是否可见、是否触边，最多返工 '+reviewRounds(goal)+' 轮。']
    if(scene.registration){
       const reg=scene.registration,{c}=registerSource(p,src,goal,new Set(goal.selected),reg)
       assert(!goal.paired&&!spec.ratio,'平面相机跟踪需沿用当前工程画幅。请先清除任务的画幅选择。')
       goal.ratio='';goal.paired=false;goal.target=0
       notes.push('在所选镜头的 '+c.len+' 帧内'+(reg.quad?'按给定四角':'查找第 '+reg.rank+' 个矩形')+'。实物宽高比 '+reg.aspect.toFixed(3)+'，'+(reg.auto?'估算焦距':(reg.lens==null?'默认':'指定')+'焦距 '+(reg.lens??40)+' mm')+'。原片与原声留在原轨。')
       notes.push('按标记复查角点贴合程度，不能可靠定位时停止，保留当前工程。')
    }
    if(scene.gallery!=null){
       if(scene.reel){
          const reel=plateReel(p,src,new Set(goal.selected||[]))
          assert(!goal.externalRequest||reel.items.every(v=>goal.ids.includes(v.a.id)),'请在本次任务中授权所有选中片段的原片。')
          if(!scene.gallery&&!scene.words.includes(galleries[0]))scene.gallery=reel.layout
          const asked=scene.frames??(scene.duration?Math.round(scene.duration*src.fps):undefined)
          assert(!asked||asked===reel.len,'按片段时间创建画屏会沿用选择范围，不能同时改变总时长。')
          notes.push('沿用 '+reel.items.length+' 个片段的取帧起点、速度、定格和相对位置，合计 '+reel.len+' 帧。不复制片段上的其他效果。')
       }else if(!scene.revise){
          const images=plateInputs(p.media,goal.ids,scene.words)
          assert(images.length,'请指定要放入三维场景的视频、照片或透明图层。')
          notes.push('将按素材选择顺序使用前 '+Math.min(images.length,gridMode(scene.gallery)?8:1)+' 份可用影像。')
       }
       notes.push('画屏只读取画面，原声留在已有音轨。打包工程时包含引用的原片。')
    }
    if(scene.particles!=null)notes.push('粒子可以铺到画边。含文字或物体时，另行隐藏粒子检查主体。')
    const assets=buildList(p,goal)
    return {src,prompt,goal,scene,splitAudio:undefined,sound:undefined,mesh:undefined,decorations:{art:[],clean:prompt,other:false},captionWork:undefined,inserts:false,overExisting:false,spokenRequest:undefined,sync:false,assets,notes,template:undefined}
  }
  const splitAudio=['audit','repair','subtitles'].includes(spec.mode)?undefined:stemTask(raw)
  const sound=['audit','repair','subtitles'].includes(spec.mode)?undefined:frequencyTask(splitAudio?.clean||raw)
  if(sound&&splitAudio)throw Error('请用 → 把人声分离和频谱修音分成两步')
  const mesh=['audit','repair','subtitles'].includes(spec.mode)?undefined:meshAction(sound?.clean||splitAudio?.clean||raw)
  const prompt=mesh?.clean||sound?.clean||splitAudio?.clean||raw
  const lt=directLetters(prompt,spec.mode)
  let goal=parseGoal({...spec,mode:lt||spec.mode,prompt},src)
  if(sound||splitAudio){
    const original=parseGoal({...spec,prompt:raw},src)
    if(original.protect)throw Error('指令同时要求保护原声与'+(splitAudio?'人声分离':'频谱修音')+'，请只保留其中一项。')
    goal.export=original.export
    goal.repairs=reviewRounds({...goal,prompt:raw})
    if(original.mode==='audit'&&/不修改|只检查|仅检查|只做检查|只审片/.test(raw))goal.mode='audit'
  }
  if(mesh&&goal.mode!=='edit'&&!/全部|所有|每(?:个|一)?(?:镜|段)|整条/.test(instructions(prompt)))throw Error('请先选中时间线上的画面设置网格动画，组片时请明确写「每段」或「全部」。')
  if(mesh?.reset&&goal.mode!=='edit')throw Error('撤下网格变形需要已有时间线。')
  if(splitAudio?.original!=null&&goal.mode!=='edit')throw Error('切换分轨需要在已有时间线中执行。')
  if(sound?.restore&&goal.mode!=='edit')throw Error('恢复修音前原声需要在已有时间线上执行。')
  const template=['auto','mix','story'].includes(spec.mode)?templateCommand(prompt):undefined
  if(template){
    if(spec.useCloud)throw Error('模板任务在本机运行，请关闭云端分析。')
    assert(!spec.externalRequest||template.id,'外部指令仅支持内置模板')
    const base=parseGoal({...spec,mode:'mix',prompt},src)
    const activate=!!spec.ratio||/竖(?:屏|版)|横(?:屏|版)|9:16|16:9|1:1/.test(instructions(prompt.replace(template.title,'')))
    goal={...base,ratio:activate?base.ratio:'',paired:activate&&base.paired}
    const assets=buildList(p,goal),notes:string[]=[]
    if(template.id){
       const {seq,items}=builtinRecipe(template.id)
       const slots=items.filter(v=>!v.figure&&!v.art)
       notes.push('使用模板布局 '+seq.w+' × '+seq.h+'，时长 '+stepSec(lengthOf(seq)/seq.fps)+' 秒。')
       if(slots.length>assets.length&&!template.repeat)notes.push('有 '+slots.length+' 处替换，缺少素材时请加「允许复用」。')
    }else notes.push('按完整名称查找自存模板，使用模板的画幅与时长。')
    return {src,prompt,goal,scene:undefined,splitAudio,sound,mesh,decorations:{art:[],clean:prompt,other:false},captionWork:captionRequest(prompt),inserts:false,overExisting:false,spokenRequest:undefined,sync:false,assets,notes,template}
  }
  const decorations=lt||goal.mode==='audit'||goal.mode==='repair'?{art:[],clean:prompt,other:false}:collectArt(prompt,src.fps)
  if(decorations.art.length){
    const edit=parseGoal({...spec,mode:goal.mode,prompt:decorations.clean},src)
    goal={...edit,ratio:goal.ratio,paired:goal.paired,export:goal.export,protect:goal.protect}
  }
  const captionWork=captionRequest(goal.prompt)
  if((captionWork?.look||captionWork?.font)&&['auto','edit','subtitles'].includes(spec.mode)&&lengthOf(src)&&!/(?:剪成|剪一|整理成|混剪|剪出|剪辑成|新剪|集锦|长片切片|分成|根据剧本|按剧本)/.test(instructions(prompt))){
    goal.mode='subtitles'
    if(/全片|全部字幕|所有字幕|全体字幕/.test(instructions(prompt))){goal.selected=[];goal.range=undefined}
  }
  if(!arcTrigger.test(instructions(prompt))&&!lt&&!splitAudio&&!sound&&captionWork&&spec.mode==='auto'&&lengthOf(src)&&!/(?:剪成|剪一|整理成|混剪|剪出|剪辑成|新剪|集锦|长片切片|分成|根据剧本|按剧本)/.test(instructions(prompt)))goal.mode='subtitles'
  if(captionWork)goal.captions=true
  if(layered&&['auto','edit'].includes(spec.mode))goal.mode=/剧情|情节|漫剧|故事|动画|叙事|剧本/.test(instructions(prompt))?'story':'mix'
  const inserts=!layered&&['auto','edit','talk','mix'].includes(spec.mode)&&requestInserts(prompt)
  const overExisting=inserts&&!!lengthOf(src)&&['auto','edit'].includes(spec.mode)&&!/(?:重剪|剪成|剪一条|新剪|整理成|做成)/.test(instructions(prompt))
  if(inserts&&goal.useCloud)throw Error('口播补镜会读取时间线上现有原话和附近画面，请使用本机分析。')
  if(inserts)goal.mode=overExisting?'edit':'talk'
  const spokenRequest=inserts||layered?undefined:requestForTimeline(prompt,spec.mode,!!lengthOf(src))
  const sync=!!(spec.mode==='auto'||spec.mode==='edit'||spec.mode==='mix')&&wantsSync(goal)
  if(spokenRequest||sync)goal.mode='edit'
  assert(Object.hasOwn(labels,goal.mode),'未知剪辑任务')
  const availableAssets=buildList(p,goal)
  const scope=['mix','story','shorts','talk'].includes(goal.mode)?materialScope(availableAssets,prompt):undefined
  const assets=scope?.list||availableAssets
  const notes:string[]=[]
  if(sceneArc(goal)){
     const pins=pinsFor(goal.prompt,assets)
     if(pins.some(Boolean)){
        assert(!wholeAssembly(goal),'固定镜头与完整拼接不能同时使用，请保留一个要求。')
        notes.push(pins.map((a,i)=>a?(i?'固定尾镜':'固定首镜')+' · '+a.name:'').filter(Boolean).join('，')+'。')
     }
  }
  if(scope?.restricted)notes.push('已按素材名称筛选，保留 '+assets.length+' 份素材。')
  if(scope?.ordered){goal.prompt+='，按素材顺序';notes.push('按指定的文件顺序选材。')}
  return {src,prompt,goal,scene:undefined,splitAudio,sound,mesh,decorations,captionWork,inserts,overExisting,spokenRequest,sync,assets,notes,template:undefined}
}

type Preparation=ReturnType<typeof prepare>
function prepareOrder(p:Project,spec:JobSpec){
 const order=flowRequest(spec)
 if(!order)return {one:prepare(p,spec),order}
 const raw=parseGoal({...spec,prompt:cleanPrompt(spec.prompt)},active(p))
 const one=prepare(p,{...spec,prompt:order.head,export:raw.export,repairs:reviewRounds({...spec,mode:spec.mode})})
 const {goal,notes}=one
 if(order.after.length&&['audit','repair'].includes(goal.mode))throw Error('修改安排需要放在审片和交付前面。')
 if(order.after.length&&spec.mode==='auto'&&!order.explicit&&!['mix','talk','story','shorts'].includes(goal.mode))return {one:prepare(p,spec),order:undefined}
 const fin=order.delivery&&parseGoal({...spec,prompt:order.head+'，'+order.delivery,mode:goal.mode},active(p))
 if(fin)goal.normalize=goal.protect?undefined:fin.normalize
 goal.export=goal.export&&raw.export
 if(goal.export)Object.assign(goal,deliveryPlan({...goal,prompt:spec.prompt}))
 if(goal.useCloud)notes.push(goal.reviewSource?'模型可在本次预算内复审获准选段。合成画面与工程留在本机。':'授权服务只参与第一步选材，后续修改和合成画面留在本机。')
 if(order.after.length){
    notes.push('先完成「'+order.head.slice(0,100)+'」，后续按上一步的镜头编号和时间执行。每条候选都要通过全部步骤，再一次性提交。')
    for(const [i,v] of order.after.entries()){
       const normal=instructions(v.prompt)
       if(/剪成|剪一条|做成一条|重新组片|重剪全片|按剧本|按分镜|插入模板|套用模板|生成新片|开始剪辑|新建工程|删除工程|重新导入/.test(normal))throw Error('第 '+(i+2)+' 步又要求组片。请把组片放在开头，后续修改已有镜头。')
       const cfg=parseGoal({mode:v.mode,prompt:v.prompt,ids:[]},one.src)
       if(cfg.paired)throw Error('横竖两版请在第一步指定，后续会分别修改。')
       if(goal.protect&&(stemTask(v.prompt)||/(?:频谱修音|频谱降噪|调低原声|原声音量|去掉原声|关闭原声|静音原声)/.test(normal)))throw Error('第 '+(i+2)+' 步与第一步的原声保护要求冲突。')
       notes.push('第 '+(i+2)+' 步 · '+labels[v.mode]+' · '+v.prompt.slice(0,140))
    }
 }
 if(order.delivery)notes.push('交付要求 · '+order.delivery.slice(0,140))
 return {one,order}
}
/** Resolve the same choices used by produce(), without scheduling jobs or loading any media. */
export function orderPreview(p:Project,spec:JobSpec){
 const {one,order}=prepareOrder(p,spec)
 const {src,goal,scene,splitAudio,sound,mesh,decorations,captionWork,inserts,spokenRequest,sync,assets,notes,template}=one
 const assemble=['mix','story','shorts','talk'].includes(goal.mode)
 const edit=goal.mode==='edit',mode=goal.mode,variants=assemble||edit
 const dialogue=sync&&voiceRequest(one.prompt)
 const letters=one.graphic||captionWork?.look||mode==='audit'||mode==='repair'||scene||dialogue?undefined:letterRequest(one.prompt)
 const frames=lengthOf(src)
 if(!assemble&&!scene&&!sync&&!frames&&!letters?.phrase)notes.push('当前时间线为空，请先放入片段，或选择组片任务。')
 if(assemble&&!assets.length&&!template)notes.push('还没有可用素材，请先导入素材。')
 if(goal.normalize==null&&spec.normalize!=null)notes.push('指令要求保留原声级别，取消响度调整。')
 if(spec.export&&!goal.export)notes.push('指令限制导出，本次不生成成片。')
 if(goal.useCloud&&(!assemble||inserts))notes.push('该任务使用本机处理，请关闭云端选项。')
 const selected=goal.selected||[],locks=src.tracks.reduce((n,t)=>n+t.clips.filter(c=>c.locked||t.locked).length,0)
 const target=edit?objectTask(goal.prompt):undefined
 if(target&&!target.reset)notes.push(target.reuse?'沿用原片中已保存的选区。':target.label?'本机查找「'+target.label+'」的轮廓。请复核目标和跟踪边缘。':'按原片上的保留点或选框跟踪，片段帧从 0 起算。')
 if(target?.treatment?.op==='repair')notes.push('先对齐前后帧，再修补选区。没有可用背景时会用周边像素补齐。')
 if(target?.treatment?.op==='mosaic')notes.push('跟丢或遮挡会露出原画面，请逐帧验收后再发布。')
 if(mesh)notes.push(mesh.reset?'恢复变形前的原片，保留时间线上的其他调整。':'使用原片坐标，片段帧从 0 开始。逐帧检查翻折、挤压和图钉偏差。'+(mesh.allowFold?'按指令允许画面重叠。':'发现翻折时检查网格密度。'))
 const arc=assemble&&sceneArc(goal)
 if(arc){
   notes.push('预计分段 · '+describeArc(arc)+'。按镜头可用帧数调整切点，保留原速。')
   if(arc.marks)notes.push('在时间线标出实际入选的各段起点。')
   if(wholeAssembly(goal))notes.push('完整拼接优先，不会按导演节奏裁切。')
 }
 const layered=layerIntent(goal.prompt)&&(assemble||edit)&&!scene&&!goal.pace
 if(layered){
   const opt=layerOptions(goal.prompt)
   notes.push('独立叠层 · '+[opt.insert&&'匹配反应镜头',opt.detail&&'局部特写',opt.panel&&'斜切分屏',opt.echo&&'动作留影',opt.fx&&'光效',opt.separate&&'同期原声',opt.foley&&'拟音'].filter(Boolean).join('、')+'。按实际落点取舍。')
   if(opt.foley&&opt.stock)notes.push('优先使用所选短音效，缺少时在本地生成短音效 WAV。可写“不要拟音”。')
   if(edit&&goal.captions)notes.push('已有对白字幕时跳过识别，避免重复。')
 }
 const modeLabel=layered?'分层精剪':one.graphic?'字卡 · '+one.graphic.label:captionWork?.look?'字幕 · '+captionWork.look.name:captionWork?.font?'字幕 · '+captionWork.font.label:arc?'导演剪辑 · '+arc.name:dialogue?'对话导播':letters&&edit?'逐字动效':goal.pace?'参照剪辑':splitAudio&&edit?(splitAudio.original!=null?'切换分轨':'人声与分轨'):scene?.registration?'平面相机跟踪':scene?((scene.revise?'修改':'')+(scene.gallery!=null?'三维影像':scene.particles!=null?'三维粒子':'三维合成')):mesh&&edit?(mesh.reset?'撤下网格变形':'网格变形'):sound&&edit?(sound.restore?'恢复修音前原声':'频谱修音'):target?(target.reset?'恢复抠像前原片':target.treatment?(target.options.invert?'背景':'目标')+' · '+treatmentNames[target.treatment.op]:'物体抠像'):template?'模板 · '+template.title:sync?'音画同步':inserts?'口播补画面':spokenRequest?'按原话精剪':labels[mode]
 const repair=scene||letters||dialogue?reviewRounds(goal):repairLimit(goal,!!goal.export&&(assemble||mode==='repair'))
 if(mode==='repair')notes.push((selected.length?'只修复选中 '+selected.length+' 段。':'')+(goal.range?'仅限完全落在入出点内的片段。':'')+(reviewRounds(goal)?'检查整条时间线，锁定和标记位置保留。':'只标记异常，保留字幕和画面。'))
 const ratio=variants&&goal.paired?'pair':variants&&goal.ratio||''
 const captions=mode==='subtitles'||!!captionWork||(dialogue||assemble||layered)&&!!goal.captions
 const summary=[modeLabel,assemble?assets.length+' 份素材':mode==='audit'||mode==='repair'?'当前时间线':selected.length?'已选 '+selected.length+' 段':goal.range?'入出点区间':dialogue?'多机位节目':layered?'当前时间线':edit?'按指令或播放头':'整条时间线']
 if(dialogue)summary.push(describeVoices(src,one.prompt))
 if(letters){summary.push(letters.name);notes.push('使用本机字体。抽查文字可见性和笔画是否越界。'+(repair?'可在新版本调整静态文字的位置和字号，保留已有运动路径。':'仅记录问题。'))}
 if(order?.after.length)summary.push('连续 '+(order.after.length+1)+' 步')
 if(assemble&&!template)summary.push(goal.target?'目标 '+goal.target+' 秒'+(mode==='shorts'?' / 条':''):'按内容定长度')
 if(scene){
   if(scene.gallery!=null)summary.push(galleries[scene.gallery]||'画屏参数')
   if(scene.particles!=null)summary.push(fieldStyles[scene.particles]||(scene.revise?'改粒子参数':fieldStyles[0]))
   if(scene.phrase)summary.push('立体字「'+scene.phrase.slice(0,42)+'」')
   if(scene.duration)summary.push(scene.duration+' 秒')
   if(scene.frames)summary.push(scene.frames+' 帧')
 }
 if(splitAudio){
    if(!edit)summary.push('人声与分轨')
    notes.push(describeSplit(splitAudio)+'。'+(splitAudio.original!=null?'只切换对齐的原片和分轨。':'本机估计第一条音轨的声部，保留原片和独立推子，复核采样数与合并误差。'))
 }
 if(sound){
    if(!edit)summary.push('频谱修音')
    notes.push(describeTask(sound)+(sound.region?' · '+(sound.timeline?'时间线':'片段内')+' '+sound.region.join('–')+' 秒':'')+(sound.lane?' · '+sound.lane:'')+'。'+(sound.restore?'保留声音轨上的剪辑和混音。':'仅在本机处理第一条原声音轨，保留处理步骤和修改前版本。'))
 }
 if(mesh&&!edit)summary.push('网格变形')
 if(mode==='shorts')summary.push('最多 '+goal.count+' 条')
 if(!template)summary.push(ratio==='pair'?'横竖各一版':ratio||src.w+' × '+src.h)
 if(captions)summary.push('处理字幕')
 if(goal.protect)summary.push('保护原声')
 if(goal.export&&goal.normalize)summary.push(goal.normalize+' LUFS')
 if(decorations.art.length)summary.push(decorations.art.length+' 项动态图形')
 if(faceIntent(instructions(spec.prompt)))summary.push('处理人脸区域')
 if(locks&&!assemble)summary.push('锁定 '+locks+' 段')
 const plan=goal.export?deliveryPlan({...goal,prompt:spec.prompt}):undefined
 if(plan){
   summary.push(...deliveryLabels(plan))
   if(plan.shortEdge>Math.min(src.w,src.h))notes.push('时间线或源片尺寸不足时，放大输出不会补回细节。')
   if(plan.movie==='alpha')notes.push('透明通道只保留未被素材盖住的区域。')
 }
 summary.push(goal.export?'导出与复检':mode==='audit'?'只检查':'仅工程')
 if(repair)summary.push('返工上限 '+repair+' 轮')
 return {project:p.id,sequence:src.id,revision:p.revision,mode,modeLabel,saveAsNew:mode!=='audit',summary,notes,
  target:assemble?goal.target:undefined,count:mode==='shorts'?goal.count:undefined,ratio,sourceCount:assets.length,
  ...(order?{steps:flowParts(order),after:order.after.length}:{}),
  captions:captions||!!order?.after.some(v=>v.mode==='subtitles'),delivery:plan,protect:goal.protect,normalize:goal.export?goal.normalize:undefined,repairs:repair,export:goal.export,committed:false}
}
function layerName(p:Project,current:string){
 const stem='分层精剪 · '+current.replace(/^分层精剪 · /,'').replace(/ · 第 \d+ 版$/,'').slice(0,82)
 let name=stem,ver=1
 const used=new Set(p.sequences.map(s=>s.name))
 while(used.has(name))name=stem+' · 第 '+(++ver)+' 版'
 return name
}
/** Build a candidate in shared staging storage. This step never writes project history or publishes a file. */
async function draftPass(repo:Projects,media:Media,opts:AgentOptions,job:Job,work:TimeStaging,p:Project,client:Client|undefined,pre:Preparation,sub?:{branch:number;part:number}){
  const {src,prompt,goal,scene,splitAudio,sound,mesh,decorations,captionWork,inserts,overExisting,spokenRequest,sync,assets,notes,template}=pre
  const layered=layerIntent(prompt)&&['edit','mix','story','shorts','talk'].includes(goal.mode)&&!scene&&!goal.pace&&!pre.graphic
  const layerEdit=layered&&goal.mode==='edit'
  const dialogue=sync&&voiceRequest(prompt)
  const letters=pre.graphic||captionWork?.look||goal.mode==='audit'||goal.mode==='repair'||scene||dialogue?undefined:letterRequest(prompt)
  const lettersOnly=!!letters&&goal.mode==='edit'&&directLetters(prompt,'edit')
  const titleSets=new Map<Sequence,Set<string>>()
  const board=pre.graphic||goal.pace||template||scene||lettersOnly||dialogue?[]:readMatches(p,assets,goal)
  const selected=goal.selected||[]
  const anchor=overExisting?chooseSpoken(src,p.media,{...goal,selected:/选中|所选/.test(prompt)?goal.selected:[]}):spokenRequest&&!sync?chooseSpoken(src,assets,goal):undefined
  const applicable=anchor?anchor.sources:goal.mode==='subtitles'?assets.filter(a=>src.tracks.some(t=>t.clips.some(c=>c.asset===a.id&&(!selected.length||selected.includes(c.id))))):assets
  const needLayerCaptions=layerEdit&&goal.captions&&!src.tracks.some(t=>t.type==='text'&&t.clips.some(c=>c.caption))
  const layerVoices=layerEdit?new Set(src.tracks.filter(t=>!t.muted&&(
    t.type==='video'||t.type==='audio'&&(mixOf(t).role==='voice'||/人声|录音|旁白|原声|对白|配音|同期|解说/.test(t.name))
  )).flatMap(t=>t.clips.filter(c=>!c.muted&&(!selected.length||selected.includes(c.id))).map(c=>c.asset))):undefined
  const spoken=applicable.filter(a=>(!layered||!foleyFor(a)&&!bedSound(a)&&(!layerVoices||layerVoices.has(a.id))&&(layerEdit||!layerOptions(prompt).insert||!cutaway(a)))&&a.audio&&(!goal.pace?.silent||a.kind==='audio')&&!/配乐|BGM/i.test(a.name))
  const tr=new Map<string,Transcript>()
  const existing=!!(captionWork||letters)&&!captionWork?.fresh&&!letters?.fresh&&goal.mode==='subtitles'&&chosenCaptions(src,src,goal).length>0
  const needSpeech=!!anchor||!!sceneArc(goal)&&(goal.protect||/原声|人声|同期声|台词/.test(instructions(prompt))&&!/无声版|关闭原声|原声关闭|静音/.test(instructions(prompt)))||goal.captions&&!board.some(x=>x.caption.trim())||['talk','shorts','subtitles'].includes(goal.mode)||/旁白|配音|解说|录音|讲话|人物台词|这句|原话|说到|对白/.test(prompt)
  if(!template&&needSpeech&&!existing&&(needLayerCaptions||anchor||!['edit','audit','repair'].includes(goal.mode))){
    for(const [i,a] of spoken.entries()){
      await job.checkpoint()
      const result=await transcript(a,goal.language||opts.language,job.signal,(v,d)=>job.update(.025+.29*(i+v)/spoken.length,d+'  '+(i+1)+' / '+spoken.length)).catch(e=>{
        job.check()
        if(hasPack('speech')||e?.message!==withoutPack('speech'))throw e
        if(anchor||goal.mode==='subtitles'||/按(?:原话|对白|台词)|去(?:掉)?(?:口误|停顿)|删(?:掉)?口误|(?:识别|添加|生成|提取|配上|加上|带)(?:中英|中文|对白|对话|原声)?字幕|逐字字幕/.test(instructions(prompt)))
          throw Error(withoutPack('speech')+' 也可先导入已有字幕再编辑。')
        const hint='未安装字幕识别，本次只用已有转写和剧本信息，未识别的语音请试听核对。'
        if(!notes.includes(hint)){notes.push(hint);job.say(hint)}
        return undefined
      })
      if(!result)continue
      media.update(a,{words:true});tr.set(a.id,result)
    }
  }
  await job.checkpoint()
  let seqs:Sequence[]=[],picked:Set<string>|undefined
  const soundPicks=sound||splitAudio?new Set<string>():undefined
  const adjusted=new Map<Clip,Attention[]>()
  const auditOnly=goal.mode==='audit'
  const templateOps:any[]=[]
  let logFrom=0
  const point=(title:string,kind:import('../core/journal').StepKind='adjust',always=false)=>{
    const record=job.recording
    if(!record||auditOnly)return
    const before=record.detail.steps.length
    for(const [i,seq] of seqs.entries())record.take(p,seq,{
      title,branch:sub?.branch??i,kind,why:prompt,notes:notes.slice(logFrom),onlyChanged:!always
    })
    if(before!==record.detail.steps.length)logFrom=notes.length
  }
  if(layerEdit){
    const s=seqClone(src,layerName(p,src.name))
    if(goal.selected?.length){
      picked=transferScope(src,s,new Set(goal.selected))
      assert(picked?.size,'选中的片段不在当前时间线，请重新选择。')
    }
    if(needLayerCaptions&&tr.size){
      const fresh=createCaptions(src,tr,selected,goal.range)
      if(fresh.clips.length){s.tracks.unshift(fresh);notes.push('识别 '+fresh.clips.length+' 句对白。')}
      else notes.push('未找到可用对白，跳过添加字幕。')
    }
    seqs=[s]
  }else if(pre.graphic){
    const s=seqClone(src,'字卡 · '+pre.graphic.label+' '+(p.revision+1))
    picked=new Set([addCard(s,pre.graphic.op)])
    seqs=versions(p,[s],goal,notes,picked)
  }else if(scene){
    const edit=artOnly(p,goal)
    edit.s.name='三维合成 '+(p.revision+1)
    seqs=versions(p,[edit.s],goal,notes,edit.picked)
    picked=await addScene(p,seqs,goal,scene,repo,work,job,notes,edit.picked)
  }else if(goal.pace){
    if(goal.pace.source)work.dependencies.add(goal.pace.source)
    job.say('参照剪辑 · 检查镜头长度和运动方向')
    const base=await buildPaced(p,goal,assets,tr,notes,job)
    seqs=versions(p,[base],goal,notes)
  }else if(template){
    job.say('套用模板 · '+template.title)
    const {seq,luts}=await makeFromRecipe(template,p,repo,media,assets,goal,opts.language,notes,work,job)
    for(const [key,data] of Object.entries(luts))templateOps.push({op:'lut',key,data})
    seqs=[seq]
  }else if(auditOnly){
    if(!lengthOf(src))throw Error('请先把片段放到时间线上')
    seqs=[src]
  }else if(goal.mode==='repair'){
    if(!lengthOf(src))throw Error('请先把片段放到时间线上')
    seqs=[seqClone(src,(goal.readingOnly?'字幕复修 v':'审片修订 v')+(p.revision+1))]
    notes.push(goal.readingOnly?'只修已有字幕。保持画面、音轨和原话不变。':'在新时间线上检查字幕、技术闪帧和空档。锁定片段和标记保留。')
    if(!reviewRounds(goal))notes.push('本次仅标记异常。')
    if(goal.selected?.length||goal.range)notes.push('只在'+(goal.selected?.length?'选中的 '+goal.selected.length+' 段':'时间线')+(goal.range?'完全位于入出点内的部分':'')+'尝试复修。')
    if(!goal.export&&reviewRounds(goal))notes.push('修订不覆盖原稿。可在审片中对照原镜，导出时再核对全片。')
  }else if(goal.mode==='subtitles'&&existing){
    const s=seqClone(src,'字幕修订 '+(p.revision+1))
    await styleCaptions(s,chosenCaptions(src,s,goal),prompt,client,job,notes)
    seqs=[s]
  }else if(goal.mode==='subtitles'){
    const t=createCaptions(src,tr,selected,goal.range)
    assert(t.clips.length,'没有检测到对应的人声。检查所选素材、片段与静音状态。')
    if(captionWork)await styleCaptions(src,t.clips,prompt,client,job,notes)
    const s=seqClone(src,'字幕版 '+(p.revision+1))
    s.tracks.unshift(t);seqs=[s];notes.push(`已对齐 ${t.clips.length} 条字幕`)
  }else if(lettersOnly){
    const edit=artOnly(p,goal)
    edit.s.name='逐字动效 '+(p.revision+1)
    picked=edit.picked
    seqs=versions(p,[edit.s],goal,notes,picked)
  }else if(sync){
    const take=await (dialogue?directCam:autoSync)(p,assets,goal,job,notes,media,opts.language)
    seqs=versions(p,[take],goal,notes)
  }else if(inserts){
    let source=src,voice=anchor?.clips||[]
    if(!overExisting){
       const talkers=assets.filter(a=>a.kind==='video'&&tr.get(a.id)?.words.length)
       assert(talkers.length,'请导入口播视频以及单独的空镜素材。只有声音时，请选择旁白配画。')
       const take=talkers[0]
       if(talkers.length>1)notes.push('以首份有对白的视频「'+take.name.slice(0,80)+'」为主讲，其余视频供补镜使用。')
       const input={...goal,prompt:goal.prompt.replace(/(?:讲到|说到|提到|讲出|提及|听到|说出)\s*[“「"‘'][^”」"’']+[”」"’']/g,'')}
       const all=goal.protect||/完整(?:保留)?口播|保留全部原话|全段保留/.test(goal.prompt)
       const talk=all?[{a:take.id,start:0,end:take.duration,point:take.duration/2,line:'',score:1,motion:0,sig:take.hash}]:await talkPlan([take],tr,input,client,job,notes)
       source=assemble(p,{...goal,target:all?0:goal.target},talk,tr,'口播底片',notes,{talk:true})
       voice=mainTrack(source,'video').clips
    }
    const extra=await overlay(p,source,voice,tr,assets,goal,client,job,notes,media,opts.maxFrames,async(shots,brief)=>{
       if(!client||client.calls>=client.maxCalls)return []
       const hits=await rankShots(shots,assets,{...goal,mode:'mix'},client,job,opts.maxFrames,notes,brief).catch(e=>{job.check();notes.push('补镜初选改用本机关键词 · '+short(reportError(e)));return []})
       return hits.map(i=>shots[i-1])
    })
    picked=extra.picked
    seqs=overExisting?[extra.s]:versions(p,[extra.s],goal,notes)
  }else if(anchor&&spokenRequest){
    const cut=conformDialogue(p,goal,spokenRequest,anchor.lane,anchor.clips,tr,notes)
    picked=cut.picked
    seqs=versions(p,[cut.s],goal,notes,picked)
    job.say(notes.at(-1)!)
  }else if(pureScenePass(goal.prompt)&&['mix','story','talk','shorts'].includes(goal.mode)){
    const take=await sceneSequence(p,assets,goal,job,notes)
    seqs=versions(p,[take],goal,notes)
  }else if(goal.mode==='edit'){
    const edit=decorations.art.length&&!decorations.other?artOnly(p,goal):await planEdit(p,goal,client,work.plan(p,repo,job,client),job,soundPicks)
    if(wantsRhythm(goal.prompt)){
      const chosen=edit.s.tracks.flatMap(t=>t.clips).filter(c=>edit.picked.has(c.id))
      await followRhythm(p,edit.s,goal,notes,job,chosen)
    }
    picked=edit.picked
    seqs=versions(p,[edit.s],goal,notes,picked,soundPicks);notes.push(...edit.notes)
  }else{
    if(!assets.length)throw Error('先导入素材，即可交给剪辑助手')
    if(board.length&&sceneArc(goal))notes.push('按分镜表的实际区间组接，未调整镜长。')
    if(board.length)job.say('逐镜核对分镜表 · '+board.length+' 个镜头')
    const recipe=layered?layerOptions(prompt):undefined
    const inputs=recipe?assets.filter(a=>!foleyFor(a)&&a.tag!=='帧序拟音'&&(!bedSound(a)||recipe.bed)&&(board.length||!recipe.insert||!cutaway(a))):assets
    if(recipe)assert(inputs.some(a=>a.kind!=='audio'),'请另选主画面，标注为插镜的素材会单独用于补镜。')
    const base=board.length?[boardAssembly(p,board,inputs,tr,goal,notes)]:await cut(p,inputs,tr,goal,client,opts,notes,job,media)
    if(wantsRhythm(goal.prompt))for(const seq of base)await followRhythm(p,seq,goal,notes,job)
    seqs=versions(p,base.map(s=>decorate(p,s,goal,notes)),goal,notes)
  }
  point(sub?'第 '+sub.part+' 步 · '+prompt:layerEdit?'保留原剪点和底片':labels[goal.mode],sub?'adjust':goal.mode==='edit'||goal.mode==='subtitles'?'edit':goal.mode==='repair'?'repair':'assemble',true)
  if(!auditOnly){
    if(!scene){
    if(captionWork&&goal.mode!=='subtitles'&&!['edit','repair'].includes(goal.mode)){
      for(const s of seqs)await styleCaptions(s,s.tracks.filter(t=>!t.locked&&t.type==='text'&&!t.hidden).flatMap(t=>t.clips.filter(c=>!template||c.caption)),prompt,client,job,notes)
    }
    if(captionWork)point('设置对白样式')
    if(faceIntent(instructions(prompt))&&(['talk','story','mix','shorts'].includes(goal.mode)||spokenRequest||sync||inserts))for(const s of seqs){
       const targets=s.tracks.filter(t=>t.type==='video'&&!t.locked&&!t.hidden).flatMap(t=>t.clips)
       await maskFaces(p,s,targets,prompt,notes,job)
    }
    if(faceIntent(instructions(prompt)))point('处理画面中的人脸区域')
    if(!goal.pace&&goal.mode!=='repair'&&goal.mode!=='subtitles'&&requestsMatch(goal.prompt))for(const s of seqs)await matchSequence(p,s,goal,job,notes,picked)
    if(requestsMatch(goal.prompt))point('匹配镜头色彩')
    if(goal.mode!=='repair'&&goal.mode!=='subtitles')await frameVersions(p,seqs,goal,job,notes,picked,adjusted)
    point('调整画幅与构图')
    if(mesh)await animateMesh(p,seqs,mesh,goal,repo,work,job,notes,picked)
    if(mesh)point('网格变形和动画')
    if(splitAudio)await divideSound(p,seqs,splitAudio,goal,repo,work,job,notes,soundPicks?.size?soundPicks:picked)
    if(splitAudio)point('分离音轨')
    if(sound)await repairSound(p,seqs,sound,goal,repo,work,job,notes,soundPicks?.size?soundPicks:picked)
    await detailSpeech(p,seqs,goal,notes,job)
    point('处理声音与对白')
    if(decorations.art.length){
      await addArt(p,repo,work,job,seqs,goal,decorations.art,notes,picked)
      point('合成动效图层')
      goal.prompt=prompt
    }
    if(letters){
       const before=picked&&new Set(picked)
       if(lettersOnly)picked?.clear()
       for(const seq of seqs){
          const local=before&&new Set(before)
          const captions=goal.mode==='subtitles'?existing?chosenCaptions(src,seq,goal):seq.tracks[0].clips:undefined
          const ids=applyLetters(seq,letters,goal,notes,local,captions)
          titleSets.set(seq,ids)
          if(lettersOnly)for(const id of ids)picked?.add(id)
       }
    }
    if(letters)point('设置文字动效')
    if(wantsSignal(prompt)&&['talk','shorts','story','mix'].includes(goal.mode))for(const s of seqs)await reactMotion(p,s,goal,[],notes,job,true)
    }
    point('按声音驱动画面')
    const names=new Set(p.sequences.map(x=>x.name))
    for(const s of seqs){let i=2;const base=s.name;while(names.has(s.name))s.name=base+' '+i++;names.add(s.name)}
  }
  if(!goal.protect&&!auditOnly&&goal.mode!=='edit'&&goal.mode!=='repair'&&goal.mode!=='subtitles'&&(goal.surround||wantsSpatial(instructions(prompt))||spaceHint(instructions(prompt)))){
    for(const s of seqs)spatialInstructions(p,s,{...goal,prompt},notes,true)
  }
  for(const s of seqs)validate(audition(p,s))
  if(['talk','shorts','story','mix'].includes(goal.mode)&&!auditOnly){
    for(const s of seqs)await stabilize(p,s,s.tracks.filter(t=>t.type==='video'&&!t.locked).flatMap(t=>t.clips),instructions(prompt),notes,job,false)
  }
  point('校正轨道与画面稳定性')
  if(layered){
    // Publish the unmodified foundation and the complete draft while review
    // is running. Never expose a partially committed project to other editors.
    if(job.recording)await job.recording.flush()
    for(const s of seqs){
      if(!layerEdit)s.name=layerName(p,s.name)
      await layerCut(p,s,goal,assets,work,repo.file,job,notes,client,opts.maxFrames,point,layerEdit?picked:undefined)
      validate(audition(p,s))
    }
    if(job.recording)await job.recording.flush()
  }
  for(const s of seqs)if(titleSets.has(s)){
    // Repair in the draft so subsequent workflow steps see the corrected title.
    await reviewLetters(s,goal,job,notes,titleSets.get(s))
    validate(audition(p,s))
  }
  if(titleSets.size)point('复核并修整文字','repair')
  return {seqs,adjusted,picked,templateOps,existing,titleSets,tr}
}
function followUp(p:Project,prev:Preparation,part:PostCut,chosen:Set<string>|undefined,work:TimeStaging){
 const goal=prev.goal,s=active(p)
 const frame=clamp(['mix','story','talk','shorts'].includes(goal.mode)?0:goal.frame||0,0,Math.max(0,lengthOf(s)-1))
 const selection=/选中|所选|刚才的?片段|上一(?:个)?步骤?的?(?:镜头|片段)/.test(instructions(part.prompt))
 const source=goal.pace?prev.assets.map(a=>a.id):goal.ids
 const ids=source.length?Array.from(new Set([...source,...work.added.map(a=>a.id)])):[]
 const selected=selection?s.tracks.flatMap(t=>t.clips.filter(c=>chosen?.has(c.id)).map(c=>c.id)):[]
 if(selection&&!selected.length)throw Error('上一步没有可以沿用的片段选择，请指定镜头编号或时间区间')
 const job:JobSpec={prompt:part.prompt,mode:part.mode,selected,frame,ids,externalRequest:goal.externalRequest,language:goal.language,faceCheck:goal.faceCheck,autoFrame:goal.autoFrame,
    useCloud:false,useAI:goal.useAI,export:goal.export,budget:goal.budget,repairs:goal.repairs}
 const sub=prepare(p,job)
 assert(sub.goal.mode===part.mode&&!sub.template&&!sub.sync,'请把同步、模板和组片要求放在第一步')
 sub.goal.protect=goal.protect||sub.goal.protect
 return sub
}
async function produce(repo:Projects,media:Media,spec:JobSpec,opts:AgentOptions,job:Job,work:TimeStaging){
  const p=structuredClone(repo.require()),epoch=repo.epoch,file=repo.file
  const startTime=Date.now()
  const {one,order}=prepareOrder(p,spec)
  const {src,goal,assets,notes}=one
  if(['story','mix','talk','shorts','repair','audit'].includes(goal.mode)){
    const brief='导演 · '+editorialBrief(goal.prompt,goal.mode)
    notes.push(brief);job.say(brief)
  }
  if(goal.export){const plan=deliveryPlan({...goal,prompt:order?spec.prompt:one.prompt});Object.assign(goal,plan);notes.push('交付安排 · '+deliveryLabels(plan).join(' · '))}
  job.say(`${labels[goal.mode]} · 工程 v${p.revision}，${assets.length} 份素材${order?.after.length?'，连续 '+(1+order.after.length)+' 步':''}`)
  const client=await permittedBrain(opts,goal,job)
  const steps=order?.after||[],n=steps.length
  const start=()=>draftPass(repo,media,opts,job,work,p,client,one)
  const first=await (n?job.phase(0,.38,'第 1 步 · ',start):start())
  if(spec.useCloud){
     const got=client?.selections||0
     if(got)job.say('授权服务已返回 '+got+' 项有效选材建议，组接与复核保留在本机。')
     else{
       const issue=client?.calls?'模型没有返回可用的候选编号':'本次任务没有向模型请求选材意见，请检查选材方式、素材和对白授权'
       job.say(issue)
       if(spec.requireService)throw Error(issue+'。已按要求停止，未提交修改。')
       job.say('按本次设置继续使用本机选材。')
     }
  }
  const {seqs,adjusted,templateOps,existing}=first
  const recording=job.recording
  if(recording)await recording.flush()
  const auditOnly=goal.mode==='audit'
  const evidence:PassAudit[][]=seqs.map(()=>[])
  if(n){
    const count=seqs.length*n
    let pending=0
    for(const [i,base] of seqs.entries()){
      let s=base,selected=first.picked
      if(goal.mode==='edit'||goal.mode==='subtitles')evidence[i].push(changes(src,base,1,order!.head))
      for(const [k,part] of steps.entries()){
        const label=`第 ${k+2}/${n+1} 步 · ${seqs.length>1?base.name+' · ':''}`
        await job.checkpoint()
        assert(repo.epoch===epoch,'工程已切换，未写入连续修改')
        try{
           const ref=audition(p,s)
           const item=followUp(ref,one,part,selected,work)
           const begin=.38+.285*pending++/count
           job.say(label+part.prompt.slice(0,105))
           const branch=await job.phase(begin,begin+.285/count,label,()=>draftPass(repo,media,opts,job,work,ref,client?.remote?undefined:client,item,{branch:i,part:k+2}))
           assert(branch.seqs.length===1&&!branch.templateOps.length,'每一步修改需要保留一条时间线')
           const next=branch.seqs[0]
           next.name=base.name
           validate(audition(p,next))
           const facts=changes(s,next,k+2,part.prompt)
           evidence[i].push(facts)
           if(recording){
             recording.take(p,next,{kind:'check',title:'第 '+(k+2)+' 步复核 · '+facts.changed+' 处变化',branch:i,why:part.prompt,notes:facts.notes})
             await recording.flush()
           }
           notes.push('【'+label+part.prompt.slice(0,160)+'】',...item.notes,...facts.notes)
           job.say(label+'已核对 '+facts.changed+' 处变化，当前 '+lengthOf(next)+' 帧')
           // Carry automatic framing only across untouched geometry. Never
           // override a later manual zoom or realignment in the face pass.
           for(const [ti,t] of s.tracks.entries()){
             const dst=next.tracks[next.tracks.length-s.tracks.length+ti]
             if(!dst||dst.type!==t.type||dst.name!==t.name)continue
             for(const [ci,c] of t.clips.entries()){
               const value=adjusted.get(c),b=dst.clips[ci]
               if(!value||!b)continue
               const geometry=(x:Clip)=>[x.asset,x.start,x.len,x.offset,x.speed,x.x,x.y,x.scale,x.rotation,x.fit,x.crop,x.keys,x.bindings,x.rig,x.pins,x.steady]
               if(JSON.stringify(geometry(c))===JSON.stringify(geometry(b)))adjusted.set(b,value)
               adjusted.delete(c)
             }
           }
           for(const [c,a] of branch.adjusted)adjusted.set(c,a)
           s=next;selected=branch.picked;seqs[i]=s
        }catch(e){
           job.check()
           throw Error(label+reportError(e).slice(0,260)+'。此次连续任务未提交，原版保留。')
        }
      }
    }
    if(steps.some(v=>v.mode==='subtitles'))goal.captions=true
  }
  if(order){
    goal.prompt=cleanPrompt(spec.prompt)
    const last=steps.map(x=>parseGoal({mode:x.mode,prompt:x.prompt,ids:[]},src).ratio).filter(Boolean).at(-1)
    if(last){goal.ratio=last;goal.paired=false}
  }
  // Library audio is local and never sent to a model as part of the source list.
  // These are existing user files, not temporary retime assets eligible for cleanup.
  const beds:Asset[]=[]
  const musicGoal=taskDirection(spec.prompt)
  if(opts.library&&!spec.externalRequest&&['story','mix','talk','shorts'].includes(goal.mode)&&!goal.pace&&!goal.range&&musicGoal.music!=='off'){
    for(const [i,s] of seqs.entries()){
      const stop=pictureEnd(s)
      if(!stop||musicReview(p,s,stop).placed||s.tracks.some(t=>t.type==='audio'&&t.clips.some(c=>assets.some(a=>a.id===c.asset&&isSong(a)))))continue
      await job.checkpoint()
      try{
        const pick=assets.find(isSong)
        if(!pick&&!(await opts.library.prepare())){notes.push('无可用配乐 · 可将音乐文件夹拖入曲库');continue}
        const song=pick||await opts.library.best(spec.prompt,stop/s.fps)
        const draft=audition(p,s)
        const plan=scorePlan(draft,song,{op:'score'})
        const scored=applyScore(draft,plan.ops,'本机','按画面与对白配乐',true).p
        const imported=scored.media.find(a=>a.id===plan.asset)
        if(imported&&!p.media.some(a=>a.id===plan.asset)){p.media.push(imported);beds.push(imported)}
        seqs[i]=active(scored)
        const note='自动配乐 · '+song.name+' · '+(plan.len/s.fps).toFixed(1)+' 秒'
        job.say(note);notes.push(note)
        recording?.take(p,seqs[i],{kind:'edit',title:note,branch:i})
      }catch(e){
        job.check()
        notes.push('未自动加配乐 · '+reportError(e).slice(0,160))
      }
    }
  }
  job.update(.67,'复查素材、时间线、字幕与音画')
  const restriction=goal.mode==='subtitles'?new Set((existing?chosenCaptions(src,seqs[0],goal):seqs[0].tracks[0].clips).filter(c=>!goal.range||c.start>=goal.range[0]&&end(c)<=goal.range[1]).map(c=>c.id)):reviewScope(src,seqs[0],goal)
  if(goal.pace)for(const seq of seqs)auditPace(p,seq,goal)
  const reviewStart=notes.length
  const reports=seqs.map(s=>checkNew(p,s,notes,job,goal,restriction))
  if(notes.some(v=>v.startsWith('未安装字幕识别'))&&goal.captions)for(const report of reports){
    report.issues.push({name:'字幕识别未执行',kind:'warn',f:0,detail:'部分素材没有转写。可导入已有字幕或在模型与授权中添加字幕识别包。'})
  }
  await inspectSight(p,seqs,goal,job,notes,reports,adjusted,restriction)
  for(const [i,s] of seqs.entries()){
    await job.checkpoint()
    if(!auditOnly)recording?.take(p,s,{kind:'repair',title:'修正剪点和构图',branch:i,onlyChanged:true,notes:notes.slice(reviewStart)})
    if(!goal.readingOnly)await reviewOptics(p,src,s,goal,job,reports[i],notes,restriction)
    if(!goal.readingOnly)reports[i].issues.push(...await reviewLetters(s,goal,job,n||!first.titleSets.has(s)?notes:[],goal.mode==='repair'?restriction||new Set(s.tracks.flatMap(t=>t.clips.map(c=>c.id))):undefined))
    validate(audition(p,s))
    if(!auditOnly)recording?.take(p,s,{kind:'repair',title:'校正光效与文字',branch:i,onlyChanged:true,notes:notes.slice(reviewStart)})
    if(client&&client.calls<client.maxCalls&&goal.mode!=='subtitles'&&(!client.remote||goal.reviewSource&&!!(goal.sendText||goal.sendVision))){
      job.update(.71+.08*i/seqs.length,client.remote?'核对授权选段':'本机回看切点前后画面')
      const allowance=client.calls+Math.ceil((client.maxCalls-client.calls)/(seqs.length-i))
      try{await assessFilm(p,s,client,goal,job,reports[i],first.tr,restriction,allowance)}catch(e){
        job.check();notes.push('模型复审未完成 · '+short(reportError(e)));job.say(notes.at(-1)!)
        reports[i].issues.push({kind:'warn',f:0,name:'模型复审未完成',detail:'未核实的镜头请使用逐镜对照复查。'})
      }
    }
    if(recording){
      const {issues,checks}=reports[i]
      recording.take(p,s,{kind:'check',title:'审片 · '+issues.filter(v=>v.kind!=='info').length+' 处需复核',branch:i,
        at:issues.find(v=>v.kind!=='info')?.f,notes:[...checks,...notes.slice(reviewStart),...issues.map(v=>'F'+v.f+' · '+v.name+' '+v.detail)]})
    }
  }
  if(recording)await recording.flush()
  await job.checkpoint()
  job.update(.8,'保存候选时间线和审片记录')
  if(repo.epoch!==epoch)throw Error('工作期间已切换工程，候选版本未覆盖当前工程')
  let committed=p.revision
  let changed=false
  if(!auditOnly){
    const live=repo.require();changed=live.revision!==p.revision
    const sources=new Set(seqs.flatMap(t=>t.tracks.flatMap(r=>r.clips.map(c=>c.asset))))
    if(goal.pace){
       for(const seq of seqs)auditPace({...p,media:p.media.map(a=>live.media.find(b=>b.id===a.id)?.reference?{...a,reference:true}:a)},seq,goal)
    }
    const files=p.media.filter(a=>sources.has(a.id)||work.dependencies.has(a.id))
    const current=new Map(live.media.map(a=>[a.id,a.hash]))
    const staged=new Map([...work.added,...beds].map(a=>[a.id,a.hash]))
    assert(files.every(a=>staged.get(a.id)===a.hash||current.get(a.id)===a.hash),'任务期间有原片被移除或重连，未覆盖现有工程，请基于最新版本执行')
    await checkAssets(files)
    assert(files.every(a=>!a.changed&&!a.offline),'原片在剪辑期间已变动，请重新检查素材')
    job.check()
    const edit=await repo.edit([...templateOps,...(work.added.length||beds.length?[{op:'import',media:[...work.added,...beds]}]:[]),{op:'addSequences',sequences:seqs,activate:!changed}],(layerIntent(goal.prompt)&&!['audit','repair','subtitles'].includes(goal.mode)?'分层精剪':labels[goal.mode])+' · '+String(seqs.length)+' 条',live.revision,'剪辑助手',true,p.id,()=>!job.signal.aborted)
    work.saved=true
    committed=edit.revision
    if(recording){
       for(const [i,s] of seqs.entries())recording.take(p,s,{kind:'save',title:'保存「'+s.name+'」',branch:i,revision:committed,why:changed?'期间工程已更新，另存候选时间线，保持当前手动修改。':'保留原版，写入可编辑的候选时间线。'})
       recording.committed(committed)
       await recording.flush()
    }
    if(changed)notes.push('剪辑期间工程已有手动操作，候选版已另存，当前时间线未切换')
    job.say('已保存 '+seqs.map(s=>s.name).join('、')+'，原版保留')
  }
  reports.forEach(x=>x.revision=committed)
  const files:string[]=[],subtitles:string[]=[]
  const directory=path.join(path.dirname(file),'导出')
  if(goal.export){
    await safeFolder(directory)
    for(const [i,s] of seqs.entries()){
      await job.checkpoint()
      const editable=!auditOnly&&!['edit','subtitles'].includes(goal.mode)
      const out=await deliver(repo,p,s,committed,goal,directory,job,(v,d)=>job.update(.8+.19*(i+v)/seqs.length,d),notes,editable,restriction,i)
      files.push(out.file);if(out.subtitle)subtitles.push(out.subtitle)
      const fresh=out.report
      if(out.improved){
        seqs[i]=out.sequence;committed=out.revision
        const prior=reports[i],revised=audit(p,out.sequence)
        revised.revision=committed;revised.notes=notes
        revised.checks.push(...prior.checks.filter(x=>x.includes('视觉模型')||x.includes('人物构图')||x.includes('光效同帧')||x.includes('授权原片')||x.includes('授权转写')||x.includes('剪点回看')).map(x=>'修复前 · '+x))
        revised.issues.push(...prior.issues.filter(x=>x.name==='视觉复审建议'||x.name==='模型复审未完成'||x.name.includes('面部')||x.name.startsWith('光效')||x.name.startsWith('逐字动效')).map(x=>({...x,clip:undefined})))
        reports[i]=revised
      }
      const report=reports[i]
      const known=new Set(report.issues.map(x=>x.name+x.f))
      report.issues.push(...fresh.issues.filter(x=>!known.has(x.name+x.f)))
      report.checks=[...new Set([...report.checks,...fresh.checks])]
      report.measurement=fresh.measurement;report.output=out.file;report.moviePlan=fresh.moviePlan;report.attachments=fresh.attachments;report.encoder=fresh.encoder;report.frames=fresh.frames;report.duration=fresh.duration
      const anomalies=fresh.issues.filter(x=>['疑似黑闪','黑画面','疑似白闪','白画面'].includes(x.name))
      if(anomalies.length)notes.push('保留可能刻意设计的纯色画面或闪帧，已列入待复核位置。')
    }
  }
  acceptance(p,seqs,reports,goal)
  for(const [i,e] of evidence.entries())if(e.length){
    const checks=locateChanges(e,seqs[i]),r=reports[i]
    r.delivery!.checks.push(...checks)
    for(const c of checks)if(c.status==='check')r.issues.push({name:c.name+' · '+c.actual,f:c.f||0,kind:'warn',detail:c.detail||c.actual})
  }
  const snapshot=await handoff(p,seqs,reports,directory,committed,job)
  if(snapshot)notes.push('已单独保存对应的可编辑工程，引用本机原片。移动设备前可用「打包工程」复制所需素材。')
  if(recording&&files.length)for(const [i,s] of seqs.entries()){
    const report=reports[i]
    recording.take(p,s,{kind:'deliver',title:'成片和工程已保存',branch:i,revision:report.revision,at:report.issues.find(x=>x.kind!=='info')?.f,
      why:'成片 '+path.basename(files[i])+(snapshot?'，工程 '+path.basename(snapshot):''),notes:[...report.checks,...(report.delivery?.checks||[]).map(x=>x.name+' · '+x.actual),...report.issues.map(x=>'F'+x.f+' · '+x.name+' '+x.detail)]})
  }
  const extras=reports.flatMap(r=>r.attachments?.filter(a=>a.role!=='srt').map(a=>a.file)||[])
  const count=reports.reduce((n,r)=>n+r.issues.filter(x=>x.kind!=='info').length,0)
  const message=(auditOnly?'已完成审片':`已保存 ${seqs.length} 条时间线`)+(files.length?'，已导出 '+files.length+' 条成片':'')+(extras.length?'，附 '+extras.length+' 份文件':'')+(count?'，'+count+' 项建议复核':'')
  const elapsed=(Date.now()-startTime)/1000
  const lines=[p.name+'   /   v'+committed,'任务 '+spec.prompt,message,'模型调用 '+(client?.calls||0)+' 次，耗时 '+elapsed.toFixed(1)+' 秒','',...notes]
  for(const [i,s] of seqs.entries()){
    lines.push('','【'+s.name+'】  '+tc(lengthOf(s),s.fps),'',...reports[i].checks,'',...reports[i].issues.map(x=>tc(x.f,s.fps)+'  '+x.name+'  '+x.detail),'','剪辑清单')
    const record=reports[i].delivery!
    lines.splice(-1,1,...record.checks.map(q=>(q.status==='check'?'复核   ':'记录   ')+q.name+'   '+q.actual),...(record.videoSha?['成片 SHA-256  '+record.videoSha,'交付工程  '+path.basename(snapshot),'工程 SHA-256  '+record.snapshotSha]:[]),'','剪辑清单')
    for(const item of reports[i].attachments||[])lines.splice(-2,0,item.label+'  '+path.basename(item.file)+'  SHA-256  '+item.sha)
    const board=reviewShots(s,reports[i].issues)
    if(board.length)lines.push('','逐镜对照 · 字幕来自时间线，标记用于定位','',...board.map(x=>boardLine(x,s.fps)),'','轨道明细')
    for(const t of s.tracks)for(const c of t.clips)lines.push(`${t.name}  ${tc(c.start,s.fps)} — ${tc(end(c),s.fps)}   ${c.text||c.name}  ${c.asset?'原片入点 '+stepSec(c.offset)+' 秒':''}`)
  }
  const reportDir=path.join(path.dirname(file),'审片')
  await safeFolder(reportDir)
  const reportPath=await uniquePath(reportDir,labels[goal.mode]+' v'+committed,'.txt')
  await f.writeFile(reportPath,'\uFEFF'+lines.join('\r\n'),{encoding:'utf8',flag:'wx'})
  const titleSet=goal.mode==='edit'&&!n&&!changed?first.titleSets.get(seqs[0]):undefined
  const posterTitle=titleSet?.size===1?seqs[0].tracks.flatMap(t=>t.clips).find(c=>titleSet.has(c.id)&&!c.caption&&c.kinetic&&!c.kinetic.off)?.id:undefined
  return {posterTitle,file:files[0]||reportPath,logfile:reportPath,snapshot,files,extras,subtitles,report:reports[0],reports,elapsed,notes,message,sequences:seqs.map(x=>x.id),changed}
}
