
import {clamp,end,gain,Track,Sequence,Clip,Project,type Asset} from './model'

export type Mixer={role:'source'|'voice'|'music'|'foley'; pan:number; lows:number; mids:number; highs:number; highpass:number; compression:number; duck:number}
export const mix0:Mixer={role:'source',pan:0,lows:0,mids:0,highs:0,highpass:0,compression:0,duck:0}
export const mixOf=(t:Track):Mixer=>({...mix0,...(t.name==='配乐'?{role:'music' as const}:{}),...t.mix})
export const mixerNames:Record<Mixer['role'],string>={source:'原声',voice:'人声',music:'配乐',foley:'音效'}
export const presets:{label:string;data:Partial<Mixer>}[]=[
 {label:'清晰对白',data:{role:'voice',highpass:80,lows:-2,mids:2,highs:1,compression:3}},
 {label:'低沉旁白',data:{role:'voice',highpass:58,lows:2.5,mids:1,highs:-1,compression:2.4}},
 {label:'去除低频',data:{highpass:125,lows:-2}},
 {label:'配乐避让',data:{role:'music',duck:12}},
 {label:'环境氛围',data:{role:'foley',highpass:45,mids:-3,highs:1}},
]
export const mixLimits={pan:[-1,1],lows:[-18,18],mids:[-18,18],highs:[-18,18],highpass:[0,500],compression:[0,12],duck:[0,36]}
export function validMixer(m:any){
  return !m||typeof m==='object'&&Object.hasOwn(mixerNames,m.role)&&Object.entries(mixLimits).every(([k,[l,h]])=>Number.isFinite(m[k])&&m[k]>=l&&m[k]<=h)
}
export type Interval=[number,number]
export type Activity={asset:string;key:string;source:'words'|'level';from:number;to:number;timing:Interval[]}
export function validActivity(list?:Activity[]){
 if(list==null)return true
 return Array.isArray(list)&&list.length<=20000&&list.every(a=>a&&typeof a.asset==='string'&&a.asset.length<=100&&typeof a.key==='string'&&a.key.length<=100&&['level','words'].includes(a.source)&&Number.isFinite(a.from)&&Number.isFinite(a.to)&&a.from>=0&&a.to>a.from&&a.to<=1e7&&Array.isArray(a.timing)&&a.timing.length<=50000&&a.timing.every((v,i)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]>=a.from&&v[0]<v[1]&&v[1]<=a.to&&(!i||v[0]>=a.timing[i-1][1])))
}
export const speaking=(c:Clip)=>!c.muted&&!c.freeze&&(c.keys.length?c.keys.some(k=>k.db>-60):c.db>-60)
export const audioKey=(a:Asset)=>a.sample||a.hash
export function speakRanges(p:Project,s:Sequence):Interval[]{
  const audio=new Map(p.media.filter(a=>a.audio).map(a=>[a.id,a]))
  const spans:Interval[]=[]
  for(const t of s.tracks){
    if(t.muted||t.db<=-60||mixOf(t).role!=='voice')continue
    const maps=new Map<string,Activity[]>()
    for(const row of t.dialogue||[]){
      if(!maps.has(row.asset))maps.set(row.asset,[])
      maps.get(row.asset)!.push(row)
    }
    for(const c of t.clips){
      const a=audio.get(c.asset!)
      if(!a||!speaking(c))continue
      const x=c.offset,y=Math.min(a.duration,x+c.len*c.speed/s.fps)
      const clip=(t:number)=>clamp(c.start+(t-x)*s.fps/c.speed,c.start,end(c))
      const map=maps.get(a.id)?.find(row=>row.key===audioKey(a)&&row.from<=x+.0001&&row.to>=y-.0001)
      if(!map){spans.push([c.start,end(c)]);continue}
      const ys=map.timing
      let lo=0,hi=ys.length
      while(hi>lo){const mid=(lo+hi)>>>1;if(ys[mid][1]<=x)lo=mid+1;else hi=mid}
      for(let i=lo;i<ys.length&&ys[i][0]<y;i++){
         const u=clip(ys[i][0]),v=clip(ys[i][1]);if(v>u+.005)spans.push([u,v])
      }
    }
  }
  spans.sort((a,b)=>a[0]-b[0])
  const out:Interval[]=[]
  for(const [inF,outF] of spans){
    const prev=out.at(-1)
    if(prev&&prev[1]+.45*s.fps>inF)prev[1]=Math.max(prev[1],outF)
    else out.push([inF,outF])
  }
  return out
}
export const afIn=(c:Clip)=>c.audioIn??c.fadeIn
export const afOut=(c:Clip)=>c.audioOut??c.fadeOut
export function audioFade(c:Clip,f:number){
 const i=afIn(c),o=afOut(c)
 return (i?clamp(f/i,0,1):1)*(o?clamp((c.len-f)/o,0,1):1)
}
export const stereo=(pan:number)=>[Math.cos(Math.max(0,pan)*Math.PI/2),Math.cos(Math.min(0,pan)*Math.PI/2)]
export function ducking(m:Mixer,f:number,s:Sequence,ranges:Interval[]){
 if(m.role==='voice'||!m.duck)return 1
 const reduced=gain(-m.duck)
 for(const [a,b] of ranges){
  if(f<a-.12*s.fps)break
  if(f<b+.32*s.fps)return 1-(1-reduced)*clamp(Math.min(1+(f-a)/s.fps/.12,1+(b-f)/s.fps/.32),0,1)
 }
 return 1
}
export function audible(p:Project,t:Track){
  return t.type!=='text'&&t.clips.some(c=>p.media.some(a=>c.asset===a.id&&a.audio)&&!c.muted&&((!c.keys.length&&c.db>-60)||c.keys.some(k=>k.db>-60)))
}
