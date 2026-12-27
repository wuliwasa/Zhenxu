
import {type Project,type Asset,type Transcript,type Sequence,active,sequence,mainTrack,makeClip,track,uid,ratioSizes,clamp,end} from '../core/model'
import {type Match,parseBoard,matchBoard} from '../core/board'
import {animate,moves,type Move} from '../core/motion'
import {wrapText,cells} from '../core/caption'
import {createCaptions} from '../desktop/speech'
import {type Goal,instructions,secondsNear} from './intents'
import {titlePatch} from './style'
const movesMap:Record<string,Move>={推:'push',推进:'push',慢推:'push',推近:'push',拉:'pull',拉远:'pull',慢拉:'pull',摇:'pan',右摇:'pan',右移:'pan',上移:'rise',左移:'drift',微倾:'tilt',轻震:'shake'}
for(const [k,v] of Object.entries(moves))movesMap[v]=k as Move
export function readMatches(p:Project,list:Asset[],goal:Goal){
 if(goal.mode!=='story'||!p.brief||/忽略分镜表|不用分镜表/.test(goal.prompt))return []
 const rows=parseBoard(p.brief)
 if(!rows.length)return []
 const matches=matchBoard(rows,list,p.board,active(p).fps)
 if(!matches.some(x=>x.row.source||x.asset)&&!p.board?.length)return []
 const problems=matches.filter(m=>m.problem)
 if(problems.length){
  const msg=problems.slice(0,4).map(m=>m.row.number+' · '+m.problem).join('，')
  throw Error('分镜表有 '+problems.length+' 项需核对（'+msg+'）。请在「剧本 → 分镜对位」指定文件和时长，或改用智能混剪。')
 }
 return matches
}
export function boardAssembly(p:Project,rows:Match[],list:Asset[],tr:Map<string,Transcript>,goal:Goal,notes:string[]){
 const orig=active(p),[w,h]=ratioSizes[goal.ratio]||[orig.w,orig.h]
 const s=sequence('分镜剪辑',w,h,orig.fps),v=mainTrack(s,'video'),cap=mainTrack(s,'text')
 const prompt=instructions(goal.prompt),explicit=goal.captions&&rows.some(r=>r.caption.trim())
 let at=0,cam=0
 for(const r of rows){
  const row=r.row,a=r.asset!,len=r.frames
  const note=[row.shot,row.note,row.camera&&'运镜 '+row.camera].filter(Boolean).join('\n').slice(0,6000)
  const c=makeClip(a,at,s.fps,{len,offset:r.offset,name:(row.number+' · '+a.name).slice(0,380),note})
  const move=movesMap[row.camera.trim()]
  if(move&&Object.hasOwn(moves,move)&&len>=2&&!/不加运镜|禁用运镜|不要运镜|保持固定/.test(goal.prompt)){
    c.keys=animate(c,move,0,s.fps);cam++
  }
  v.clips.push(c)
  s.marks.push({id:uid(),frame:at,text:[row.number,row.shot].filter(Boolean).join(' · ').slice(0,1900),kind:'note',source:{asset:a.id,t:c.offset}})
  if(explicit&&r.caption.trim()&&!/^(-|无|—|无台词|无对白)$/.test(r.caption.trim())){
    const lines=wrapText(r.caption,s.w>=s.h?23:16).filter(Boolean)
    const weight=lines.map(l=>Math.max(2,cells(l)))
    let cursor=0,sum=weight.reduce((x,y)=>x+y,0),acc=0
    for(let i=0;i<lines.length&&cursor<len;i++){
      acc+=weight[i]
      const stop=clamp(Math.round(len*acc/sum),cursor+1,len)
      const text=i<lines.length-1&&stop===len?lines.slice(i).join('\n'):lines[i]
      cap.clips.push(makeClip(undefined,at+cursor,s.fps,{len:stop-cursor,caption:true,text}))
      cursor=stop
    }
  }
  at+=len
 }
 const audio=list.filter(a=>a.kind==='audio')
 const voice=audio.find(a=>/旁白|解说|对白|录音|配音/i.test(a.name)||/配音|旁白|解说/.test(prompt)&&!/(配乐|bgm|音乐)/i.test(a.name))
 const bed=audio.find(a=>a!==voice&&/配乐|bgm|音乐/i.test(a.name))
 for(const [a,group] of [[voice,'旁白'],[bed,'配乐']] as const){
   if(!a||group==='配乐'&&/不加配乐|不要配乐|不要音乐|不用配乐/.test(goal.prompt))continue
   const t=s.tracks.filter(x=>x.type==='audio')[group==='旁白'?0:1]
   t.name=group
   const length=Math.round(a.duration*s.fps),len=Math.min(length,at)
   if(len<1)continue
   t.clips.push(makeClip(a,0,s.fps,{len,db:group==='旁白'?0:-16,fadeOut:group==='配乐'?Math.min(20,len):0}))
   if(length>at)notes.push(group+'比画面长，使用前 '+(at/s.fps).toFixed(2)+' 秒，请复听结尾。')
   if(group==='旁白'&&!goal.protect&&!/保留原声/.test(prompt))for(const c of v.clips)c.muted=true
 }
 if(goal.captions&&!explicit&&tr.size){
  const t=createCaptions(s,tr)
  cap.clips=t.clips
 }
 if(explicit)cap.name='分镜字幕'
 const title=/(?:标题|片名)(?:为|是|叫|[:：])?\s*[“「"]([^”」"]+)[”」"]/.exec(goal.prompt)?.[1]
 if(title&&/标题|片名/.test(prompt)){
   const t=track('text','片名'),len=clamp(Math.round(secondsNear(prompt,/标题|片名/,3)*s.fps),1,at)
   t.clips.push(makeClip(undefined,0,s.fps,{text:title,len,y:.25,...titlePatch(prompt,len,s.fps)}))
   s.tracks.unshift(t)
 }
 notes.push('按工程分镜表排列 '+rows.length+' 个镜头，逐条保留原片入点与时长，写入 '+cam+' 条运镜和 '+cap.clips.length+' 条字幕。')
 if(goal.target&&Math.abs(at/s.fps-goal.target)>1/s.fps)notes.push('表内时长合计 '+(at/s.fps).toFixed(3)+' 秒，优先保留逐镜时间。')
 return s
}
