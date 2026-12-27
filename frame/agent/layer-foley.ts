import {promises as fs} from 'node:fs'
import path from 'node:path'
import {type Asset,type Project,type Sequence,type Clip,type Track,track,end,makeClip,clamp,uid,assert,lengthOf} from '../core/model'
import {mix0,mixOf} from '../core/sound'
import {probe,waveform,mediaFile} from '../desktop/media'
import {readJson} from '../desktop/system'
import {safeFolder} from '../desktop/guard'
import type {TimeStaging} from './retime'
import type {Job} from '../desktop/jobs'
import {type LayerOptions,foleyFor,bedSound,type Beat} from './layer-plan'

type Action='air'|'hit'
export type Cue={beat:Beat;start:number;power:number}
const names={air:'空气掠过',hit:'低频落点'}
const tag='帧序拟音'
/** Two unpitched, non-musical effects: filtered air and a damped impact.
 * Generate PCM only when a real cue has no matching selected sound. */
export function foleyPCM(kind:Action){
 const rate=48000,n=Math.round(rate*(kind==='air'?.62:.51))
 const out=Buffer.alloc(44+n*2)
 out.write('RIFF');out.writeUInt32LE(36+n*2,4);out.write('WAVEfmt ',8)
 out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(1,22);out.writeUInt32LE(rate,24)
 out.writeUInt32LE(rate*2,28);out.writeUInt16LE(2,32);out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(n*2,40)
 let seed=kind==='air'?18573:9457,slow=0,fast=0,low=0,peak=.00001
 const stream=new Float32Array(n)
 for(let i=0;i<n;i++){
   seed=(Math.imul(1664525,seed)+1013904223)>>>0
   const noise=seed/2147483648-1,t=i/rate,u=i/(n-1),crest=Math.exp(-Math.pow((t-.31)/(t<.31?.12:.074),2))
   slow+=.015*(noise-slow);fast+=(kind==='air'?.047+.19*crest:.33)*(noise-fast)
   low+=.005*(slow-low)
   const v=kind==='air'?(fast-slow+slow*2)*crest:
    (Math.sin(2*Math.PI*(42*t+2.6*(1-Math.exp(-t*42))))*.57+low*2)*Math.exp(-10*t)+fast*Math.exp(-96*t)+1.6*slow*Math.exp(-18*t)
   stream[i]=v*Math.min(1,t/.003,(1-u)*15);peak=Math.max(peak,Math.abs(stream[i]))
 }
 for(let i=0;i<n;i++)out.writeInt16LE(Math.round(26000*stream[i]/peak),44+i*2)
 return out
}
async function generated(p:Project,file:string,kind:Action,work:TimeStaging,j:Job){
 const folder=path.join(path.dirname(file),'拟音')
 await safeFolder(folder)
 const target=path.join(folder,names[kind]+'-'+uid()+'.wav')
 const handle=await fs.open(target,'wx')
 try{
   try{await handle.writeFile(foleyPCM(kind))}finally{await handle.close()}
   const a=await probe(target,j.signal)
   a.tag=tag;a.name=names[kind]+'.wav'
   j.check();work.added.push(a);p.media.push(a);return a
 }catch(e){await fs.unlink(target).catch(()=>{});throw e}
}
export async function peaksFor(a:Asset,j:Job){
 const prior=await readJson<number[]>(mediaFile(a,'wave'),[])
 return Array.isArray(prior)&&prior.length&&prior.length<=36002&&prior.every(n=>Number.isFinite(n)&&n>=0&&n<=255)?prior:waveform(a,j.signal)
}
export function separateOriginal(s:Sequence,t:Track,assets:Map<string,Asset>,pick:Set<string>|undefined,range?:[number,number]){
 // Moving audio from an automated track to a new fader would change the mix.
 if(t.muted||t.locked||t.automation||!!t.mix&&Object.keys(mix0).some(k=>mixOf(t)[k as keyof typeof mix0]!==mix0[k as keyof typeof mix0])||t.rack||t.spatial||t.dialogue||t.db!==0)return
 const lane=track('audio','同期原声')
 for(const c of t.clips){
   if(c.locked||c.hidden||c.muted||c.freeze||!assets.get(c.asset||'')?.audio||c.seam||c.joinTo||c.muteForOriginal||
      pick?.size&&!pick.has(c.id)||range&&(c.start<range[0]||end(c)>range[1]))continue
   if(lane.clips.some(x=>end(x)>c.start))continue
   const copy=structuredClone(c);copy.audioIn=c.audioIn??c.fadeIn;copy.audioOut=c.audioOut??c.fadeOut;copy.type='audio';copy.id=uid();copy.name=('原声 · '+c.name).slice(0,140)
   delete copy.optics;delete copy.rig;delete copy.roto;delete copy.shutter;delete copy.pins;delete copy.bindings;delete copy.steady
   delete copy.group;delete copy.wipeIn;delete copy.wipeOut
   lane.clips.push(copy);c.muted=true
 }
 if(!lane.clips.length)return
 const at=s.tracks.findIndex(t=>t.type==='audio')
 s.tracks.splice(at<0?s.tracks.length:at,0,lane)
 return lane
}
function free(t:Track,start:number,len:number){
 return !t.clips.some(c=>start<end(c)&&c.start<start+len)
}
export function addBed(s:Sequence,allowed:Asset[],opt:LayerOptions,range?:[number,number]){
 if(!opt.bed||s.tracks.some(t=>t.clips.length&&mixOf(t).role==='music'))return
 const a=allowed.find(bedSound)
 if(!a)return
 const start=range?.[0]??0,len=Math.min((range?.[1]??lengthOf(s))-start,Math.floor(a.duration*s.fps))
 if(len<s.fps*.5)return
 const t=track('audio','配乐');t.mix={...mix0,role:'music',duck:8}
 t.clips.push(makeClip(a,start,s.fps,{len,db:-18,fadeIn:Math.min(Math.round(.25*s.fps),Math.floor(len/3)),fadeOut:Math.min(Math.round(.55*s.fps),Math.floor(len/3))}))
 s.tracks.push(t);return t
}
const nearby=(s:Sequence,at:number,role:Action)=>s.tracks.some(t=>t.type==='audio'&&!t.muted&&(mixOf(t).role==='foley'||/音效|拟音|气流|卡扣|击打/.test(t.name))&&
  t.clips.some(c=>!c.muted&&at>=c.start-s.fps*.12&&at<end(c)+s.fps*.12&&
   (role==='air'?/掠|风|气|呼|过渡|air/i:/音效|拟音|击|卡|扣|响|hit/i).test(t.name+c.name)))
