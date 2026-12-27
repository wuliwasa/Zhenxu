import {active,assert,clamp,findClip,makeClip,mediaBy,track,uid,type Asset,type Clip,type Project,type Track} from './model'
import {afIn,afOut,mixOf,type Mixer} from './sound'
import {streamInfo} from './channels'

export const splitModes = {
 clean:{label:'对白降噪',desc:'快速 · 适合访谈、旁白和现场收音',names:['对白','环境与残留']},
 high:{label:'精细降噪',desc:'较慢 · 处理对白中的背景干扰',names:['对白','环境与残留']},
 voice:{label:'人声分离',desc:'从已混合的录音中估计人声与背景',names:['人声','背景']},
 bands:{label:'四轨分离',desc:'分出人声与两类乐器，其余归入一轨',names:['人声','鼓','贝斯','其他声音']}
}
export type SeparateMode=keyof typeof splitModes
export const denoising=(m:SeparateMode)=>m==='clean'||m==='high'
export type IsolationRequest={id:string;method:SeparateMode;levels:number[];bin?:boolean}
export type Measure={peak:number;rms:number;over:number}
export type SplitStats={samples:number;levels:Measure[];error:number;checks:(Measure&{gain:number[]})[]}
export type StemResult=Measure&{source:string;first:number;length:number;method:SeparateMode;index:number;batch:string;error:number}
export type ListenSplit={stats:SplitStats;pcm:ArrayBuffer[];first:number}
export const baseLevels=(m:SeparateMode)=>denoising(m)?[0,-18]:splitModes[m].names.map(()=>0)
export const validMode=(m:SeparateMode)=>typeof m==='string'&&Object.hasOwn(splitModes,m)
const role=(method:SeparateMode,i:number):Mixer['role']=>!i?'voice':method==='bands'?'music':denoising(method)?'foley':'source'
const safe=(n:number,top:number)=>Number.isFinite(n)&&n>=0&&n<=top
export function validLevel(m:Measure,length:number){
 return m&&safe(m.peak,1024)&&safe(m.rms,m.peak+1e-6)&&Number.isSafeInteger(m.over)&&safe(m.over,length*2)
}
export function checkStem(asset:Asset,p:Project){
 const r=asset.separated
 if(!r)return
 const root=mediaBy(p,r.source)
 assert(root&&root!==asset&&root.audio&&!root.separated&&!asset.restored&&asset.kind==='audio'&&asset.audio&&asset.rate===48000&&validMode(r.method)&&Number.isSafeInteger(r.index)&&safe(r.index,splitModes[r.method].names.length-1)&&typeof r.batch==='string'&&/^[0-9a-f]{16}$/.test(r.batch)&&Number.isSafeInteger(r.first)&&safe(r.first,root.duration*48000+1)&&Number.isSafeInteger(r.length)&&r.length>0&&Math.abs(asset.duration*48000-r.length)<1.5&&validLevel(r,r.length)&&safe(r.error,1e-5),'分轨素材的原片、声部或采样数有误')
}
export function isolatedInput(p:Project,id:string){
 const s=active(p),item=findClip(s,id)
 assert(item&&!item.c.locked&&!item.track.locked&&!item.c.freeze,'请先选中未锁定、可以播放声音的片段')
 const {c,track:t}=item,a=mediaBy(p,c.asset)
 assert(a?.audio&&!a.changed&&!a.offline,'请先连接带有声音的原片')
 assert(!a.separated,'这已是分离出的声部，请使用分轨前的原片')
 const first=Math.round(c.offset*48000),length=Math.max(1,Math.round(c.len*c.speed*48000/s.fps))
 const channels=streamInfo(a)[0].channels
 assert(channels===1||channels===2,'请先用「音轨与声道」选出需要处理的单声道或立体声，避免自动降混')
 const range={a:first,b:first+length}
 return {s,c,t,a,first,length,channels,range}
}
export function splitPlan(p:Project,x:IsolationRequest,reuse?:Track[]){
 const src=isolatedInput(p,x.id)
 assert(validMode(x.method),'分离模式不正确')
 const info=splitModes[x.method]
 assert(Array.isArray(x.levels)&&x.levels.length===info.names.length&&x.levels.every(db=>Number.isFinite(db)&&db>=-60&&db<=12)&&(x.bin==null||typeof x.bin==='boolean'),'各声部音量需在 −60 到 +12 dB 之间')
 const {s,c,t}=src
 if(!x.bin){
   assert(!c.muted&&!t.muted,'原片或轨道已静音，请先打开原声，或仅把分轨文件存入素材库')
   assert(x.levels.some(db=>db>-60),'至少保留一个可以听到的声部')
   if(reuse)assert(reuse.length===info.names.length&&reuse.every(q=>s.tracks.includes(q)&&q.type==='audio'&&!q.locked),'分离音轨已变化')
   else assert(s.tracks.length+info.names.length<=128,'轨道已满，请减少音轨或仅存入素材库')
 }
 return {...src,info}
}
export function addStems(p:Project,x:IsolationRequest,files:Asset[],reuse?:Track[]){
 const {s,c,t,a,first,length,info}=splitPlan(p,x,reuse)
 assert(files.length===info.names.length&&new Set(files.map(f=>f.id)).size===files.length,'分轨文件数量有误')
 const ids:string[]=[],lanes:Track[]=[]
 const group=c.group||uid()
 for(const [i,file] of files.entries()){
    checkStem(file,p)
    const r=file.separated
    assert(r&&r.index===i&&r.source===a.id&&r.first===first&&r.length===length&&r.method===x.method&&r.batch===files[0].separated!.batch,'声部与原片选段不符')
    const saved=mediaBy(p,file.id)
    if(!saved)p.media.push(structuredClone(file))
    else assert(saved.hash===file.hash&&JSON.stringify(saved.separated)===JSON.stringify(r),'声音文件编号有冲突')
    if(x.bin)continue
    const name=info.names[i]
    const lane=reuse?.[i]||track('audio',(name+' · '+t.name).slice(0,96))
    if(!reuse){
       const fader=x.levels[i]
       const db=t.db<=-60?-60:clamp(t.db+(fader<=-60?0:fader),-60,18)
       Object.assign(lane,structuredClone({db,muted:fader<=-60,mix:{...mixOf(t),role:role(x.method,i)},rack:t.rack,spatial:t.spatial,automation:t.automation}))
       s.tracks.push(lane)
    }
    const keys=c.keys.map(k=>({...structuredClone(k),x:.5,y:.5,rotation:0,scale:1,opacity:1}))
    const part=makeClip(file,c.start,s.fps,{name:(name+' · '+c.name).slice(0,150),group,speed:c.speed,len:c.len,db:c.db,denoise:c.denoise,voice:c.voice,keys,audioIn:afIn(c),audioOut:afOut(c)})
    lane.clips.push(part)
    lanes.push(lane);ids.push(part.id)
 }
 if(!x.bin){c.group=group;c.muted=true}
 return {ids,lanes}
}

