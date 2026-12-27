
import {type Project,type Sequence,type OutputSettings,type Report,lengthOf,assert,end,sorted,clamp,usableName,uid} from './model'
import {deepAvailable} from './depth'
export type Preset={key:string;label:string;options:OutputSettings}
export type BatchMode='full'|'points'|'marks'|'shots'|'selection'
export type BatchRequest={sequences:string[];presets:Preset[];mode:BatchMode;folder:string;pattern:string;selection?:string[]}
export type Piece={name:string;sequence:string;lo:number;hi:number;preset:Preset;label:string;seconds:number}
export type BatchRow=Piece&{fingerprint:string;state:'pending'|'running'|'failed'|'done';detail?:string;files?:string[]}
export type BatchState={rows:BatchRow[];folder:string;revision:number;message?:string}
export const templates:Preset[]=[
 ['publish','高清交付',{sidecar:true}],
 ['preview','720p 审片',{quality:'review',height:720,bitrate:4500,audioRate:128}],
 ['social','竖横屏发布 1080p',{height:1080,normalize:-14,bitrate:15000,audioRate:256,sidecar:true}],
 ['clean','无字幕净版',{subs:false,quality:'master'}],
 ['hevc','HEVC 高画质',{codec:'hevc',quality:'master'}],
 ['main10','HEVC Main 10',{codec:'hevc',quality:'master',deep:true}],
 ['prores','ProRes 422 HQ',{format:'mov',codec:'prores',deep:true,quality:'master'}],
 ['alpha','ProRes 4444 透明',{format:'mov',codec:'prores4444',deep:true,quality:'master',alpha:true}],
 ['webm','WebM 网络版',{format:'webm'}],
 ['stereo','WAV 混音',{format:'wav'}],
 ['stems','WAV 分轨',{format:'wav',stems:true}],
 ['subtitle','SRT 字幕',{format:'srt'}],
 ['poster','首帧 PNG',{format:'png'}],
 ['frames','PNG 透明序列',{format:'frames',alpha:true}],
 ['rgba16','PNG 16 位透明序列',{format:'frames',deep:true,alpha:true}],
 ['multi','MOV 多音轨',{format:'mov',codec:'prores',deep:true,quality:'master',mux:true}]
].map(([key,label,options])=>({key:key as string,label:label as string,options:{format:'mp4',codec:'auto',quality:'high',subs:true,qc:true,...(options as object)}}))
export function cleanPreset(x:Preset):Preset{
 assert(/^[a-z0-9_-]{1,40}$/i.test(x?.key)&&typeof x.label==='string'&&x.label.trim().length>0&&x.label.length<=48,'请给导出预设取一个简短名称')
 const o=x.options
 assert(o&&['mp4','mov','wav','webm','png','frames','srt'].includes(o.format)&&['auto','h264','hevc','cpu','prores','prores4444'].includes(o.codec)&&['review','high','master'].includes(o.quality),'无效的导出预设')
 const bounds=(v:number|undefined,min:number,max:number)=>Number.isFinite(v)&&Number.isInteger(v)&&v!>=min&&v!<=max?v:undefined
 return {key:x.key,label:x.label.trim(),options:{deep:!!o.deep&&deepAvailable(o.format,o.codec),format:o.format,quality:o.quality,foldDown:!!o.foldDown&&!o.surround&&!o.silent&&!o.stems&&['mp4','mov','wav','webm'].includes(o.format),surround:!!o.surround&&!o.silent&&!o.stems&&['mp4','mov','wav','webm'].includes(o.format),codec:o.codec,height:bounds(o.height,0,8192),bitrate:bounds(o.bitrate,200,400000),audioRate:bounds(o.audioRate,64,320),gop:bounds(o.gop,1,600),
  subs:!!o.subs,qc:!!o.qc,alpha:!!o.alpha,silent:!!o.silent,mux:!!o.mux&&!o.silent&&['mp4','mov'].includes(o.format),stems:!!o.stems&&o.format==='wav',sidecar:!!o.sidecar,normalize:[-14,-16,-18,-23].includes(o.normalize||0)?o.normalize:undefined}}
}
export const presetDetail=(v:OutputSettings)=>{
 if(v.format==='srt')return 'SRT · UTF-8'
 if(v.format==='wav')return 'PCM 24 位 · 48 kHz'+(v.stems?' · 分轨':v.surround?' · 5.1 总混':v.foldDown?' · 折叠立体声':' · 立体声')
 if(v.format==='png')return 'PNG · 原尺寸'+(v.deep?' · 16 位':'')+(v.alpha?' · 透明':'')
 if(v.format==='frames')return 'PNG 序列'+(v.deep?' · 16 位':'')+(v.alpha?' · 透明':'')
 return [v.format.toUpperCase(),v.format==='webm'?'VP9':v.codec==='hevc'?'HEVC':v.codec==='prores'?'422 HQ':v.codec==='prores4444'?'4444':'H.264',v.deep?'10 位合成':'',v.height?v.height+'p':'原尺寸',v.bitrate?v.bitrate/1000+' Mbps':'',v.silent?'无声':v.normalize?v.normalize+' LUFS':'',v.subs?'':'净版',v.mux?'多音轨':'',v.surround?'5.1 总混':v.foldDown?'折叠立体声':''].filter(Boolean).join(' · ')
}
export const batchTitle='{时间线} - {预设} - {编号}'
export function queuePieces(p:Project,request:BatchRequest){
 const {mode,selection=[],pattern}=request
 assert(typeof pattern==='string'&&pattern.length<=120&&['full','points','marks','shots','selection'].includes(mode),'命名或导出范围不正确')
 assert(request.sequences.length&&request.presets.length,'请勾选时间线和交付格式')
 const presets=request.presets.map(cleanPreset)
 const pieces:Piece[]=[]
 const names=new Set<string>()
 for(const id of new Set(request.sequences)){
   const s=p.sequences.find(s=>s.id===id)
   assert(s&&lengthOf(s)>0,'指定时间线不存在或没有片段')
   const total=lengthOf(s)
   const ranges:{lo:number;hi:number;label:string}[]=[]
   if(mode==='marks'){
     const labels=new Map(s.marks.filter(m=>!m.resolved&&m.frame<total&&m.kind==='note').map(m=>[m.frame,m.text]))
     if(!labels.has(0))labels.set(0,'开头')
     const starts=[...labels.keys()].sort((a,b)=>a-b)
     starts.forEach((lo,i)=>ranges.push({lo,hi:starts[i+1]??total,label:labels.get(lo)!.slice(0,48)}))
   }else if(mode==='shots'||mode==='selection'){
     const track=[...s.tracks].reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>!c.hidden&&!c.adjustment&&!c.repair))
     const clips=mode==='shots'?track?.clips.filter(c=>!c.hidden&&!c.adjustment&&!c.repair)||[]:s.tracks.flatMap(t=>t.clips.filter(c=>selection.includes(c.id)))
     assert(clips.length,'「'+s.name+'」没有指定的片段')
     const same=new Set<string>()
     for(const c of sorted([...clips])){
       const k=c.start+'/'+c.len
       if(!same.has(k))ranges.push({lo:c.start,hi:end(c),label:c.name.slice(0,48)})
       same.add(k)
     }
   }else ranges.push({lo:mode==='points'?(s.in||0):0,hi:mode==='points'?Math.min(s.out??total,total):total,label:s.name})
   for(const [part,{lo,hi,label}] of ranges.entries()){
     assert(lo>=0&&hi>lo&&hi<=total,'请检查「'+s.name+'」的出入点')
     for(const preset of presets){
       const vars:Record<string,string>={'工程':p.name,'时间线':s.name,'预设':preset.label,'编号':String(part+1).padStart(3,'0'),'区段':label,'版本':'v'+p.revision}
       const raw=(pattern.trim()||batchTitle).replace(/\{(工程|时间线|预设|编号|区段|版本)\}/g,(_,k)=>vars[k]).trim()
       let name=usableName(raw).slice(0,76)
       if(names.has(name.toLowerCase()+'.'+preset.options.format))name+=' - '+(pieces.length+1)
       names.add(name.toLowerCase()+'.'+preset.options.format)
       const actual=preset.options.format==='png'?lo+1:hi
       pieces.push({name,sequence:id,lo,hi:actual,preset,label,seconds:(actual-lo)/s.fps})
       if(pieces.length>500)throw Error('一次队列最多 500 项，请减少时间线、区段或格式数量。')
     }
   }
 }
 return pieces
}
