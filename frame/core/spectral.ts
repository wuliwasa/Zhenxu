import {active,assert,clamp,findClip,makeClip,mediaBy,track,uid,type Asset,type Project,type Sequence,type Track} from './model'
import {afIn,afOut} from './sound'
import {streamInfo} from './channels'

export const sampleRate=48000
export const toSamples=(n:number)=>Math.round(n*sampleRate)
export const fftSizes=[512,1024,2048,4096,8192] as const
export type FFTSize=(typeof fftSizes)[number]
export const operations={gain:'选区增益',clean:'底噪消减',ess:'减轻齿音',hum:'电流声谐波'}
export type Method=keyof typeof operations
export const sides={both:'双声道',left:'左声道',right:'右声道',center:'中间声道',width:'侧面声道'}
export type Channel=keyof typeof sides
export type SpectralPoint=[number,number]
export type Brush={radius:number;time:number;line:SpectralPoint[]}
export type Span={a:number;b:number}
/** All positions refer to absolute samples on the original media at 48 kHz. */
export type Zone=Span&{op:Method;side:Channel;lo:number;hi:number;db:number;edge:number;fade:number;bias:number;mains:50|60;brush?:Brush;off?:boolean}
export type NoisePrint=Span&{auto:boolean}
export type Spectrum={size:FFTSize;zones:Zone[];print?:NoisePrint}
export type SpectralInfo={source:string;first:number;length:number;plan:Spectrum;peak:number;over:number}
export type SoundEdit={id:string;plan:Spectrum}
export const blankSpectrum=():Spectrum=>({size:2048,zones:[]})
export const fullZone=(op:Method,a:number,b:number):Zone=>({
 op,a,b,lo:0,hi:24000,side:'both',db:-12,edge:.12,fade:8,bias:0,mains:50,
 ...(op==='clean'?{db:-9,bias:2}:op==='ess'?{lo:4600,hi:11000,db:-7,bias:-10}:op==='hum'?{lo:20,hi:950,db:-24,edge:0}:{}) as Partial<Zone>
})
const bounded=(v:number,lo:number,hi:number)=>Number.isFinite(v)&&v>=lo&&v<=hi
const sample=(n:number)=>Number.isSafeInteger(n)&&bounded(n,0,1e7*sampleRate)
const span=(x:Span)=>x&&sample(x.a)&&sample(x.b)&&x.a<x.b
const hz=(v:number)=>bounded(v,0,24000)
export function validSpectrum(x:Spectrum){
 if(!x||!fftSizes.includes(x.size)||!Array.isArray(x.zones)||x.zones.length>200)return false
 if(x.print!=null&&(!span(x.print)||x.print.b-x.print.a>12*sampleRate||typeof x.print.auto!=='boolean'))return false
 let points=0
 for(const z of x.zones){
    if(!span(z)||typeof z.side!=='string'||!Object.hasOwn(sides,z.side)||typeof z.op!=='string'||!Object.hasOwn(operations,z.op))return false
    if(!hz(z.lo)||!hz(z.hi)||z.hi<=z.lo||!bounded(z.db,-90,z.op==='gain'?18:0)||!bounded(z.edge,0,.5)||!bounded(z.fade,0,500)||!bounded(z.bias,-48,18)||(z.mains!==50&&z.mains!==60)||z.off!=null&&typeof z.off!=='boolean')return false
    if(z.brush){
       const {line,radius,time}=z.brush
       if(!bounded(radius,4,12000)||!bounded(time,12,96000)||!Array.isArray(line)||!line.length||line.length>2048||(points+=line.length)>24000)return false
       if(!line.every(p=>Array.isArray(p)&&p.length===2&&sample(p[0])&&hz(p[1])))return false
    }
 }
 return true
}
export function validateSpectralAsset(a:Asset,p:Project){
 const r=a.restored
 if(!r)return
 const source=mediaBy(p,r.source)
 assert(source&&source.audio&&!source.restored&&a.kind==='audio'&&a.audio&&a.rate===sampleRate&&sample(r.first)&&sample(r.length)&&r.length>0&&Math.abs(a.duration*sampleRate-r.length)<2&&bounded(r.peak,0,1e9)&&Number.isSafeInteger(r.over)&&r.over>=0&&r.over<=2*r.length&&validSpectrum(r.plan),'频谱修音的参数或原片链接已失效')
}
export function brushZone(z:Zone,brush:Brush,range:Span):Zone{
 const x=brush.line.map(q=>q[0]),y=brush.line.map(q=>q[1])
 return {...z,a:clamp(Math.floor(Math.min(...x)-brush.time),range.a,range.b-1),b:clamp(Math.ceil(Math.max(...x)+brush.time),range.a+1,range.b),
    lo:Math.max(0,Math.min(...y)-brush.radius),hi:Math.min(24000,Math.max(...y)+brush.radius),brush}
}
export function pairedRepair(p:Project,s:Sequence,id:string){
 const c=findClip(s,id)?.c
 if(c?.type==='video'&&c.group&&c.muted){
   for(const t of s.tracks)for(const v of t.clips){
     if(v.type==='audio'&&v.group===c.group&&v.start===c.start&&v.len===c.len&&v.speed===c.speed){
       const old=mediaBy(p,v.asset)?.restored
       const same=old?.source===c.asset||v.audioOnly&&v.asset===c.asset
       if(same&&Math.abs((old?.first||0)+toSamples(v.offset)-toSamples(c.offset))<=1)return v.id
     }
   }
 }
 return id
}
export function soundSource(p:Project,id:string){
 const s=active(p),item=findClip(s,id)
 assert(item&&!item.track.locked&&!item.c.locked&&!item.c.freeze,'请选择一段未锁定、带声音的片段')
 const c=item.c,a=mediaBy(p,c.asset)
 assert(a?.audio&&c.type!=='text','这个片段没有原声')
 const prior=a.restored
 const source=prior?mediaBy(p,prior.source):a
 assert(source?.audio&&!source.restored&&!source.offline&&!source.changed,'请先重新连接修音前的原片')
 const first=toSamples(c.offset)+(prior?.first||0)
 const length=Math.max(1,Math.round(c.len*c.speed*sampleRate/s.fps))
 const channels=streamInfo(source)[0].channels
 const range={a:first,b:first+length}
 return {s,c,t:item.track,a,prior,source,first,length,channels,range}
}
export function soundPlan(p:Project,x:SoundEdit,reuse?:Track){
 const v=soundSource(p,x.id)
 assert(validSpectrum(x.plan),'频谱修音参数有误')
 const active=x.plan.zones.filter(z=>!z.off&&z.db!==0&&z.a<v.range.b&&z.b>v.range.a)
 assert(active.length,'请先在片段范围内添加处理')
 assert(!active.some(z=>z.op==='clean')||x.plan.print,'先在频谱上选一段底噪或使用自动学习')
 assert(v.channels!==1||!active.some(z=>z.side!=='both'),'单声道素材请使用全部声道处理')
 if(reuse)assert(v.s.tracks.includes(reuse)&&!reuse.locked&&reuse.type==='audio'&&v.c.type==='video','同步修音轨无效')
 assert(v.c.type!=='video'||!!reuse||v.s.tracks.length<128,'已达到轨道上限，请先释放一条音轨')
 return {...v,plan:x.plan}
}
export function installSound(p:Project,x:SoundEdit,asset?:Asset,reuse?:Track){
 const {s,a,c,t,source,first,length}=asset?soundPlan(p,x,reuse):soundSource(p,x.id)
 if(!asset){
    assert(a.restored&&c.type==='audio','这个声音片段没有可恢复的版本')
    c.asset=source.id;c.name=source.name;c.offset=first/sampleRate
    if(source.kind==='video')c.audioOnly=true
    else delete c.audioOnly
    return c.id
 }
 const info=asset.restored
 assert(info&&info.source===source.id&&info.first===first&&info.length===length&&JSON.stringify(info.plan)===JSON.stringify(x.plan),'修音结果与选段不符')
 validateSpectralAsset(asset,p)
 const cached=mediaBy(p,asset.id)
 if(cached)assert(cached.hash===asset.hash&&JSON.stringify(cached.restored)===JSON.stringify(info),'修音素材与工程中的同名编号冲突')
 else p.media.push(structuredClone(asset))
 if(c.type==='audio'){
   c.asset=asset.id;c.name=asset.name;c.offset=0;delete c.audioOnly
   return c.id
 }
 const group=c.group||uid()
 c.group=group
 const keys=c.keys.map(k=>({...structuredClone(k),x:.5,y:.5,rotation:0,scale:1,opacity:1}))
 const audio=makeClip(asset,c.start,s.fps,{group,speed:c.speed,len:c.len,db:c.db,denoise:c.denoise,voice:c.voice,keys,muted:c.muted,audioIn:afIn(c),audioOut:afOut(c)})
 const lane=reuse||track('audio',('修音 · '+t.name).slice(0,80))
 if(!reuse)Object.assign(lane,structuredClone({mix:t.mix,rack:t.rack,spatial:t.spatial,automation:t.automation,db:t.db,muted:t.muted}))
 c.muted=true
 lane.clips.push(audio)
 if(!reuse)s.tracks.push(lane)
 return audio.id
}
