
import {Asset,Clip,Transcript,Project,Sequence,JobSpec,audition,active,findClip,seqClone,sequence,track,end,mainTrack,mediaBy,atKey,makeClip,lengthOf,clamp,uid,ratioSizes,assert,sorted,stepSec} from '../core/model'
import {apply,Op,validate,limits} from '../core/edit'
import {insertAdjustment,adjustBounds} from '../core/layers'
import {requestsMatch} from './grading'
import {eraseOps,eraseTitles} from './erase'
import {wantsRhythm} from './rhythm'
import {objectTask,withoutSubjectStyle} from './subject-command'
import {warpRequest,portraitRequest,type TimePlan} from './retime'
import {trackFromPrompt,followingMask} from './roto'
import {Job} from '../desktop/jobs'
import {reactMotion,wantsSignal} from './modulate'
import {directControl,wantsControl} from './control'
import {directRig,wantsRig} from './rig'
import {faceIntent} from '../core/face-intent'
import {maskFaces} from './face'
import {applySteps} from './scopes'
import {Shot} from './analyze'
import type {Coverage} from './coverage'
import {Client,think,str,objectSchema,nums} from './brain'
import {createCaptions} from '../desktop/speech'
import {parseGoal,labels,numeric,cleanPrompt,instructions,secondsNear} from './intents'
import {opticHint,withoutOptics} from './optic-command'
import {optical} from '../core/optics'
import {audioPatch,titlePatch,visualPatch,transitionsFor} from './style'
export {parseGoal,labels} from './intents'
import {pureScenePass,splitDetected} from './scenes'
import {steadyRequest,stabilize} from './steady'
import {gesture} from './gesture'
import {spaceHint,wantsSpatial} from '../core/space-intent'
import {routeEdit,spatialInstructions} from './space'
import {trimRequest} from './precision'
import {arrangeRequest} from './place'
export function selectTimeline(s:Sequence,goal:JobSpec){
  const selected=new Set(goal.selected)
  const num=/第\s*(\d+)\s*(段|个镜头|个片段|镜头)/.exec(instructions(goal.prompt))
  const candidates=s.tracks.filter(t=>!t.locked).flatMap(t=>t.clips.filter(c=>!c.locked))
  if(num){
    const main=s.tracks.slice().reverse().find(t=>t.type==='video'&&!t.locked&&t.clips.length)
    const c=main?.clips[Number(num[1])-1];if(c&&!c.locked)return [c]
    throw Error('指定的镜头不存在或已锁定')
  }
  if(selected.size)return candidates.filter(c=>selected.has(c.id))
  if(goal.range)return candidates.filter(c=>c.start<goal.range![1]&&end(c)>goal.range![0])
  if(/全部|全片|所有|整条/.test(instructions(goal.prompt)))return candidates.filter(c=>c.type!=='text')
  return candidates.filter(c=>c.start<=(goal.frame||0)&&end(c)>(goal.frame||0)&&c.type!=='text').slice(0,1)
}
export async function planEdit(p:Project,goal:JobSpec,client?:Client,prepareTime?:TimePlan,job?:Job,soundPicks?:Set<string>):Promise<{s:Sequence;notes:string[];picked:Set<string>}>{
  const parsed='paired' in goal&&'protect' in goal?goal as ReturnType<typeof parseGoal>:parseGoal(goal,active(p)),protect=parsed.protect
  const spatialText=instructions(goal.prompt)
  if(spaceHint(spatialText)||wantsSpatial(spatialText)){
    if(protect)throw Error('指令同时要求保护原声和修改空间声像。请保留其中一个要求。')
    const other=goal.prompt.split(/[，。,;；\n]|然后/).filter(x=>{
      const v=instructions(x)
      return !spaceHint(v)&&!wantsSpatial(v)&&/(静音|增益|音量|分贝|降低|压低|缩放|放大|缩小|剪掉|移除|删除|倒放|降噪|转场|变速|调色|色温|加上|添加|改为|移动|避让|压缩|模糊|防抖|清除|旋转|频谱修音|声部分轨)/.test(v)
    }).join('，')
    if(!other)return routeEdit(p,active(p),parsed)
    const base=await planEdit(p,{...parsed,prompt:other},client,prepareTime,job,soundPicks)
    const lanes=spatialInstructions(p,base.s,parsed,base.notes,!spaceHint(spatialText))
    if(spaceHint(spatialText)&&!lanes.size)throw Error('没有找到指令要求的环绕声轨道')
    for(const t of lanes.keys())for(const c of t.clips)base.picked.add(c.id)
    return base
  }
  const arranged=arrangeRequest(p,parsed)
  if(arranged)return arranged
  const multi=await applySteps(p,parsed,(spec,s,chosen)=>oneEdit(p,spec,client,prepareTime,s,chosen,job,soundPicks))
  if(multi)return multi
  return oneEdit(p,parsed,client,prepareTime,undefined,undefined,job,soundPicks)
}
async function oneEdit(p:Project,parsed:ReturnType<typeof parseGoal>,client?:Client,prepareTime?:TimePlan,candidate?:Sequence,targets?:Clip[],job?:Job,soundPicks?:Set<string>){
  const source=active(p),goal=parsed,protect=parsed.protect
  const s=candidate||seqClone(source,'修订 '+(p.revision+1)),notes:string[]=[]
  const old=source.tracks.flatMap(t=>t.clips),next=s.tracks.flatMap(t=>t.clips)
  const match=new Map(old.map((c,i)=>[c.id,next[i]]))
  const selected=targets||selectTimeline(source,goal).map(c=>match.get(c.id)!)
  const picked=new Set(selected.map(c=>c.id)),fullText=instructions(goal.prompt),text=withoutOptics(fullText),frame=goal.frame??0
  const lens=opticHint(fullText)?fullText:undefined
  if(soundPicks&&/频谱修音|声部分轨/.test(text))picked.forEach(id=>soundPicks.add(id))
  const ops:Op[]=[],patch:Record<string,any>={}
  if(pureScenePass(text))return splitDetected(p,s,selected,parsed,notes,job)
  if(wantsSignal(goal.prompt)){
    const controlled=await reactMotion(p,s,parsed,selected,notes,job)
    validate(audition(p,s));return {s,notes,picked:controlled}
  }
  if(wantsControl(text)){
    const controlled=directControl(p,s,parsed,selected,notes)
    validate(audition(p,s));return {s,notes,picked:controlled}
  }
  if(wantsRig(text)){
    const controlled=directRig(p,s,parsed,selected,notes)
    validate(audition(p,s));return {s,notes,picked:controlled}
  }
  const regionTask=objectTask(goal.prompt)
  if(!regionTask&&/遮罩/.test(text)){
    const targets=s.tracks.filter(t=>t.type==='video'&&t.clips.some(x=>picked.has(x.id)))
    if(targets.length!==1)throw Error('请选择一条画面轨上的片段作为遮罩目标。')
    const track=targets[0],i=s.tracks.indexOf(track)
    if(/关闭|移除|取消|删除|解除|去掉/.test(text)){
      if(!track.matte)throw Error('该轨道尚无轨道遮罩')
      delete track.matte
      notes.push('解除遮罩，保留来源轨道。')
    }else{
      const space=s.tracks.filter(t=>t!==track&&t.type!=='audio'&&!t.matte&&t.clips.length&&!t.clips.some(c=>c.adjustment))
      const source=/文字轨|标题轨|字幕轨/.test(text)?space.find(t=>t.type==='text'):/下方|下面|下轨/.test(text)?space.find(t=>s.tracks.indexOf(t)>i):space.findLast(t=>s.tracks.indexOf(t)<i)
      if(!source)throw Error('附近没有可使用的遮罩来源，请先添加文字、图形或视频轨道。')
      track.matte={source:source.id,mode:/亮度|灰度/.test(text)?(/反向|反相|反转/.test(text)?'lumaInv':'luma'):(/反向|反相|反转/.test(text)?'alphaInv':'alpha')}
      if(!source.locked&&!/显示来源|保留来源画面/.test(text))source.hidden=true
      notes.push('使用「'+source.name+'」作为「'+track.name+'」整轨的遮罩。')
    }
    validate(audition(p,s));return {s,notes,picked}
  }
  if(/调整层|调节层/.test(text)&&!/删除|移除|去掉|取消|删掉/.test(text)&&(!selected.some(x=>x.adjustment)||/新建|建立|创建|再加/.test(text))){
    const full=/全片|全部|所有|整条/.test(text)
    const range=adjustBounds(full?{...s,in:undefined,out:undefined}:s,full||!goal.selected?.length&&!/第\s*\d/.test(text)?[]:selected.filter(x=>x.type==='video'))
    const layer=insertAdjustment(s,range.start,range.len)
    Object.assign(layer,visualPatch(layer,text,s.fps,lens))
    if(layer.optics?.length)notes.push('镜头特效 · '+layer.optics.map(x=>optical[x.kind].label).join('、'))
    const opacity=text.match(/(?:不透明度|透明度)(?:为|设为|调至|到|：|:|\s)*(\d+)/)?.[1]
    if(opacity)layer.opacity=clamp(+opacity/100,0,1)
    notes.push('建立一条 '+stepSec(layer.len/s.fps)+' 秒的调整层，画面素材的原始属性保留。')
    validate(audition(p,s))
    return {s,notes,picked:new Set([layer.id])}
  }
  if(/(?:删除|去掉|移除|删掉)(?:选中的?)?(?:调整层|调节层)/.test(text)){
    const found=selected.filter(x=>x.adjustment)
    if(!found.length)throw Error('选区中没有可移除的调整层。')
    const draft=apply(audition(p,s),[{op:'delete',ids:found.map(x=>x.id)}],'剪辑助手','移除调整层').p
    return {s:active(draft),notes:['已移除 '+found.length+' 个调整层。'],picked:new Set<string>()}
  }
  const precision=trimRequest(audition(p,s),parsed,text,selected,notes,picked)
  const trim=precision||eraseOps(s,parsed,selected,notes),titles=eraseTitles(s,parsed,selected,notes)
  const clips=selected.filter(c=>!titles?.includes(c.id)&&!trim?.some(op=>op.op==='delete'&&op.ids.includes(c.id)))
  const ids=clips.map(c=>c.id)
  if(titles)ops.push({op:'delete',ids:titles})
  const warp=warpRequest(text),speed=/变速|倍速|快放|慢放|加速|减速/.test(text)&&!warp
  if(warp&&!clips.length)throw Error('请选择片段，或将播放头移到需要变速的视频或音频上')
  if((warp||speed)&&protect&&clips.some(c=>c.type==='video'&&!c.muted&&mediaBy(p,c.asset)?.audio)){
    ops.push({op:'keepAudio',ids});notes.push('画面单独变速，保留独立原声轨道的时长、入点和混音。')
  }
  const [w,h]=ratioSizes[parsed.ratio]||[s.w,s.h]
  if(w!==s.w||h!==s.h||parsed.paired||goal.ratio&&/画幅|横屏|竖屏|竖版|横版/.test(text))ops.push({op:'sequence',patch:{w,h}})
  const title=/(?:标题|文字|加一行字|片名)(?:为|是|叫|内容|[:：]|\s)*[“「"'‘]([^”」"'’]+)[」”"'’]/.exec(goal.prompt)?.[1]||/(?:标题|文字|加一行字|片名)(?:为|是|叫|内容|[:：]|\s)+([^，。；\n]+)/.exec(goal.prompt)?.[1]
  if(title&&!titles&&/标题|文字|片名|加一行字/.test(text)){
    const len=Math.round(Math.max(.2,secondsNear(text,/标题|片名/,goal.target||3))*s.fps)
    ops.push({op:'newTrack',type:'text',name:'文字'}, {op:'text',start:frame,track:'$last',len,text:title,patch:titlePatch(text,len,s.fps)})
  }
  const spokenText=cleanPrompt(regionTask?.treatment?withoutSubjectStyle(text):text)
  const animated=new Map<string,Set<string>>()
  const styled=new Map<string,Partial<Clip>>()
  if(ids.length){
    if(steadyRequest.test(spokenText)){
      await stabilize(p,s,clips,spokenText,notes,job)
      for(const c of clips)if(c.type==='video')ops.push({op:'set',id:c.id,patch:{steady:c.steady}})
    }
    const num=(re:RegExp,def:number)=>Number(text.match(re)?.[1]??def)
    for(const c of clips){
      const style={...visualPatch(c,spokenText,s.fps,lens),...(mediaBy(p,c.asset)?.audio?audioPatch(c,spokenText,protect):{})}
      const path=gesture(c,spokenText,w,h,s.fps,!!mediaBy(p,c.asset)?.audio&&!protect&&!c.freeze)
      if(path){
        style.keys=path.keys
        animated.set(c.id,path.used)
        if(animated.size<=4)notes.push('「'+c.name+'」已写入独立关键帧，'+path.detail+'。')
      }
      if(style.roto?.length&&followingMask(spokenText))await trackFromPrompt(p,s,c,style,spokenText,goal,notes,job||new Job('roto','轮廓跟踪',()=>{}))
      if(Object.keys(style).length){styled.set(c.id,style);ops.push({op:'set',id:c.id,patch:style})}
    }
    if(lens){
       const touched=[...styled.values()].filter(x=>x.optics)
       if(touched.length){
         const stack=touched[0].optics!.map(x=>optical[x.kind].label+(x.off?'（旁路）':''))
         notes.push(touched.length+' 段镜头特效 · '+(stack.join('、')||'已清空')+'。可在合成工作区逐项调整。')
       }
    }
    ops.push(...transitionsFor(p,s,spokenText,notes,new Set(ids),protect))
    if(/翻转/.test(text))patch[/垂直|上下/.test(text)?'flipY':'flipX']=true
    if(/静帧|定格/.test(text)){
      const c=clips.find(c=>c.type==='video'&&c.start<=frame&&end(c)>frame)
      if(!c)throw Error('定格时请把播放头停在选中的视频片段内')
      ops.push({op:'freeze',id:c.id,frame,len:Math.max(1,Math.round((goal.target||2)*s.fps))})
    }
    if(/铺满|填满|填充画面|智能构图|智能裁切|跟随主体|主体居中|跟踪主体/.test(text))patch.fit='cover'
    if(/完整画面|适应画布/.test(text))patch.fit='contain'
    if(/放大|缩小|缩放(?!转场|淡化)/.test(text)&&!(steadyRequest.test(text)&&/(?:放大|缩放)(?:不超过|上限)|(?:最多|限制)(?:放大|缩放)/.test(text))&&!/缓慢放大|慢慢缩小/.test(text)){
      const m=/(放大|缩小|缩放)(?:画面|到|为|至|\s)*([\d.]+)\s*(%|倍)?/.exec(text)
      const v=m?Number(m[2])/(m[3]==='%'||Number(m[2])>10?100:1):null
      const relative=m&&v!==null&&v<1&&m[3]==='%'&&!/到|为|至|缩放/.test(m[0])
      patch.scale=clamp(relative?1+(m[1]==='缩小'?-v:v):v??(/缩小/.test(text)?.85:1.15),.02,12)
    }
    if(/透明度/.test(text))patch.opacity=clamp(num(/透明度\D*([\d.]+)/,80)/100,0,1)
    if(/(?<!风车|不处理|不做|不要|忽略)旋转(?!入场)/.test(text))patch.rotation=num(/旋转[到为至 ]*(-?[\d.]+)/,90)
    if(!protect&&(/音量|分贝|dB/i.test(spokenText))&&!/LUFS/i.test(spokenText)){
      const v=num(/([+-]?\d+(?:\.\d+)?)\s*(?:分贝|dB)/i,6)
      patch.db=clamp(/降低|调低|减小|小点|压低/.test(text)?-Math.abs(v):v,-60,18)
    }
    if(/淡入|淡出/.test(text)){
      for(const c of clips){
        const frames=(re:RegExp)=>clamp(Math.round(secondsNear(text,re,.45)*s.fps),1,c.len)
        ops.push({op:'set',id:c.id,patch:{...(/淡入/.test(text)?{fadeIn:frames(/淡入/),inFx:'fade'}:{}),...(/淡出/.test(text)?{fadeOut:frames(/淡出/),outFx:'fade'}:{}),...(protect?{audioIn:c.audioIn??c.fadeIn,audioOut:c.audioOut??c.fadeOut}:{})}})
      }
    }
    const jl=/([JL])\s*[切剪]|提前入声|声音提前|声音延后|原声提前|原声延后/i.exec(text)
    if(jl&&!protect){
      const style=jl[1]?.toUpperCase()||(/延后/.test(jl[0])?'L':'J')
      const n=Math.max(1,Math.round(secondsNear(text,/([JL])\s*[切剪]|提前入声|声音提前|声音延后|原声提前|原声延后/i,goal.target||.3)*s.fps))
      ops.push({op:'audioCut',ids,style,frames:n})
    }
    if(warp&&(trim||/定格|切一刀|分割/.test(text)))throw Error('请先完成裁切和定格，再对所需片段执行倒放或曲线变速')
    if(/分割|切一刀/.test(text))ops.push({op:'split',ids,frame})
    if(!jl&&/分离音频|分开声音|音频分离/.test(text))ops.push({op:'extract',ids})
    if(Object.keys(patch).length)for(const c of clips){
      const values={...patch}
      for(const name of animated.get(c.id)||[])delete values[name]
      if(values.db!=null){
        if(!mediaBy(p,c.asset)?.audio||c.freeze)delete values.db
        else if(/降低|调低|减小|小点|压低|增加|调高|提高|加大/.test(text)&&!/(?:音量|调低|调高|降低|提高)(?:设置|调整)?(?:到|为|至)/.test(text))values.db=clamp(c.db+values.db,-60,18)
      }
      const keys=styled.get(c.id)?.keys||c.keys
      if(keys.length&&['scale','opacity','db','rotation'].some(k=>values[k]!=null)){
        values.keys=keys.map(k=>{
         const next={...k}
         for(const name of ['scale','opacity','db','rotation'] as const)if(values[name]!=null){
          const raw=name==='scale'?k.scale*values.scale/c.scale:k[name]+values[name]-c[name]
          next[name]=clamp(raw,limits[name][0],limits[name][1])
          const handles=k.arcs?.scale
          if(name==='scale'&&handles&&handles!=='hold')next.arcs={...k.arcs,scale:[handles[0]*values.scale/c.scale,handles[1]*values.scale/c.scale]}
         }
         return next
        })
      }
      if(Object.keys(values).length)ops.push({op:'set',id:c.id,patch:values})
    }
  }
  const extract=regionTask||portraitRequest(text)
  if(warp||extract){
    if(!prepareTime)throw Error('请通过本机剪辑助手提交抠像或曲线变速')
    ops.push(...await prepareTime(clips,parsed,notes))
  }
  if(speed){
    const change=clips.filter(c=>!c.freeze&&c.type!=='text'&&(!protect||c.type!=='audio')&&mediaBy(p,c.asset)?.kind!=='image')
    assert(change.length,'变速需要未锁定的视频或音频片段')
    const value=Number(text.match(/([\d.]+)\s*倍/)?.[1]??(/慢放|减速/.test(text)?.5:1.5))
    ops.push({op:'speed',ids:change.map(c=>c.id),value,ripple:true})
  }
  if(trim)ops.push(...trim)
  if(/加标记|打标/.test(text))ops.push({op:'marker',frame,text:goal.prompt.slice(0,70)})
  if(faceIntent(text)){
     const base=audition(p,s)
     const take=ops.length?active(apply(base,ops,'剪辑助手','局部修改',!!warp||!!extract||speed||!!precision).p):s
     const items=take.tracks.filter(t=>!t.locked&&!t.hidden&&t.type==='video').flatMap(t=>t.clips.filter(c=>ids.includes(c.id)))
     await maskFaces(p,take,items,goal.prompt,notes,job)
     validate(audition(p,take))
     return {s:take,notes,picked}
  }
  if(!ops.length&&(text.includes('网格变形')||wantsRhythm(goal.prompt)||requestsMatch(goal.prompt)||soundPicks&&/频谱修音|声部分轨/.test(text)))return {s,notes,picked}
  if(!ops.length&&client&&!client.remote&&clips.length&&!protect&&text.trim()&&!/(?:删除|删掉|移除|清除|去掉|裁掉|剪掉|不|别|禁止|避免|请勿|无需)/.test(goal.prompt)){
    const known=['x','y','db','scale','brightness','contrast','saturation','hue','rotation','opacity','blur','fadeIn','fadeOut']
    const data=clips.slice(0,30).map((c,i)=>({n:i+1,type:c.type,frames:c.len,db:c.db,scale:c.scale,x:c.x,y:c.y}))
    const r=await think(client,`用户剪辑要求 ${text}。可修改的片段 ${JSON.stringify(data)}。工程帧率 ${s.fps}。按要求修改一个或多个数值属性。x、y 是中心位置 0 到 1，音量 db，缩放和色彩正常值为 1，淡入淡出按帧。可用字段 ${known.join(',')}。不能完成的操作不猜测，返回空数组。只回 {"reason":"一句话","changes":[{"n":1,"field":"scale","value":1.2}]}`,[],objectSchema({reason:{...str,maxLength:84},changes:{type:'array',maxItems:30,items:objectSchema({n:{type:'integer'},field:{type:'string',enum:known},value:{type:'number'}})}}))
    for(const change of (Array.isArray(r.changes)?r.changes:[]).slice(0,150)){
      const c=clips[change.n-1];if(c&&known.includes(change.field)&&Number.isFinite(change.value))ops.push({op:'set',id:c.id,patch:{[change.field]:change.value}})
    }
    if(typeof r.reason==='string')notes.push(r.reason.slice(0,120))
  }
  if(!ops.length)throw Error('未匹配到可安全执行的修改。请选中片段并说明操作，如「选中片段放大到 115%，淡入 0.4 秒」。')
  const temp=audition(p,s)
  const result=apply(temp,ops,'剪辑助手','局部修改',!!warp||!!extract||speed||!!precision)
  notes.push(`已在副本中应用 ${ops.length} 项修改，原时间线保留`)
  return {s:active(result.p),notes,picked}
}
export function pickPlan(shots:Shot[],goal:ReturnType<typeof parseGoal>,rank:number[],minSeconds:number,all=false){
  const explicitOrder=/按顺序|原顺序|素材顺序|按时间|依次/.test(goal.prompt)
  const uniq=new Set<number>()
  for(const i of rank)if(Number.isInteger(i)&&i>0&&i<=shots.length)uniq.add(i-1)
  const indices=[...uniq,...shots.map((_,i)=>i).filter(i=>!uniq.has(i))]
  if(explicitOrder)indices.sort((a,b)=>a-b)
  if(!rank.length&&!explicitOrder&&goal.mode!=='story'&&!all)indices.sort((a,b)=>shots[b].score-shots[a].score)
  const pool:Shot[]=[],deferred:Shot[]=[],seen=new Set<string>()
  for(const i of indices){
    const x=shots[i]
    if(!all&&!explicitOrder&&seen.has(x.sig)){deferred.push(x);continue}
    pool.push(x);seen.add(x.sig)
  }
  const result:Shot[]=[]
  let time=0
  const minClips=Math.max(1,Math.min(shots.length,Math.ceil(minSeconds/2.5),Math.max(uniq.size,Math.ceil(minSeconds/4))))
  for(const x of [...pool,...deferred]){
    if(time>=minSeconds&&minSeconds>0&&!all&&result.length>=minClips)break
    result.push(x);time+=x.end-x.start
  }
  return result
}
export function assemble(p:Project,goal:ReturnType<typeof parseGoal>,shots:Shot[],tr:Map<string,Transcript>,name:string,notes:string[],opts:{duration?:number;talk?:boolean;bed?:Asset;cover?:Coverage;layout?:{len:number;offset:number}[]}={}){
  const base=active(p),[w,h]=ratioSizes[goal.ratio]||[base.w,base.h]
  const s=sequence(name,w,h,base.fps),v=mainTrack(s,'video'),speech=mainTrack(s,'audio')
  const talk=opts.talk
  const full=shots.reduce((a,x)=>a+x.end-x.start,0)
  const target=opts.duration||goal.target||full
  const targetFrames=Math.max(1,Math.round(target*s.fps)),sources=new Map(p.media.map(a=>[a.id,a]))
  const counts=shots.map(sh=>Math.max(1,Math.round((sh.end-sh.start)*s.fps)))
  // Redistribute short shots' unspent frames among longer shots without touching original audio speed.
  let remaining=targetFrames
  const assigned=counts.map(()=>0)
  if(!talk&&!opts.layout){
    let pending=counts.map((_,i)=>i)
    for(let j=0;j<counts.length&&pending.length&&remaining>0;j++){
      const mean=Math.max(1,Math.floor(remaining/pending.length)),rest:number[]=[]
      for(const i of pending){const room=counts[i]-assigned[i],take=Math.min(room,mean,remaining)
        assigned[i]+=take;remaining-=take;if(room>take)rest.push(i)}
      pending=rest
    }
  }
  let cursor=0
  for(const [i,x] of shots.entries()){
    const a=sources.get(x.a)!
    let len=opts.layout?opts.layout[i].len:talk?counts[i]:assigned[i]
    if(talk&&goal.target>0&&cursor&&cursor+len>targetFrames+Math.round(s.fps*.12))break
    if(!len)continue
    const offset=opts.layout?opts.layout[i].offset:a.kind==='image'?0:talk?x.start:clamp(x.point-len/s.fps*.5,x.start,Math.max(x.start,x.end-len/s.fps))
    if(a.kind!=='image')len=Math.min(len,Math.round((a.duration-offset)*s.fps))
    if(len<1)continue
    const item=makeClip(a,cursor,s.fps,{offset,len,fit:goal.ratio&&a.w&&Math.abs(a.w/a.h-w/h)>.12?'cover':'contain',note:x.line?.slice(0,220)||undefined})
    if(talk&&!goal.protect){item.audioIn=item.audioOut=Math.min(1,Math.floor(len/3));item.inFx=item.outFx='none'}
    ;(a.kind==='audio'?speech:v).clips.push(item)
    cursor+=len
  }
  if(opts.cover){
    const {rows,audio,marks}=opts.cover
    v.clips=rows.map(r=>{
      const c=r.clip,a=sources.get(c.asset!)!
      if(goal.ratio&&a.w&&Math.abs(a.w/a.h-w/h)>.12)c.fit='cover'
      return c
    })
    speech.clips=audio
    if(audio.length)speech.name='旁白'
    s.marks.push(...marks)
    cursor=rows.length?end(rows.at(-1)!.clip):0
  }
  if(!cursor)throw Error('所选素材长度不足，请检查镜头或更换素材')
  if(opts.bed&&cursor){
    const a=opts.bed,t=s.tracks.filter(t=>t.type==='audio').at(-1)!
    const len=Math.min(cursor,Math.max(1,Math.round(a.duration*s.fps)))
    t.clips.push(makeClip(a,0,s.fps,{len,db:-16,fadeIn:Math.min(len,8),fadeOut:Math.min(len,20)}))
  }
  if(goal.captions&&tr.size){
    const cap=createCaptions(s,tr,opts.cover?.audio.map(a=>a.id))
    if(cap.clips.length)s.tracks[0]=cap
    else notes.push('没有检测到可用对白，未生成字幕')
  }
  const title=/(?:标题|片名)(?:为|是|叫|[:：])?\s*[“「"]([^”」"]+)[”」"]/.exec(goal.prompt)?.[1]
  if(title&&/标题|文字|片名|加一行字/.test(instructions(goal.prompt))){const tx=track('text','片名'),len=clamp(Math.round(secondsNear(instructions(goal.prompt),/标题|片名/,3)*s.fps),1,cursor);tx.clips.push(makeClip(undefined,0,s.fps,{text:title,len,y:.25,...titlePatch(goal.prompt,len,s.fps)}));s.tracks.unshift(tx)}
  if(goal.target>0&&Math.abs(cursor-goal.target*s.fps)>2)notes.push(`${name} 实际画面 ${stepSec(cursor/s.fps)} 秒，目标 ${goal.target} 秒。已保留整句或用尽可选画面`)
  return s
}