function fitSound(s:Sequence,t:Track,asset:Asset,role:Action,hit:number,peak:number,power:number,range?:[number,number]){
 const fps=s.fps,ideal=hit-Math.round(peak*fps)
 const lo=Math.max(0,range?.[0]||0),hi=Math.min(lengthOf(s),range?.[1]??Infinity)
 const start=Math.max(lo,ideal),offset=(start-ideal)/fps
 const len=Math.min(hi-start,Math.floor((asset.duration-offset)*fps),Math.ceil((role==='air'?1.15:1.35)*fps))
 if(len<Math.max(2,fps*.13)||hit<start||hit>=start+len||!free(t,start,len))return
 const fade=Math.max(1,Math.min(Math.floor(len*.25),Math.round(fps*.13)))
 const db=(role==='air'?-19:-16)+(power-.5)*6
 return makeClip(asset,start,fps,{name:(names[role]+' · '+asset.name.replace(/\.[a-z\d]+$/i,'')).slice(0,125),offset,len,db,
   audioIn:role==='air'||offset>0?Math.min(fade,Math.max(0,hit-start)):0,audioOut:fade,note:'分层精剪 · 声音峰值对齐 F'+hit})
}
export async function addFoley(p:Project,s:Sequence,allowed:Asset[],cues:Cue[],opt:LayerOptions,file:string,work:TimeStaging,job:Job,notes:string[],range?:[number,number]){
 if(!opt.foley)return
 const airs=track('audio','拟音 · 掠过'),hits=track('audio','拟音 · 落点')
 const offsets=new Map<Asset,number>()
 let made=0
 for(const role of ['air','hit'] as const){
   const t=role==='air'?airs:hits
   t.mix={...mix0,role:'foley',duck:5}
   const candidates=allowed.filter(a=>foleyFor(a)===role&&!a.reference&&a.tag!==tag)
   let fallback=opt.stock?[...allowed,...work.added].find(a=>a.tag===tag&&a.name===names[role]+'.wav'&&!a.offline&&!a.changed):undefined
   for(const [i,{beat:b,start,power}] of cues.entries()){
     const at=role==='air'?Math.max(start,b.at-Math.round(s.fps*.12)):b.at
     if(nearby(s,at,role)||role==='air'&&(b.kind==='speech'||opt.calm||i%2===1&&!opt.dense)||
       role==='hit'&&(b.kind==='speech'&&!opt.comic||opt.calm&&b.kind!=='mark'))continue
     await job.checkpoint()
     let a:Asset|undefined=candidates[i%candidates.length]
     if(!a&&!fallback&&opt.stock){
       const template={id:'check',duration:role==='air'?.62:.51,name:names[role],kind:'audio'} as Asset
       if(!fitSound(s,t,template,role,at,role==='air'?.31:.008,power,range))continue
       fallback=await generated(p,file,role,work,job);made++
     }
     a??=fallback
     if(!a)continue
     let peak=offsets.get(a)
     if(peak==null){
       if(a.tag===tag)peak=role==='air'?.31:.008
       else{
         const wave=await peaksFor(a,job)
         const limit=Math.min(wave.length,role==='air'?72:44)
         let n=0
         for(let k=1;k<limit;k++)if(wave[k]>wave[n])n=k
         if(!wave[n])continue
         peak=n/80
       }
       offsets.set(a,peak)
     }
     const effect=fitSound(s,t,a,role,at,peak,power,range)
     if(effect){work.dependencies.add(a.id);t.clips.push(effect)}
   }
   if(t.clips.length){assert(s.tracks.length<128,'无法增加拟音轨，请先整理轨道');s.tracks.push(t)}
 }
 if(airs.clips.length||hits.clips.length)notes.push('分轨拟音 · 掠过 '+airs.clips.length+' 处，落点 '+hits.clips.length+' 处。'+(made?'缺少的短音效已在本机合成 '+made+' 份 WAV。':''))
}
