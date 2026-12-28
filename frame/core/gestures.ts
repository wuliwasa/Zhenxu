import {type Project,type Clip,type Track,type Sequence,type Task,active,end} from './model'
import type {EditFrame,ReviewStep} from './journal'
export const roles={picture:'画面',insert:'叠画',text:'文字',effects:'光效',audio:'声音',music:'配乐',review:'复核'}
export type Role=keyof typeof roles
export type Place='media'|'captions'|'music'|'script'|'impact'|'markers'|'search'|'agent'|'review'|'export'|'queue'|'preview'|'timeline'|'history'|'sequence'|'inspector'|'undo'
// Temporary local previews only. Images are not part of Task, history, or external replies.
export type Glance={phase:'scan'|'candidate'|'review'|'render';name:string;frame:number;fps:number;asset?:string;sequence?:string;sourceTime?:number;image?:string}
export type GlanceMessage=Glance&{project:string;job:string}
export type SceneCue={project:string;action:string;asset?:string}
export type Gesture={role:Role;title:string;frame?:number;lane?:string;clip?:string;asset?:string;fromLane?:string;from?:number;place?:Place;source?:Place;edge?:'left'|'right';span?:number;point?:number}
export type StyleMode='multi'|'one'|'off'
export const editorAgent=(by:string)=>by==='剪辑助手'||/^外部 [a-f\d]{6}$/i.test(by)
export const placeOf=(role:Role):Place=>({picture:'media',insert:'media',effects:'impact',audio:'media',music:'music',text:'captions',review:'review'} as const)[role]
export function trackRole(t:Track,base:string,c?:Clip):Role{
 if(t.type==='text')return 'text'
 if(t.type==='audio')return t.mix?.role==='music'||/配乐|音乐|bgm/i.test(t.name)?'music':'audio'
 if(c?.adjustment||(!c&&t.clips[0]?.adjustment))return 'effects'
 return t.id===base?'picture':'insert'
}
export function mainLane(s:Sequence){
 return s.tracks.findLast(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>!c.adjustment))?.id||''
}
export function placeGesture(c:Clip,t:Track,base:string):Gesture{
 const role=trackRole(t,base,c)
 return {role,title:role==='text'?(c.caption?'对白字幕':'文字'):'添加'+roles[role],frame:c.start,lane:t.id,clip:c.id,span:c.len,asset:c.asset,source:placeOf(role)}
}
/** Significant automation, capped independently from the number of keys in a curve. */
export function gestureKeys(c:Clip,t:Track,base:string,fps:number):Gesture[]{
 if(c.keys.length<2||c.len<fps*.51)return []
 const gestures:Gesture[]=[],role=trackRole(t,base,c)
 let prev=c.keys[0]
 for(const k of c.keys){
   if(k.f-prev.f<fps*.45||k.f>c.len-2)continue
   const type=c.type==='audio'?Math.abs(k.db-prev.db)>=1?'音量':'':Math.abs(k.scale-prev.scale)>.025?'缩放':
     Math.hypot(k.x-prev.x,k.y-prev.y)>.02?'位置':Math.abs(k.rotation-prev.rotation)>1?'旋转':Math.abs(k.opacity-prev.opacity)>.1?'不透明度':''
   if(!type)continue
   gestures.push({role,title:type+'关键帧',frame:c.start+k.f,lane:t.id,clip:c.id,point:k.f/c.len})
   prev=k
   if(gestures.length>=8)break
 }
 return gestures
}
const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b)
const comparable=(c:Clip)=>({...c,id:undefined,group:undefined})
const properties=(t:Track)=>({...t,id:undefined,clips:undefined})
function changed(c:Clip,old:Clip){
 if(c.text!==old.text)return '改字'
 if(!same(c.grade,old.grade)||c.brightness!==old.brightness||c.saturation!==old.saturation||c.contrast!==old.contrast)return '调色'
 if(c.speed!==old.speed)return '变速'
 if(c.db!==old.db||c.muted!==old.muted)return '混音'
 if(c.asset!==old.asset)return '换镜头'
 if(!same(c.keys,old.keys))return '关键帧'
 if(!same(c.optics,old.optics))return '镜头特效'
 return '调整'+(c.type==='text'?'文字':c.type==='audio'?'声音':'画面')
}
/** Compare saved snapshots only. A copied timeline replaces all ids, so pair
 * equivalent clips by lane, time and source before reporting a real change. */
