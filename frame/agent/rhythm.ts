import {type Project,type Sequence,type Clip,mediaBy,active,end,assert,audition} from '../core/model'
import {apply} from '../core/edit'
import {mixOf} from '../core/sound'
import {beatOptions,beatPlan,beatMarks,selectBeats} from '../core/rhythm'
import {measureRhythm} from '../desktop/rhythm'
import {type Goal,instructions} from './intents'
import {Job} from '../desktop/jobs'
export const wantsRhythm=(prompt:string)=>/自动卡点|卡点|踩点|按节奏切|对齐鼓点|对齐节拍|跟随鼓点|节拍标记|节奏标记|打节奏点/.test(instructions(prompt))
export async function followRhythm(p:Project,s:Sequence,goal:Goal,notes:string[],job:Job,selected:Clip[]=[]){
 if(!wantsRhythm(goal.prompt))return
 const candidate=selected.find(c=>c.type==='audio'&&mediaBy(p,c.asset)?.audio)
 const music=s.tracks.filter(t=>!t.muted&&t.type==='audio'&&mixOf(t).role==='music').flatMap(t=>t.clips.filter(c=>!c.muted))
 const audio=candidate?[candidate]:music.length?music:s.tracks.filter(t=>t.type==='audio'&&!t.muted).flatMap(t=>t.clips.filter(c=>!c.muted)).slice(0,1)
 if(!audio.length)throw Error('卡点需要本地声音素材，请导入配乐或在时间线上选择一段声音')
 const text=instructions(goal.prompt),only=/仅标|只标|只打|只做标记|节拍标记|节奏标记|打节奏点/.test(text)
 const options={...beatOptions,window:/快速|密集/.test(text)?.24:.45,interval:/快速|密集/.test(text)?.2:/强拍|重拍/.test(text)?.5:.32,gate:/强拍|重拍/.test(text)?68:32}
 let total=0,matches=0,changes=0,count=0
 for(const c of audio){
   const a=mediaBy(p,c.asset)!
   assert(!goal.ids.length||goal.ids.includes(a.id),'节奏分析需要授权对应的声音素材')
   await job.checkpoint()
   job.say('本机分析声音节奏 · '+a.name.slice(0,80))
   const r=await measureRhythm(a,c,s.fps,job.signal,v=>job.update(.58+.01*v,'正在提取声音起音点'))
   const pulses=selectBeats(r,c,s.fps,options)
   const plan=beatPlan(p,s,pulses,options,c.id,undefined,goal.protect)
   total+=plan.total;matches+=plan.matched;changes+=plan.changes.length;count+=pulses.length
   const captioned=new Set(s.tracks.filter(t=>t.type==='text').flatMap(t=>t.clips.filter(c=>c.caption).map(c=>c.id)))
   if(!only&&plan.changes.length){
     const actual=active(apply(audition(p,s),plan.changes,'剪辑助手','对齐节奏点').p)
     Object.assign(s,actual)
     if(captioned.size)notes.push('已保留字幕原时间点，变动切口处可回看对白衔接。')
   }
   const marks=beatMarks(pulses,c,s.fps)
   const occupied=new Set(s.marks.map(m=>m.frame))
   const add=marks.filter(m=>!occupied.has(m.frame))
   if(add.length+s.marks.length<=4000)s.marks.push(...add)
   else notes.push('节奏点过多，未在时间尺上铺设全部标记，可在音频属性中分段分析。')
 }
 if(!count)notes.push('本次声音未检出明显节奏点，未移动剪点。')
 else notes.push('检测到 '+count+' 个声音起音点。'+(only?'按要求只添加标记。':'在 '+matches+' 个切口对齐节奏，其中 '+changes+' 处已滚动调整。原片余量不足或锁定的切口保持原样。'))
}
