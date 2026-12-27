import {matchFont} from '../core/fonts'
import {type Project,type Asset,type Sequence,type Clip,active,makeClip,mediaBy,lengthOf,assert,tc,clamp,end,track,seqClone} from '../core/model'
import {preset,type Preset} from '../core/stage-presets'
import {validStage,stageDimensions} from '../core/stage'
import {type Projects} from '../desktop/projects'
import {type Job} from '../desktop/jobs'
import {buildVisual} from '../desktop/stage'
import type {TimeStaging} from './retime'
import {instructions,numeric,type Goal} from './intents'
import {identify,type Target} from './scopes'
import {artNames} from './art-command'
type Decoration={text:string;kinds:Preset[];target?:Target;copy?:string}
type Unit={start:number;len:number}
type Source={d:Decoration;area:Unit[];s:Sequence}
const modifier=/^(?:特效|动效|图形|粒子|雪花|雨滴|火花)?(?:的)?(?:强度|浓度|密度|不透明度|透明度|持续|时长|保留.{0,4}秒|数量|种子|颜色|色彩|大小|随机种子|延续|改为#[0-9a-f]|设为#[0-9a-f]|[红蓝黄白绿紫粉橙金银青]色)/i
const addtn=/^(?:然后|再|并且|同时)?(?:导出|输出|交付|出片|保留原声|原声不动|声音不变|音轨不动|保持原声|横竖|横版|竖版|横屏|竖屏|审片|自动复审|自审|复查|全片|成片|检查|请|谢谢|选中的?片段|本地执行|交片)(?:[^，,。；\n]*)$/
export function collectArt(raw:string,fps:number){
 const safe:string[]=[]
 const keep=(x:string)=>x.replace(/〔(\d+)〕/g,(_,k)=>safe[+k]||'')
 const parts=raw.replace(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g,q=>'〔'+(safe.push(q)-1)+'〕').split(/[，,。！；;\n]+|(?:然后|并且|接着)(?=.{0,4}(?:第|结尾|片尾|片头|开场|加|叠))/)
 const art:Decoration[]=[],rest:string[]=[]
 let pending:Decoration|undefined
 for(const t of parts){
   const pos=instructions(keep(t)).trim().replace(/\s+/g,'')
   if(!pos){if(t.trim())rest.push(keep(t));pending=undefined;continue}
   const kinds=artNames(pos)
   if(kinds.length){
     // A sentence can contain a film duration as well as an independent effect duration.
     const prefix=/^((?:.*?)(?:剪成|剪出|剪一|混剪|成片|制作|做成)(?:.*?)(?:\d+(?:\.\d+)?秒(?:的)?(?:短片|视频|片子|剧情|混剪|口播|成片)?|混剪|口播|短片|成片))(?=在?片尾|在?开头|片头|加上|叠加)/.exec(pos)
     const text=prefix?pos.slice(prefix[1].length):pos
     if(prefix)rest.push(prefix[1])
     const target=identify(text,fps,true)?.target
     const copy=keep(t).match(/[“「『"‘']([^”」』"’'\n]+)[”」』"’']/)?.[1]?.trim()
     pending={text,kinds,target,copy};art.push(pending)
     continue
   }
   if(pending&&/^(?:文字|标题|字幕|文案|内容|写上|写为|字样|写成|显示|改为|用字)/.test(pos)&&pending.kinds.some(x=>x==='bend'||x==='roundText'||x==='ribbon')){
     const copy=keep(t).match(/[“「『"‘']([^”」』"’'\n]+)[”」』"’']/)?.[1]?.trim()
     if(copy){pending.copy=copy;continue}
   }
   if(pending&&(modifier.test(pos)||!!matchFont(pos)&&pending.copy&&/^(?:用|字体|字形|采用)/.test(pos))){pending.text+='，'+pos;continue}
   pending=undefined
   if(t.trim())rest.push(keep(t))
 }
 assert(art.length<=16,'一次可指定 16 处动态图形，请减少动效组数')
 const clean=rest.join('，')
 const other=rest.some(t=>{
    const pos=instructions(t).trim()
    return !!pos&&!addtn.test(pos)&&!/^(?:不|别)/.test(pos)||/旋转|调色|静音|分割|切一刀|裁切|淡入|淡出|调整层|音量|抠[像图]|蒙版|特效|音效|转场|放大|缩小|删除|倒放|变速|饱和度|变亮|标题|写上|字幕|锐化|暗角|模糊/.test(pos)
 })
 return {art,clean,other}
}
export function artOnly(p:Project,goal:Goal){
 const source=active(p),s=seqClone(source,'图形修订 '+(p.revision+1))
 const selected=new Set(goal.selected)
 const picked=new Set(s.tracks.flatMap((t,i)=>t.clips.filter((c,j)=>selected.has(source.tracks[i].clips[j].id)).map(c=>c.id)))
 return {s,picked,notes:[] as string[]}
}
export function moments(p:Project,s:Sequence,d:Decoration,goal:Goal,picked?:Set<string>){
 const n=lengthOf(s),fps=s.fps
 const {target:t,text}=d
 const tail=/片尾|最后|结尾|末尾|片末|收尾/.test(text)&&!/最后(?:\d+|一个)(?:个)?(?:片段|镜头)/.test(text)
 const head=/片头|开头|开场|开篇|最初|前\d+(?:\.\d+)?秒/.test(text)
 const full=/全片|整段视频|整个视频|全程|一直到结束|全部时间|整条|每一帧/.test(text)
 const count=/每个镜头|每段|每个片段|各个镜头|各加/.test(text)
 const short=text.replace(/(?:从|在)?(?:第)?\d+(?:\.\d+)?(?:秒钟?|帧)?(?:到|至|~|—|-)(?:第)?\d+(?:\.\d+)?(?:秒钟?|帧)/g,'').replace(/(?:第|在|从)\d+(?:\.\d+)?(?:帧|秒钟?)(?:处|开始)?/g,'')
 const sec=/(\d+(?:\.\d+)?)\s*(秒|帧|s\b)/i.exec(short)
 const requested=sec?Math.max(1,Math.round(+sec[1]*(sec[2]==='帧'?1:fps))):0
 const rows=s.tracks.filter(x=>x.type==='video'&&!x.hidden&&x.name!=='背景铺底')
 const visual=(c:Clip)=>!c.hidden&&!c.repair&&!c.adjustment&&!mediaBy(p,c.asset)?.art&&!mediaBy(p,c.asset)?.world
 const base=rows.findLast(x=>x.clips.some(visual))
 const clips=base?.clips.filter(visual)||[]
 assert(n>0,'请先把片段放在时间线上，再添加动态图形')
 const area:Unit[]=[]
 const add=(start:number,stop:number,def=0)=>{
   assert(start>=0&&start<stop&&stop<=n,'动态图形目标超出成片范围，未提交')
   const len=Math.min(stop-start,requested||def||stop-start)
   area.push({start:tail?stop-len:start,len})
 }
 const addClip=(c:Clip,locked:boolean)=>{
   assert(c&&!locked&&!c.locked,'指定的镜头不存在或已经锁定，未叠加图形')
   add(c.start,end(c))
 }
 if(t?.type==='clips'){
    for(const k of t.indices)addClip(clips[k<0?clips.length+k:k-1],!!base?.locked)
 }else if(t?.type==='range')add(t.bounds.start,t.bounds.end)
 else if(t?.type==='point')add(t.f,n,Math.round(4*fps))
 else if(count){for(const c of clips)addClip(c,!!base?.locked)}
 else if(head||tail||full||goal.mode!=='edit'||t?.type==='all')add(0,n,full||t?.type==='all'?0:Math.round((tail||head?3:4)*fps))
 else if(t?.type==='selected'||goal.selected?.length&&picked?.size){
    for(const row of rows)for(const c of row.clips)if(picked?.has(c.id)&&visual(c))addClip(c,!!row.locked)
 }else if(goal.range)add(goal.range[0],goal.range[1])
 else add(goal.frame||0,n,Math.round(4*fps))
 assert(area.length,'目标范围没有画面，未叠加图形')
 const result=area.sort((a,b)=>a.start-b.start).filter((x,i,a)=>!i||a[i-1].start!==x.start||a[i-1].len!==x.len)
 assert(!result.some((x,i)=>i&&x.start<result[i-1].start+result[i-1].len),'多个动效目标重叠，请指定一条画面轨道或连续区间。')
 return result
}
const hues:Record<string,string>={金:'#ffc456',红:'#ff3b37',绿:'#43fe96',黄:'#ffed67',蓝:'#5295ff',青:'#26e6ec',白:'#ffffff',银:'#dce9fa',紫:'#be8bff',粉:'#ff7bb5',橙:'#ff933c'}
export function layout(d:Decoration,s:Sequence,frames:number){
 const size=stageDimensions(s.w,s.h,0)
 const doc={w:size.w,h:size.h,fps:s.fps,frames}
 const groups=d.kinds.map(k=>preset(k,doc))
 const text=d.text
 const a=/(?:不透明度|透明度|强度|浓度)(?:设为|为|到|调至|调到|:)?(\d{1,3})(?:%|％)?/.exec(text)
 const strength=a?clamp(Number(a[1])/100,0,1):/淡淡|轻微|少许|薄薄|一点点/.test(text)?.44:1
 const density=/(?:密度)(?:为|:|设为|到)?(\d{1,3})%/.exec(text)
 const seed=/(?:随机)?种子(?:设为|为|:)?(\d+)/.exec(text)
 const h=text.match(/#[0-9a-f]{6}/i)?.[0]||hues[text.match(/([金红蓝绿黄青白银紫粉橙])色/)?.[1]||'']
 const value={...groups[0],name:groups.map(x=>x.name).join(' · ').slice(0,72),layers:groups.flatMap(x=>x.layers)}
 assert(strength>0,'动效强度为零，请指定 1% 到 100% 的可见强度')
 for(const [i,layer] of value.layers.entries()){
   for(const k of layer.keys)k.alpha*=strength
   if(h){layer.colors=[h];if(layer.type==='shape')layer.stroke=h}
   if(layer.type==='shape'&&layer.lettering){
     assert(d.copy&&d.copy.length<=256,'请用引号指定 1 至 256 个字符的路径文字，例如「在片头加环绕文字“海与风”」。')
     layer.lettering.text=d.copy
     const font=matchFont(text)
     if(font)layer.lettering.font=font.family as typeof layer.lettering.font
     if(h)layer.lettering.fill=h
     if(/反向|倒着排|逆时针/.test(text)){
        if(/逆时针/.test(text))for(const k of layer.keys)k.offset=-k.offset
        else layer.lettering.reverse=true
     }
   }
   if(layer.type==='emitter'){
     if(seed)layer.seed=clamp(Number(seed[1])+i,0,2147483647)
     if(density)layer.count=clamp(Math.round(layer.count*Number(density[1])/100),1,4000)
   }
 }
 assert(validStage(value),'动效参数超出范围，请降低粒子密度、缩短时长或减少图层')
 return value
}
export async function addArt(p:Project,repo:Projects,work:TimeStaging,job:Job,seqs:Sequence[],goal:Goal,art:Decoration[],notes:string[],picked?:Set<string>){
 if(!art.length)return
 const epoch=repo.epoch,file=repo.file
 const check=()=>{
   job.check()
   assert(repo.epoch===epoch&&repo.p?.id===p.id,'制作动态图形期间已切换工程，未写入时间线。')
 }
 check()
 const todo:Source[]=seqs.flatMap(s=>art.map(d=>({d,area:moments(p,s,d,goal,picked),s})))
 const all=todo.flatMap(({d,area,s})=>area.map(x=>layout(d,s,x.len)))
 const signatures=new Map(all.map(x=>[JSON.stringify(x),x]))
 const total=[...signatures.values()].reduce((n,x)=>n+x.frames,0)
 assert(all.length<=512&&total<=43200,'动效工作量过大，请分段处理。单次任务最多 512 段，独立动效最多 43200 帧。')
 assert(seqs.every(s=>s.tracks.length+art.length<=128),'时间线的剩余轨道数量不足以添加动效')
 const existing=new Map<string,Asset>()
 let start=0
 for(const {d,area,s} of todo){
   const lane=track('video','动态图形')
   for(const {start:at,len} of area){
     await job.checkpoint()
     const value=layout(d,s,len)
     const sig=JSON.stringify(value)
     let asset=existing.get(sig)
     if(!asset){
       check();job.say('绘制 '+value.name+' · '+len+' 帧 · '+value.w+'×'+value.h)
       asset=await buildVisual(file,value,job.signal,n=>job.update(.57+.09*(start+n)/total,'绘制透明动效 · '+value.name+' · '+n+'/'+len),check)
       work.added.push(asset);p.media.push(asset)
       existing.set(sig,asset);start+=len
     }
     lane.name='动效 · '+asset.name
     lane.clips.push(makeClip(asset,at,s.fps,{muted:true,len,fit:'stretch'}))
     notes.push(s.name+' · '+tc(at,s.fps)+' 到 '+tc(at+len,s.fps)+' · '+asset.name+'，'+value.layers.length+' 层，可在「动态图形」中重编。')
   }
   const top=s.tracks.findIndex(t=>t.type!=='text')
   s.tracks.splice(top===-1?s.tracks.length:top,0,lane)
 }
}
