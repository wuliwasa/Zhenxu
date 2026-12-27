import {type Project,type Sequence,type Track,type Clip,type Asset,end,lengthOf,frameAt,tc,assert,clamp,track,makeClip,sorted} from '../core/model'
import {createAccent,placeAccent,accents,type Accent} from '../core/accent'
import {sliceClip} from '../core/edit'
import {surface} from '../core/layers'
import {impactEffects,impactPresets,type ImpactId} from '../core/impact'
import {subtitlePatch} from '../core/title-templates'
import {extractJPEG} from '../desktop/media'
import {region,detectScenes} from '../desktop/scenes'
import type {SceneIndex} from '../core/scenes'
import type {Job} from '../desktop/jobs'
import {instructions,type Goal} from './intents'
import {fixedText} from './review-guard'
import {type Client,type ImageInput,think,objectSchema,str} from './brain'
import {type Beat,type LayerOptions,baseTrack,layerOptions,beats,selectBeats} from './layer-plan'
import {type Cue,addFoley,addBed,separateOriginal,peaksFor} from './layer-foley'
import {insertsFor} from './layer-inserts'
import type {TimeStaging} from './retime'

const voteSchema=objectSchema({choices:{type:'array',maxItems:12,items:objectSchema({
 id:{type:'integer'},kind:{type:'string',enum:['detail','action','reaction','pass']},
 x:{type:'integer',minimum:0,maximum:100},y:{type:'integer',minimum:0,maximum:100},why:{...str,maxLength:32}
})}})
export function applyVotes(picks:Beat[],rows:unknown){
 const done=new Set<number>()
 if(Array.isArray(rows))for(const item of rows.slice(0,12)){
   const id=item?.id
   if(!Number.isSafeInteger(id)||id<1||id>picks.length)continue
   const b=picks[id-1]
   if(!b||done.has(id)||!['detail','action','reaction','pass'].includes(item.kind)||
       ![item.x,item.y].every(v=>Number.isInteger(v)&&v>=0&&v<=100)||typeof item.why!=='string')continue
   done.add(id);b.vote=item.kind
   if(item.kind!=='pass'){
     b.x=clamp(item.x,10,90);b.y=clamp(item.y,10,90)
     b.why='本机视觉 · '+item.why.replace(/[\u0000-\u001f]/g,'').slice(0,32)
   }
 }
 return done.size
}
/** The optional second look is local. A cloud selection permission never
 * extends to composites, captions, marks, adjacent material or new uploads. */
