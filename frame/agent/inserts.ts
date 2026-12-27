
import {type Project,type Asset,type Clip,type Transcript,type Sequence,type Word,uid,assert,seqClone,track,tc,stepSec,clamp,end,lengthOf} from '../core/model'
import {type Goal,instructions,secondsNear,numeric} from './intents'
import {type Client} from './brain'
import {chooseSpoken} from './dialogue'
import {visualSelection} from './selection'
import {analyze,withLines,type Shot} from './analyze'
import {type Job} from '../desktop/jobs'
import {type Media} from '../desktop/media'
import {type CutWindow,clipTags,pairCues,voiceWords,visualOrder} from './coverage'
import {recut} from './storyline'
import {visualPatch} from './style'

export const requestInserts=(prompt:string)=>/(?:穿插|加入|添加|插入|补入|补上|放|加|插|切到|盖|穿|配)(?:一些|点|几个|一段|几段|一条|两条|几个|几处|[0-9.]+\s*(?:段|个|秒|处)(?:的)?)?(?:空镜|补画面|辅助镜头|过场画面|补镜|素材库的画面)|(?:B[\s-]*roll|空镜头|空镜|补镜).{0,5}(?:穿插|叠加|覆盖|配上|放到)|\bB[\s-]*roll\b/i.test(instructions(prompt))
const folded=(x:string)=>x.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function insertsAt(voice:Clip[],tr:Map<string,Transcript>,fps:number,goal:Goal){
 const raw=goal.prompt,words=voiceWords(voice,tr,fps)
 const text=instructions(raw)
 const interval=clamp(Number(text.match(/每(?:隔|过)?\s*(\d+(?:\.\d+)?)\s*秒/)?.[1])||7,1,1800)
 const duration=clamp(Number(text.match(/(?:每(?:个|次|处|镜|条|段)|持续|时长|长度|每(?:个|段)空镜)(?:用|约|保留|为|控制在|长度|时长|各)?\s*(\d+(?:\.\d+)?)\s*秒/)?.[1])||secondsNear(text.replace(/每(?:隔|过)?\s*\d+\.?\d*\s*秒/,' '),/空镜头?|B[\s-]*roll|补镜/i,2.5),.35,30)
 const size=Math.max(1,Math.round(duration*fps))
 const ranges=voice.map(c=>({start:Math.max(c.start,goal.range?.[0]||0),end:Math.min(end(c),goal.range?.[1]??Infinity)})).filter(r=>r.end-r.start>=fps*.36)
 const windows:CutWindow[]=[]
 let pos=0
 const place=(start:number,detail='')=>{
   const r=ranges.find(r=>start>=r.start&&start<r.end)
   if(!r)return false
   const len=Math.min(size,r.end-start)
   if(len<fps*.34||windows.some(w=>w.start<start+len&&start<w.start+w.len))return false
   while(pos<words.length&&words[pos].e*fps<start)pos++
   let line=detail
   if(!line)for(let i=pos;i<words.length&&words[i].s*fps<start+len&&line.length<250;i++)line+=words[i].t
   windows.push({start,len,line:line.trim()})
   return true
 }
 const named=[...raw.matchAll(/(?:说到|讲到|提到|说出|讲出|提及|听到|在(?:原话|台词|对白)?|原话|台词)\s*[“「『"‘']([^”」』"’'\n]+)[”」』"’']/gu)]
 if(named.length){
    const at:Word[]=[]
    let row=''
    for(const w of words){
       const content=folded(w.t);row+=content
       for(let i=0;i<content.length;i++)at.push(w)
    }
    for(const item of named){
       const query=folded(item[1])
       if(!query)continue
       let first=row.indexOf(query)
       const all=/每次|每当|每逢/.test(raw)
       if(/最后一次|末次/.test(raw))first=row.lastIndexOf(query)
       if(first<0)throw Error('转写中没有找到「'+item[1]+'」，保留原时间线。')
       let done=false
       for(let f=first;f>=0;f=row.indexOf(query,f+query.length)){
          const from=at[f].s,to=at[f+query.length-1].e
          if(to-from>Math.max(query.length*1.5,4))continue
          if(place(Math.round(from*fps),item[1]))done=true
          if(done&&!all)break
       }
       if(!done)throw Error('「'+item[1]+'」处的画面过短、与其他补镜重叠或超出选区。')
    }
 }else{
    for(const r of ranges){
      const lead=Math.min((r.end-r.start)*.24,Math.round(fps*Math.min(2.3,interval*.42)))
      const dest=r.end-Math.round(Math.min(.6*fps,(r.end-r.start)*.09))
      for(let f=Math.round(r.start+lead);f<dest;f+=Math.max(size+Math.floor(.52*fps),Math.round(interval*fps))){
        let at=f
        if(!/每(?:隔|过)?\s*\d/.test(text)){
           while(pos<words.length&&words[pos].s*fps<f-fps*.78)pos++
           let best=0
           for(let i=pos;i<words.length&&words[i].s*fps<f+fps;i++){
              const v=words[i],prev=words[i-1],t=Math.round(v.s*fps)
              const strength=(/[.。;；!?！？,，]\s*$/.test(prev?.t||'')?1:0)+Math.min(1,v.s-(prev?.e??v.s))-.6*Math.abs(t-f)/fps
              if(strength>best&&t>=r.start&&t+size<=dest){at=t;best=strength}
           }
        }
        if(dest-at>=fps*.45&&place(at))windows.at(-1)!.len=Math.min(dest-at,size)
      }
    }
 }
 assert(windows.length,'没有足够长的人声区间用于补镜，请检查选中片段和入出点。')
 return {windows:windows.sort((a,b)=>a.start-b.start),named:!!named.length}
}
type Rank=(pool:Shot[],brief:string)=>Promise<Shot[]>
export async function overlay(p:Project,source:Sequence,voice:Clip[],tr:Map<string,Transcript>,assets:Asset[],goal:Goal,client:Client|undefined,job:Job,notes:string[],media:Media,limit:number,rank:Rank){
 const s=seqClone(source,'口播补镜 '+(p.revision+1)),fps=s.fps
 assert(s.tracks.length<128,'轨道数已达上限，暂时无法增加补镜轨道')
 const exclude=new Set(source.tracks.flatMap(t=>t.clips.map(c=>c.asset)))
 const list=assets.filter(a=>a.kind!=='audio'&&!exclude.has(a.id))
 assert(list.length,'请在素材库加入一份当前时间线没有使用过的视频或图片，供助手选择补镜。')
 const {windows,named}=insertsAt(voice,tr,fps,goal)
 let shots:Shot[]=[]
 for(const [i,a] of list.entries()){
    await job.checkpoint()
    const analysis=await analyze(a,job.signal,v=>job.update(.33+.18*(i+v)/list.length,'为口播选择补镜 '+(i+1)+' / '+list.length))
    if(a.kind==='video')media.update(a,{analysis:true})
    shots.push(...withLines(analysis,a).filter(q=>q.score>0&&(a.kind==='image'||q.end-q.start>.4)))
 }
 const visual=visualSelection(shots,list,goal,limit)
 assert(visual.pool.length,'指定范围没有找到合适的补镜，请补充素材。')
 const {pool,selected}=visual
 const brief='补镜对应原话，仅作内容匹配。'+windows.slice(0,20).map((w,i)=>'第 '+(i+1)+' 处 '+w.line.slice(0,100)).join('\\n')
 const order=!client||visualOrder(goal)?[]:await rank(selected,brief)
 const tags=await clipTags(pool,list)
 if(!named&&windows.length>pool.length){
   const groups=Array.from({length:pool.length},(_,i)=>windows[Math.floor((i+.5)*windows.length/pool.length)])
   windows.splice(0,windows.length,...groups)
 }
 const result=pairCues({windows,audio:[],length:lengthOf(s)},pool,list,order,visual,tags,goal,fps,notes,true)
 if(named&&windows.length>result.rows.length)throw Error('可用镜头少于指定的原话位置，原工程已保留。')
 await recut(result.rows,pool,list,visual,tags,goal,fps,notes,job,client,limit)
 const layer=track('video','口播补镜'),picked=new Set<string>()
 const text=instructions(goal.prompt)
 for(const row of result.rows){
   const c=row.clip
   c.muted=true;c.fit=/不裁切|完整画面|适应画布/.test(goal.prompt)?'contain':'cover'
   Object.assign(c,visualPatch(c,text,fps))
   if(/淡入|淡出|柔和/.test(text))c.fadeIn=c.fadeOut=Math.min(Math.floor(fps*.16),Math.floor(c.len*.25))
   layer.clips.push(c);picked.add(c.id)
 }
 const front=s.tracks.findIndex(t=>t.type==='video')
 s.tracks.splice(front<0?s.tracks.filter(t=>t.type==='text').length:front,0,layer)
 assert(lengthOf(s)===lengthOf(source),'补镜导致时长变化，已停止修改。')
 notes.push('新增独立的静音补镜轨，共 '+layer.clips.length+' 处。原片、字幕及原声轨道保持原位置。')
 for(const c of layer.clips.slice(0,6))notes.push(tc(c.start,fps)+' · '+c.name.slice(0,60)+' · '+stepSec(c.len/fps)+' 秒'+(c.note?' · '+c.note.slice(0,60):''))
 return {s,picked}
}
