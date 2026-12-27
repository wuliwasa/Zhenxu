import React,{memo} from 'react'
import {active,lengthOf,type Project} from '../core/model'
import {roles,type Gesture,type Place} from '../core/gestures'
import {hues} from './pointer-engine'

const names:Record<Place,string>={media:'素材',captions:'字幕',impact:'特效',music:'配乐',markers:'标记',search:'检索',script:'剧本',inspector:'属性',review:'审片',agent:'剪辑助手',preview:'画面',timeline:'时间线',queue:'任务',history:'版本',sequence:'时间线',export:'导出',undo:'撤销'}

// A transient map of the most recent saved changes. No editing controls or
// document listeners here. Bound the DOM even for a whole episode in one commit.
export const ActionStrip=memo(function ActionStrip({project,changes}:{project:Project;changes:Gesture[]}){
 const s=active(project),total=Math.max(1,lengthOf(s))
 const rows=new Map<string,Gesture[]>()
 const sources=new Set<Place>()
 for(const g of changes){
   if(g.source)sources.add(g.source)
   if(g.lane){
     let row=rows.get(g.lane)
     if(!row){row=[];rows.set(g.lane,row)}
     row.push(g)
   }
 }
 const tracks=s.tracks.filter(t=>rows.has(t.id))
 // Reserve one row per kind before filling remaining slots with other layers.
 const kinds=new Set<string>(),shown=new Set<string>()
 for(const t of tracks){
   const kind=rows.get(t.id)![0].role
   if(!kinds.has(kind)){kinds.add(kind);shown.add(t.id)}
 }
 for(const t of tracks){if(shown.size>=7)break;shown.add(t.id)}
 const available=new Set(changes.filter(g=>g.source==='media').map(g=>g.asset))
 const assets=project.media.filter(a=>available.has(a.id)).slice(0,4)
 return <div className="action-strip" aria-hidden="true">
   <div className="action-inputs">
     {[...sources].map(k=><span key={k} data-ai-place={k}>{names[k]}</span>)}
     {assets.map(a=><span className="ellipsis" key={a.id} data-asset={a.id}>{a.name}</span>)}
   </div>
   {tracks.length>0&&<div className="action-tracks" data-ai-stage="">
     {tracks.filter(t=>shown.has(t.id)).map(t=>{
       const edits=rows.get(t.id)!,role=edits[0].role
       const ids=new Set(edits.map(g=>g.clip))
       const clips=t.clips.filter(c=>ids.has(c.id))
       return <div className="action-track" key={t.id} data-row={t.id} style={{color:hues[role]}}>
         <span className="lane-title ellipsis">{t.name||roles[role]}</span>
         <div>{clips.map(c=><i key={c.id} data-clip={c.id} data-ai-label={c.name||roles[role]} style={{left:c.start/total*100+'%',width:c.len/total*100+'%'}}/>)}</div>
       </div>
     })}
   </div>}
 </div>
})