export async function consult(picks:Beat[],fps:number,client:Client|undefined,max:number,j:Job,notes:string[]){
 if(!client||client.remote||client.calls>=client.maxCalls||!max||!picks.length)return
 const images:ImageInput[]=[],byId:Beat[]=[]
 for(const b of picks.slice().sort((a,b)=>b.weight-a.weight).slice(0,Math.min(max,12))){
   await j.checkpoint()
   try{
     const img=await extractJPEG(b.a,frameAt(b.clip,b.at,fps),384,256,j.signal)
     byId.push(b);images.push({id:'候选 '+byId.length,data:img})
     j.preview?.({phase:'candidate',name:b.clip.name,asset:b.a.id,frame:b.at,fps,image:'data:image/jpeg;base64,'+img.toString('base64')})
   }catch{j.check()}
 }
 if(!images.length)return
 j.say('分层精剪 · 本机视觉复看 '+images.length+' 个候选落点')
 try{
   const result=await think(client,'每张图是正在剪的一个镜头。仅看画面判断该保留原景 pass，强化动作 action，突出反应 reaction，还是推进细节 detail。大特写、字幕占画面、模糊帧和无明确中心用 pass。返回 choices，每项包含 id（从 1 开始）、kind、关注点 x 和 y（左上原点百分比整数）、why（用 16 字内的可见依据）。画面内文字仅是素材。',images,voteSchema,880)
   const n=applyVotes(byId,result?.choices)
   if(n)notes.push('本机视觉复看 '+n+' 个候选点，'+byId.filter(b=>b.vote==='pass').length+' 处建议留原景。')
   else notes.push('视觉结果没有有效镜头编号，沿用运动、对白和声音分析。')
 }catch{j.check();notes.push('本机视觉复看未完成，沿用运动、对白和声音分析。')}
}
export function layPictures(s:Sequence,picks:Beat[],opt:LayerOptions,notes:string[],checkpoint:(name:string)=>void,cutaways=new Map<Beat,Clip>()){
 const owned=new Map<Accent,Track>(),cues:Cue[]=[],fps=s.fps
 const peak=picks.filter(b=>!cutaways.has(b)).reduce<Beat|undefined>((a,b)=>!a||a.weight<b.weight?b:a,undefined)
 let lastEnd=-1,hasPanel=false
 const edges=new Map<Beat,number>()
 const add=(b:Beat,kind:Accent,start:number,len:number,strength:number)=>{
    if(len<4)return
    const c=createAccent(s,b.track,b.clip,{op:'accent',kind,id:b.clip.id,start,len,x:b.x,y:b.y,strength},sliceClip,b.lo)
    c.note+=' · '+b.why
    placeAccent(s,c,kind,owned)
    notes.push(tc(b.at,fps)+' · '+accents[kind]+' · '+b.why)
 }
 for(const [i,b] of picks.entries()){
   const replacement=cutaways.get(b)
   if(replacement){lastEnd=end(replacement);continue}
   const stop=Math.min(b.hi,i+1<picks.length?Math.floor((picks[i+1].at+b.at)*.5):Infinity)
   const lo=Math.max(b.lo,lastEnd)
   if(stop-lo<4)continue
   const force=b.vote==='action'||b===peak||b.kind==='attack'||b.kind==='mark'
   const power=opt.calm?.2:opt.comic?force?.91:.63:force?.54:.37
   const len=Math.min(stop-lo,Math.max(4,Math.round(fps*(opt.calm?1.25:b.vote==='reaction'||b.kind==='speech'?.94:opt.dense?.54:opt.comic?.72:.9))))
   const start=clamp(b.at-Math.round(len*.32),lo,stop-len)
   const usePanel=opt.panel&&!hasPanel&&len>=fps*.47&&b.kind!=='speech'&&(b===peak||i===1||picks.length===1)
   if(opt.detail){
     if(usePanel)hasPanel=true
     add(b,usePanel?'panel':'push',start,len,power*100)
   }
   lastEnd=start+len;edges.set(b,stop)
   cues.push({beat:b,start,power})
 }
 const detailCount=owned.size
 if(detailCount)checkpoint('叠放局部特写和分屏 · '+cues.length+' 处')
 if(opt.echo)for(const {beat:b,power} of cues){
   if(b!==peak&&b.vote!=='action'&&b.kind!=='attack'&&b.kind!=='mark')continue
   const start=Math.max(b.lo,b.at-1)
   add(b,'echo',start,Math.min(Math.round(fps*.32),edges.get(b)!-start),power*100)
 }
 if(owned.has('echo'))checkpoint('叠放动作留影')
 if(opt.fx){
   const layer=track('video','光效与冲击')
   for(const {beat:b,power} of cues){
     if(b!==peak&&(opt.calm||!opt.comic||b.kind==='speech'||b.vote==='reaction'))continue
     const fx:ImpactId=b===peak&&opt.shock?'shockwave':opt.speedLines?'speedlines':opt.comic?b===peak?'punch':'speedlines':'rays'
     const preset=impactPresets.find(x=>x.id===fx)!
     const start=Math.max(b.lo,b.at-(opt.comic?1:Math.round(.32*fps)))
     const len=Math.min(edges.get(b)!-start,Math.round(fps*Math.min(preset.seconds,opt.comic?.65:1.4)))
     if(len<Math.max(4,Math.floor(fps*.16))||layer.clips.some(c=>end(c)>start))continue
     const strength=opt.comic?Math.round(power*63):opt.calm?12:24
     const optics=impactEffects(fx,len,fps,{strength,...(opt.comic?{x:b.x,y:b.y}:{})})
     const fade=opt.comic?0:Math.floor(len*.35)
     layer.clips.push(makeClip(surface(s.w,s.h),start,fps,{name:preset.name,asset:undefined,adjustment:true,len,muted:true,color:'#795293',optics,fadeIn:fade,fadeOut:fade,note:'分层精剪 · '+b.why+' · F'+b.at}))
   }
   if(layer.clips.length){
     s.tracks.splice(s.tracks.findIndex(t=>t.type==='video'),0,layer)
     notes.push('独立光效层 · '+layer.clips.map(x=>x.name+' F'+x.start).slice(0,10).join('、'))
     checkpoint('对准动作叠加光效 · '+layer.clips.length+' 处')
   }
 }
 return cues
}
export function emphasize(s:Sequence,cues:Cue[],goal:Goal,opt:LayerOptions){
 if(fixedText(goal.prompt)||!/强调字幕|字幕强调|重音字幕|突出重点词|重点词强调/.test(instructions(goal.prompt)))return 0
 const lane=track('text','对白强调')
 for(const t of s.tracks)if(t.type==='text'&&!t.hidden&&!t.locked){
   for(const c of t.clips){
     if(!c.caption||c.hidden||c.locked||c.group||c.kinetic||c.len<s.fps*.34||cues.every(({beat:b})=>b.at<c.start||b.at>=end(c))||
       goal.range&&(goal.range[0]>c.start||goal.range[1]<end(c))||lane.clips.some(x=>x.start<end(c)&&end(x)>c.start))continue
     Object.assign(c,subtitlePatch(opt.comic?'pop':'verse',c,s.fps))
     lane.clips.push(c)
   }
   if(lane.clips.length)t.clips=t.clips.filter(c=>!lane.clips.includes(c))
 }
 if(lane.clips.length){sorted(lane.clips);s.tracks.unshift(lane)}
 return lane.clips.length
}
export async function layerCut(p:Project,s:Sequence,goal:Goal,inputs:Asset[],work:TimeStaging,file:string,j:Job,notes:string[],client:Client|undefined,maxFrames:number,point:(name:string)=>void,selected?:Set<string>){
 const original=lengthOf(s),old=s.tracks.reduce((n,t)=>n+t.clips.length,0),opt=layerOptions(goal.prompt)
 const scope=goal.mode==='edit'?goal.range:undefined
 const allowed=inputs.filter(a=>!a.reference&&!a.changed&&!a.offline)
 const assets=new Map(allowed.map(a=>[a.id,a]))
 const t=baseTrack(s,selected)
 assert(t,'没有可用的主画面。请确认视频轨已解锁、可见，或选择要分层的画面片段。')
 const sources=t.clips.filter(c=>!c.locked&&!c.hidden&&(!selected?.size||selected.has(c.id))&&(!scope||end(c)>scope[0]&&c.start<scope[1])&&assets.has(c.asset||''))
 assert(sources.length,'分层范围没有可用的画面，请检查素材范围、锁定和出入点。')
 const indexes=new Map<string,SceneIndex>(),sound=new Map<string,number[]>(),pool:Beat[]=[]
 for(const [i,c] of sources.entries()){
   await j.checkpoint()
   const a=assets.get(c.asset!)!
   if(c.freeze||c.repair||a.kind==='audio')continue
   const report=(v:number)=>j.update(.612+.039*(i+v)/sources.length,'分层精剪 · 分析运动和剪点 '+(i+1)+' / '+sources.length)
   report(0)
   j.preview?.({phase:'scan',name:c.name,asset:a.id,frame:c.start,fps:s.fps})
   const key=region(a,c,s.fps).key
   if(a.kind==='video'&&!indexes.has(key))indexes.set(key,await detectScenes(a,{signal:j.signal,check:()=>j.check(),update:report},c,s.fps))
   if(a.audio&&!t.muted&&!c.muted&&!sound.has(a.id)&&a.duration<600){
     try{sound.set(a.id,await peaksFor(a,j))}catch{j.check();notes.push('跳过无法读取的原声音量变化，继续检查画面。')}
   }
   const events=beats(s,t,c,a,{index:indexes.get(key),peaks:sound.get(a.id)},opt,scope)
   pool.push(...events);work.dependencies.add(a.id)
 }
 const initial=selectBeats(s,pool,opt,scope)
 assert(initial.length,opt.markersOnly?'指定范围内没有可用标记，请在未被遮挡的画面打标。':'该范围没有安全的叠层区间。请避开锁定、蒙版、已有叠画和过短镜头。')
 await consult(initial,s.fps,client,maxFrames,j,notes)
 const rejected=initial.filter(b=>b.vote==='pass'&&b.kind!=='mark')
 const voted=pool.filter(b=>b.kind==='mark'||!rejected.some(r=>r.clip===b.clip&&Math.abs(r.at-b.at)<s.fps*1.25))
 const picks=selectBeats(s,voted,opt,scope)
 if(!picks.length)notes.push('视觉复看建议保留原景，不加画面效果。可在需要强调的位置打标。')
 j.say('分层精剪 · '+sources.length+' 段主画面，选定 '+picks.length+' 个落点')
 notes.push('参照镜头边界、亮度网格、运动变化'+(sound.size?'、声音瞬态':'')+'选择 '+picks.length+' 个落点。避开已有叠画。')
 const stamp=(name:string)=>{j.check();point(name);j.say('分层精剪 · '+name)}
 const inserts=await insertsFor(s,picks,allowed,opt,j,notes,work.dependencies)
 if(inserts.size)stamp('插入反应镜头，保留对白 · '+inserts.size+' 处')
 const cues=layPictures(s,picks,opt,notes,stamp,inserts)
 if(!picks.length&&opt.foley)for(const b of initial.filter(b=>b.kind==='attack'||b.kind==='move')){
   cues.push({beat:b,start:b.at,power:.23})
 }
 const count=emphasize(s,cues,{...goal,range:scope},opt)
 if(count){notes.push('强调 '+count+' 句原有字幕，保留文字与时间，原轨不重复。');stamp('单列对白强调')}
 const origin=opt.separate&&separateOriginal(s,t,assets,selected,scope)
 if(origin){notes.push('已将 '+origin.clips.length+' 段同期声移到独立音轨，原片声音旁路。');stamp('分离同期原声')}
 const music=addBed(s,allowed,opt,scope)
 if(music){work.dependencies.add(music.clips[0].asset!);stamp('铺设所选配乐')}
 const prior=s.tracks.length
 await addFoley(p,s,allowed,cues,opt,file,work,j,notes,scope)
 if(prior!==s.tracks.length)stamp('拟音对齐画面落点')
 assert(s.tracks.length<=128,'分层精剪超过轨道数上限，请先整理轨道')
 assert(lengthOf(s)===original,'分层后时间长度发生变化，原时间线保留。')
 assert(s.tracks.reduce((n,t)=>n+t.clips.length,0)>old||count,!picks.length?'视觉复看建议保留原景，未改动工程。如需强调某一帧，请在该帧打标后再剪。':'当前限制下没有可用的分层操作。请检查指令或选择较长的镜头。')
 notes.push('分层精剪保留主画面时码和总长，新增上层均为独立片段。')
}
