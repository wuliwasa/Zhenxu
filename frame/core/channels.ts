import {type Asset,type Project,type Clip,active,findClip,mediaBy,assert,clamp,type Key,makeClip,track,uid} from './model'
import {homeField,speakers} from './spatial'
import {type Mixer,mix0,afIn,afOut} from './sound'
export type AudioStream={block?:number;priming?:number;codec:string;name:string;language:string;channels:number;layout:string;rate:number;offset:number;duration:number;default:boolean}
export type ChannelChoice={assign51?:boolean;stream:number;channel:number;pan?:number;role?:Mixer['role'];name?:string;muted?:boolean}
export type ChannelRequest={id:string;asset:string;at?:number;choices:ChannelChoice[];link?:boolean;mute?:boolean;bin?:boolean}
export type StemInfo={stream:number;channel:number;first:number;source:string}
export function streamInfo(a:Asset):AudioStream[]{
 return a.streams?.length?a.streams:a.audio?[{codec:a.acodec,name:'',language:'',channels:2,layout:'',rate:a.rate,offset:0,duration:a.duration,default:true}]:[]
}
const layouts:Record<string,string[]>={
 mono:['单声道'],stereo:['左','右'],'2.1':['左','右','低频'],'3.0':['左','右','中置'],'quad':['左','右','左后','右后'],
 '5.1':['左','右','中置','低频','左后','右后'],'5.1(side)':['左','右','中置','低频','左环绕','右环绕'],
 '7.1':['左','右','中置','低频','左后','右后','左环绕','右环绕']
}
export const canSplit51=(s:AudioStream)=>s.channels===6&&(s.layout==='5.1'||s.layout==='5.1(side)')
export function channelName(a:AudioStream,channel:number){
 if(channel<0)return a.channels>2?'缩混立体声':a.channels===1?'单声道':'立体声'
 const labels=layouts[a.layout]||layouts[a.channels===2?'stereo':a.channels===1?'mono':'']
 return labels?.[channel]||'声道 '+(channel+1)
}
export function channelTitle(a:AudioStream,n:number,ch:number){
 return ['A'+(n+1),a.name||a.language,channelName(a,ch)].filter(Boolean).join(' · ').slice(0,88)
}
export function validateStreams(a:Asset){
 const streams=a.streams
 if(streams!==undefined&&(!Array.isArray(streams)||streams.length>256||!streams.every(x=>x&&(x.block===undefined||Number.isSafeInteger(x.block)&&x.block>=64&&x.block<=65536)&&(x.priming===undefined||Number.isSafeInteger(x.priming)&&x.priming>=0&&x.priming<1e7)&&Number.isInteger(x.channels)&&x.channels>0&&x.channels<=256&&Number.isFinite(x.rate)&&x.rate>=0&&x.rate<1e7&&Number.isFinite(x.offset)&&Math.abs(x.offset)<1e7&&Number.isFinite(x.duration)&&x.duration>=0&&x.duration<1e7&&typeof x.default==='boolean'&&[x.codec,x.language,x.layout,x.name].every(v=>typeof v==='string'&&v.length<256))))return false
 if(a.stem){const x=a.stem;if(a.kind!=='audio'||typeof x.source!=='string'||x.source.length>60||!Number.isInteger(x.channel)||x.channel< -1||x.channel>255||!Number.isInteger(x.stream)||x.stream<0||x.stream>255||!Number.isFinite(x.first)||x.first<0)return false}
 return true
}
export function planChannels(p:Project,x:ChannelRequest){
 const s=active(p),hit=x.id?findClip(s,x.id):undefined
 if(x.id)assert(hit&&!hit.c.freeze&&!hit.c.locked&&!hit.track.locked&&hit.c.asset===x.asset,'请选择未锁定、带声音的片段')
 const a=mediaBy(p,x.asset),c=hit?.c
 assert(a?.audio&&!a.changed&&!a.offline,'原片缺少音频，或需重新连接')
 const streams=streamInfo(a),choices=x.choices
 assert(Array.isArray(choices)&&choices.length>0&&choices.length<=32,'每次可提取 1 至 32 个声道或音轨')
 assert(x.bin||s.tracks.length+choices.length<=128,'轨道数量超出 128 条，请减少提取数或仅存入素材库')
 const used=new Set<string>()
 for(const row of choices){
   const i=row.stream,k=row.channel
   assert(Number.isInteger(i)&&i>=0&&!!streams[i]&&Number.isInteger(k)&&k>=-1&&k<streams[i].channels,'音轨或声道不存在')
   assert(row.assign51==null||typeof row.assign51==='boolean'&&(!row.assign51||canSplit51(streams[i])&&k>=0),'该素材无法自动分配环绕声道')
   const token=i+':'+k
   assert(!used.has(token),'重复选择了同一声道');used.add(token)
   assert((row.name==null||typeof row.name==='string'&&row.name.length<=100)&&(row.pan==null||Number.isFinite(row.pan)&&row.pan>=-1&&row.pan<=1)&&(row.muted==null||typeof row.muted==='boolean')&&(!row.role||['source','music','voice','foley'].includes(row.role)),'声道设置不正确')
 }
 const first=c?.offset||0,speed=c?.speed||1,start=c?.start??Math.max(0,Math.round(x.at??0)),len=c?.len??Math.max(1,Math.round(a.duration*s.fps))
 assert(Number.isSafeInteger(start)&&start>=0&&start<1e8,'音轨起点越界')
 const samples=Math.max(1,Math.round((c?len*speed/s.fps:a.duration)*48000))
 return {a,c,streams,start,len,first,speed,samples,choices}
}
export function installChannels(p:Project,x:ChannelRequest,assets:Asset[]){
 const s=active(p),{c,streams,choices,start,len,speed}=planChannels(p,x)
 assert(assets.length===choices.length,'新生成的音轨数量有误')
 p.media.push(...structuredClone(assets))
 const ids:string[]=[]
 if(x.bin)return ids
 const group=c&&x.link?c.group||uid():undefined
 if(c&&x.mute)c.muted=true
 if(c&&group)c.group=group
 const eq=c?.keys.map(k=>({...k,x:.5,y:.5,scale:1,opacity:1,rotation:0}))
 for(let i=0;i<choices.length;i++){
   const r=choices[i],a=assets[i],name=r.name?.trim()||channelTitle(streams[r.stream],r.stream,r.channel)
   const t=track('audio',name)
   t.mix={...mix0,pan:r.pan??0,role:r.role||'source'}
   if(r.assign51)t.spatial={...homeField,mode:speakers[r.channel]}
   t.muted=!!r.muted
   const source=r.stream===0&&c
   const extra=source?{db:c!.db,voice:c!.voice,denoise:c!.denoise,keys:structuredClone(eq||[]),audioIn:afIn(c!),audioOut:afOut(c!)}:{}
   const z=makeClip(a,start,s.fps,{name,speed,len,group,...extra})
   t.clips.push(z);s.tracks.push(t);ids.push(z.id)
 }
 return ids
}