export function committedGestures(before:Project,after:Project):Gesture[]{
 if(before.id!==after.id||before.revision>=after.revision||!editorAgent(after.by))return []
 const s=active(after),prior=active(before),base=mainLane(s),copied=s.id!==prior.id
 if(copied&&before.sequences.some(v=>v.id===s.id))return [{role:'review',place:'sequence',title:'切换时间线'}]
 if(!copied&&after.sequences.length>before.sequences.length)return [{role:'review',place:'sequence',title:'另存时间线'}]
 const pending:Gesture[]=[],buckets=new Map<Role,Gesture[]>()
 const add=(g:Gesture)=>{
   const list=buckets.get(g.role)||[]
   if(list.length>=72)return
   list.push(g);buckets.set(g.role,list);pending.push(g)
 }
 const seen=new Set<string>(),oldTracks=new Map(prior.tracks.map(t=>[t.id,t]))
 const prev=new Map<string,{t:Track;c:Clip}>()
 const byTime=new Map<string,{t:Track;c:Clip}[]>()
 const key=(t:Track,c:Clip)=>JSON.stringify([t.type,c.start,c.asset||'',!!c.adjustment])
 for(const t of prior.tracks)for(const c of t.clips){
   prev.set(c.id,{t,c})
   if(copied){const k=key(t,c);let list=byTime.get(k);if(!list){list=[];byTime.set(k,list)}list.push({t,c})}
 }
 for(const t of s.tracks){
   const old=oldTracks.get(t.id)??(copied?prior.tracks.find(v=>v.name===t.name&&v.type===t.type):undefined)
   if(!old&&!t.clips.length||old&&!same(properties(old),properties(t)))add({lane:t.id,role:trackRole(t,base),title:old?'调整轨道':'新增轨道'})
   for(const c of t.clips){
     const options=copied?byTime.get(key(t,c)):undefined
     const match=prev.get(c.id)??options?.find(e=>!seen.has(e.c.id)&&e.t===old)??options?.find(e=>!seen.has(e.c.id)&&e.c.len===c.len&&e.c.text===c.text)
     if(!match){add(placeGesture(c,t,base));continue}
     const a=match.c;seen.add(a.id)
     if(old===match.t&&(c===a||same(comparable(c),comparable(a))))continue
     const g:Gesture={lane:t.id,role:trackRole(t,base,c),clip:c.id,frame:c.start,span:c.len,title:'调整片段'}
     if(c.len!==a.len){
        const left=c.start!==a.start&&end(a)===end(c)
        add({...g,edge:left?'left':'right',from:left?a.start:end(a),frame:left?c.start:end(c),title:left?'修剪入点':'修剪出点'})
     }else if(c.start!==a.start||match.t!==old){
        add({...g,fromLane:copied?undefined:match.t.id,from:a.start,title:'移动片段'})
     }else {
        const title=changed(c,a)
        add({...g,title,source:title==='镜头特效'?'impact':'inspector'})
     }
   }
 }
 if(!copied)for(const {c,t} of prev.values())if(!seen.has(c.id))add({lane:t.id,frame:c.start,role:trackRole(t,base,c),title:'移除片段'})
 if(!same(s.marks,prior.marks)){
   const stamps=new Set(prior.marks.map(m=>JSON.stringify({...m,id:undefined})))
   for(const m of s.marks)if(!stamps.has(JSON.stringify({...m,id:undefined})))add({frame:m.frame,place:'timeline',role:'review',source:'markers',title:'审片标记'})
 }
 if(!pending.length&&copied)add({role:'review',place:'sequence',title:'建立时间线'})
 return pending.sort((a,b)=>(a.frame??-1)-(b.frame??-1))
}
const readMap:Record<string,[Place,string,Role?]>={
 script:['script','核对剧本','text'],styles:['impact','查看模板','effects'],media:['media','查看素材','picture'],search:['search','检索素材'],
 timeline:['timeline','核对时间线'],frame:['preview','查看画面'],contact:['media','查看多帧','picture'],screen:['preview','逐镜复核','picture'],transcribe:['captions','提交转写','text'],
 note:['markers','批注'],simulate:['agent','仅预演'],audit:['review','审片'],conform:['queue','验版'],export:['export','提交导出'],
 output:['preview','检查输出'],report:['review','查看报告'],plan:['agent','查看方案'],agent:['agent','交给助手'],undo:['undo','撤销直剪']
}
export function reading(cmd:string,asset?:string):Gesture|undefined{
 const row=Object.hasOwn(readMap,cmd)?readMap[cmd]:undefined
 if(row)return {place:asset?'media':row[0],title:row[1],role:row[2]||'review',asset}
}
export function taskStep(t:Task):Gesture|undefined{
 if(t.kind!=='agent'||!['done','running'].includes(t.state))return
 const d=t.detail
 if(t.state==='done')return {place:'queue',role:'review',title:'任务完成'}
 if(/导出|编码|混流|渲染/.test(d))return {place:'queue',role:'review',title:'导出进度'}
 if(/复看|复核|复审|审片|复查|验收/.test(d))return {place:'review',role:'review',title:'复核'}
 if(/识别|转写|字幕|对白/.test(d))return {place:'captions',role:'text',title:'处理对白'}
 if(/分析运动|分析画面|索引画面|检测镜头|选镜|候选素材/.test(d))return {place:'media',role:'picture',title:'检查素材'}
 if(/特效|光效|叠放|留影|叠加/.test(d))return {place:'impact',role:'effects',title:'编排叠层'}
 if(/拟音|声音|原声|配乐/.test(d))return {place:'agent',role:'audio',title:'编排声音'}
 if(/保存候选/.test(d))return {place:'history',role:'review',title:'保存候选'}
}
export function recordedGestures(step:ReviewStep,data:EditFrame):Gesture[]{
 const result:Gesture[]=[],base=data.tracks.findLastIndex(t=>t.type==='video')
 if(step.kind==='start')return []
 for(const [i,t] of data.tracks.entries()){
   const role:Role=t.type==='audio'?/配乐|音乐/.test(t.name)?'music':'audio':t.type==='text'?'text':/特效|光效|调整层/.test(t.name)?'effects':i===base?'picture':'insert'
   const changed=t.clips.filter(c=>c.changed).sort((a,b)=>Math.abs(a.start-step.frame)-Math.abs(b.start-step.frame))
   for(const c of changed.slice(0,6))result.push({role,lane:String(i),frame:c.start,span:c.len,clip:c.id,title:step.kind==='draft'?'预演':'回放'+roles[role]})
   if(t.changed&&!changed.length)result.push({role,lane:String(i),title:'轨道变化'})
 }
 if(!result.length)result.push({role:'review',place:step.kind==='check'?'preview':'history',title:'回放记录'})
 return result
}
