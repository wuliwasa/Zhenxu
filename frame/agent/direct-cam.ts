import {type Project,type Sequence,type Asset,type Transcript,uid,mediaBy,assert,frameAt,end,active,lengthOf} from '../core/model'
import {excludeReferences} from '../core/pace'
import {type VoiceSet,type Shot,cameras,programCut,program,voiceSheetValid,recordings,masterLane,clipBound,cueMethods} from '../core/voice-cut'
import {type Job} from '../desktop/jobs'
import {type Media} from '../desktop/media'
import {type Goal} from './intents'
import {analyzeVoices} from '../desktop/voice-analysis'
import {autoSync} from './align'
import {direction,newCameras} from './voice-request'
import {createCaptions,transcript} from '../desktop/speech'

function checkSequence(input:Sequence,copy:Sequence,q:VoiceSet,cuts:Shot[]){
 voiceSheetValid(input,q,cuts)
 const signature=(s:Sequence)=>JSON.stringify(s.tracks.filter(t=>t.type==='audio'||t.cam).map(t=>({...t,id:'',clips:t.clips.map(c=>({...c,id:'',group:!!c.group}))})))
 assert(input.masterDb===copy.masterDb&&signature(input)===signature(copy),'复核时发现录音、混音或原机位参数变化，已停止保存。')
 assert(lengthOf(copy)===lengthOf(input),'成片时长不一致。')
 const available=program(copy)!.clips
 const prior=program(input)!.clips.slice().sort((a,b)=>a.start-b.start)
 let i=0,k=0
 for(const item of cuts){
    while(i<available.length&&end(available[i])<=item.from)i++
    const shot=available[i]
    assert(shot&&shot.start<=item.from&&end(shot)>=item.to,'新节目出现未覆盖区间。')
    while(k<prior.length&&end(prior[k])<=item.from)k++
    const cam=item.reason==='fixed'?prior[k]:clipBound(input,item)
    assert(cam&&shot.asset===cam.asset&&Math.abs(frameAt(shot,item.from,copy.fps)-frameAt(cam,item.from,copy.fps))<=.5/copy.fps&&Math.abs(frameAt(shot,item.to-1,copy.fps)-frameAt(cam,item.to-1,copy.fps))<=.5/copy.fps,'第 '+item.from+' 帧与机位原片的时间不同，请检查速度与机位。')
    if(item.reason!=='fixed')assert(shot.muted&&!shot.hidden&&shot.start===item.from&&end(shot)===item.to,'节目声画状态与切点计划不符。')
    else assert(shot.start===cam.start&&shot.len===cam.len&&shot.locked===cam.locked,'受保护片段发生改变。')
 }
}
async function addWords(p:Project,s:Sequence,scope:VoiceSet,goal:Goal,job:Job,media:Media,language:string,notes:string[]){
 const lane=recordings(s)[masterLane(s)]
 const extant=s.tracks.filter(t=>t.type==='text'&&!t.hidden).flatMap(t=>t.clips).some(c=>!c.hidden&&c.caption&&(!scope.range||c.start<scope.range[1]&&end(c)>scope.range[0]))
 if(extant){notes.push('保留已有字幕。没有再叠一层识别字幕。');return}
 const map=new Map<string,Transcript>()
 const items=lane.clips.filter(c=>c.asset&&!c.muted&&(!scope.range||c.start<scope.range[1]&&end(c)>scope.range[0]))
 for(const [i,c] of items.entries()){
   await job.checkpoint()
   const a=mediaBy(p,c.asset)!
   if(map.has(a.id))continue
   const words=await transcript(a,goal.language||language,job.signal,(v,d)=>job.update(.56+.06*(i+v)/items.length,d))
   map.set(a.id,words);media.update(a,{words:true})
 }
 const captions=createCaptions(s,map,items.map(c=>c.id),scope.range)
 if(captions.clips.length){s.tracks.unshift(captions);notes.push('由主录音生成 '+captions.clips.length+' 段可编辑字幕。')}
 else notes.push('未识别出可生成字幕的原话，请检查主录音。')
}
export async function directCam(p:Project,assets:Asset[],goal:Goal,job:Job,notes:string[],media:Media,language:string){
 const src=active(p),fresh=newCameras(src,goal.prompt)
 const skip=excludeReferences(p.media)
 const source=fresh?await autoSync(p,assets.filter(a=>!skip.has(a.id)),goal,job,notes,media,language,true):src
 const q=direction(p,source,goal,fresh)
 const refs=cameras(source).flatMap(t=>t.clips)
 assert(!refs.some(c=>c.asset&&skip.has(c.asset)),'节目包含标记为仅作参考的机位。请先移除该机位。')
 const label=(angle:number)=>{
    const m=q.mics.find(k=>k.angle===angle)!
    return angle+' 号 → '+(m.lane===-1?'机内原声':'A'+(m.lane+1))+(m.stream?' / 音流 '+(m.stream+1):'')+(m.channel<0?'':m.channel===0?' 左':m.channel===1?' 右':' 声道 '+(m.channel+1))+(m.trim?' · '+m.trim+' dB':'')
 }
 job.say('对话导播 · '+cueMethods[q.mode]+(q.wide?' · 全景 '+q.wide:''))
 notes.push(q.mics.filter(m=>m.angle!==q.wide).map(m=>label(m.angle)).join('，')+'。最短 '+q.min+' 秒，'+(q.lead<0?'延后 '+(-q.lead):'提前 '+q.lead)+' 帧。')
 const at=fresh?.37:.02
 const sheet=await analyzeVoices(p,source,q,job,(v,d)=>job.update(at+(.55-at)*v,d))
 assert(sheet.complete,'没有足够的独立发言证据，未改动时间线。'+sheet.notes.slice(0,2).join('')+'可打开「对话导播」分配话筒和机位。')
 assert(sheet.cuts.some(r=>r.reason!=='fixed'),'本段的节目镜头都受保护，请检查锁定、组合、转场和节目原声。')
 const copy=programCut(source,q,sheet.cuts,'对话导播 · '+(p.revision+1))
 checkSequence(source,copy,q,sheet.cuts)
 const direct=sheet.cuts.filter(c=>c.reason==='mic'||c.reason==='mouth').length
 const fixes=sheet.cuts.filter(c=>c.reason==='rescue')
 const summary='导播复核 · '+sheet.cuts.length+' 个节目镜头，'+direct+' 个跟随发言，'+sheet.evidence+'% 的发言时间有明确机位证据。逐镜核对首尾、时长、机位、录音与混音。'
 notes.push(summary,...sheet.notes);job.say(summary)
 if(sheet.cuts.length<2)notes.push('选区内只采用一个镜头，没有强制来回切换。请核对分录与发言范围。')
 if(fixes.length)job.say('复查近黑镜头并自动改切全景 '+fixes.length+' 处。')
 for(const k of sheet.cuts.filter(c=>c.reason==='rescue'||c.reason==='backup'||c.reason==='mouth'&&c.score<.5).slice(0,180)){
    copy.marks.push({id:uid(),frame:k.from,text:'导播 · '+(k.reason==='rescue'?'近黑段改用全景':k.reason==='backup'?'机位覆盖不足，已补位':'口型证据较弱')+'，复核机位 '+k.angle,kind:'warn'})
 }
 if(goal.captions)await addWords(p,copy,q,goal,job,media,language,notes)
 return copy
}
