import {clamp} from './model'
/** Relative timestamp in seconds of each displayed packet, sorted after decode reordering. */
export type Table=Float64Array
export function timeIndex(t:Table|undefined,rate:number,time:number){
 if(!t?.length)return Math.max(0,Math.floor(time*rate+.000002))
 let lo=0,hi=t.length
 while(lo<hi){
   const mid=lo+((hi-lo)>>>1)
   if(t[mid]<=time+.000002)lo=mid+1;else hi=mid
 }
 return Math.max(0,lo-1)
}
export function atIndex(t:Table|undefined,rate:number,duration:number,i:number){
 if(t?.length)return i>=t.length?duration:t[Math.max(0,i)]
 return clamp(i/rate,0,duration)
}
export function milliseconds(time:number){
 const ms=Math.round(time*1000),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60
 return (h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0')
}

/** PTS may be rounded to a millisecond by Matroska and WebM muxers.
 * Give CFR packets at most half a clock tick of uncertainty, preserving
 * the actual presentation order of VFR footage. Unit: microseconds. */
export function frameBias(a:import('./model').Asset){
 const tick=a.tick
 if(a.vfr||!a.fps)return 1
 if(!tick||tick<=0||tick>.002)return a.warp||a.portrait||a.deform?502:1
 const period=1/(tick*a.fps)
 if(Math.abs(period-Math.round(period))<1e-6)return 1
 return Math.max(1,Math.min(1002,Math.ceil(tick*5e5)+2))
}
export function snapStamp(a:import('./model').Asset,seconds:number){
 if(!a.fps||a.vfr)return seconds
 const nearest=Math.round(seconds*a.fps)/a.fps
 return Math.abs(seconds-nearest)<=frameBias(a)/1e6?nearest:seconds
}