/** Identify only fully aligned groups. Independent edits must not cause other clips to unmute. */
export function pairedStems(p:Project,id:string){
 const s=active(p),hit=findClip(s,id)?.c
 if(!hit?.group)return
 const all=s.tracks.flatMap(t=>t.clips.filter(c=>c.group===hit.group&&c.start===hit.start&&c.len===hit.len&&c.speed===hit.speed).map(c=>({c,t,r:mediaBy(p,c.asset)?.separated})))
 const info=mediaBy(p,hit.asset)?.separated
 const batches=new Set(all.filter(v=>info?v.r?.batch===info.batch:v.r?.source===hit.asset).map(v=>v.r?.batch))
 if(batches.size!==1)return
 const batch=[...batches][0]
 const parts=all.filter(v=>v.r&&v.r.batch===batch)
 const ref=parts[0]?.r
 if(!ref||parts.length!==splitModes[ref.method].names.length||new Set(parts.map(q=>q.r!.index)).size!==parts.length)return
 const src=all.filter(q=>q.c.asset===ref.source&&parts.every(r=>Math.abs(Math.round(q.c.offset*48000)-Math.round(r.c.offset*48000)-r.r!.first)<=1))
 if(src.length!==1||(!info&&src[0].c!==hit))return
 const original=src[0],allClips=[original,...parts]
 return {original,parts,method:ref.method,locked:allClips.some(q=>q.t.locked||q.c.locked)}
}
export function listenOriginal(p:Project,id:string,original:boolean){
 const pair=pairedStems(p,id)
 assert(pair&&!pair.locked&&typeof original==='boolean','请保持分轨与原片对齐，解锁这些轨道后再切换')
 assert(original===pair.original.c.muted,'原声状态已经变化')
 const result:string[]=[]
 for(const {c} of pair.parts){
   if(original&&!c.muted){c.muted=true;c.muteForOriginal=true}
   if(!original&&c.muteForOriginal){c.muted=false;delete c.muteForOriginal}
   if(!original&&!c.muted)result.push(c.id)
 }
 pair.original.c.muted=!original
 return original?[pair.original.c.id]:result
}
