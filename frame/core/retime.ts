
import {Asset,Clip,clamp,Project,mediaBy,assert} from './model'
export type SpeedPoint=[number,number]
export const interpolation={hold:'重复帧',blend:'帧混合',flowFast:'光流 · 快速',flow:'光流 · 精细'}
export type Interpolation=keyof typeof interpolation
export type Warp={pitch?:boolean;method?:Interpolation;source:string;first:number;span:number;seconds:number;reverse:boolean;curve:SpeedPoint[];fps:number}
export type WarpOptions={takeRate?:boolean;pitch?:boolean;method?:Interpolation;curve:SpeedPoint[];reverse:boolean;ripple:boolean;reset?:boolean}
export const speedPresets:Record<string,SpeedPoint[]>={
 '匀速':[[0,1],[1,1]],
 '快慢快':[[0,3],[.14,2],[.38,.38],[.6,.38],[.86,2],[1,3]],
 '冲刺':[[0,.5],[.26,.5],[.51,4],[.65,4],[.85,.68],[1,.68]],
 '子弹时间':[[0,1.5],[.18,1.5],[.32,.18],[.68,.18],[.82,1.5],[1,1.5]],
 '驶入':[[0,4],[.27,2.3],[.57,.75],[1,.35]],
 '加速离场':[[0,.5],[.45,1],[.8,2.4],[1,5]],
 '两次节拍':[[0,1],[.18,3],[.35,.6],[.5,.5],[.69,3],[.9,.5],[1,1]]
}
export function validCurve(c:SpeedPoint[]){
 return Array.isArray(c)&&c.length>=2&&c.length<=16&&c[0]?.[0]===0&&c.at(-1)?.[0]===1&&c.every((p,i)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[1]>=.1&&p[1]<=8&&(!i||p[0]>c[i-1][0]+1e-7))
}
export function validWarp(w:Warp){
 return w&&(w.pitch===undefined||typeof w.pitch==='boolean')&&(w.method===undefined||typeof w.method==='string'&&Object.hasOwn(interpolation,w.method))&&validCurve(w.curve)&&typeof w.reverse==='boolean'&&[w.first,w.span,w.seconds,w.fps].every(Number.isFinite)&&w.first>=0&&w.first<864000&&w.span>0&&w.span<=864000&&w.seconds>0&&w.seconds<=864000&&w.fps>=1&&w.fps<=120
}
export function speedAt(c:SpeedPoint[],x:number){
 for(let i=1;i<c.length;i++)if(x<=c[i][0]){
  const [x0,y0]=c[i-1],[x1,y1]=c[i]
  return y0+(y1-y0)*clamp((x-x0)/(x1-x0),0,1)
 }
 return c.at(-1)![1]
}
/** Normalized integral of the piecewise linear playback rate, including fractional boundaries. */
export function area(c:SpeedPoint[],x=1){
 let z=0
 for(let i=1;i<c.length;i++){
  const [x0,y0]=c[i-1],[x1,y1]=c[i]
  if(x<=x1){const d=clamp(x-x0,0,x1-x0);return z+d*(y0+(y1-y0)*d*.5/(x1-x0))}
  z+=(y0+y1)*(x1-x0)*.5
 }
 return z
}
export function invertArea(c:SpeedPoint[],v:number){
 let prev=0
 for(let i=1;i<c.length;i++){
  const [x0,y0]=c[i-1],[x1,y1]=c[i],step=(y1+y0)*(x1-x0)*.5
  if(v<=prev+step){
   const d=Math.max(0,v-prev)
   return x0+2*d/(y0+Math.sqrt(Math.max(0,y0*y0+2*(y1-y0)*d/(x1-x0))))
  }
  prev+=step
 }
 return 1
}
export function sliceCurve(c:SpeedPoint[],lo:number,hi:number):SpeedPoint[]{
 const out:SpeedPoint[]=[[0,speedAt(c,lo)]]
 for(const [x,v] of c)if(x>lo+1e-6&&x<hi-1e-6)out.push([(x-lo)/(hi-lo),v])
 out.push([1,speedAt(c,hi)])
 return out
}
export function originalRange(p:Project,c:Clip,fps:number){
 const a=mediaBy(p,c.asset)
 if(!a||c.freeze||a.kind==='image')throw Error('请选择视频或声音片段')
 const map=a.warp
 if(map){
  const source=mediaBy(p,map.source)
  if(!source)throw Error('找不到变速前的原片')
  const lo=clamp(c.offset/map.seconds,0,1),hi=clamp((c.offset+c.len*c.speed/fps)/map.seconds,0,1)
  const p0=area(map.curve,lo)/area(map.curve),p1=area(map.curve,hi)/area(map.curve)
  return {source,first:map.first+map.span*(map.reverse?1-p1:p0),span:map.span*(p1-p0),curve:sliceCurve(map.curve,lo,hi),method:map.method||'hold',pitch:!!map.pitch,reverse:map.reverse}
 }
 return {source:a,first:c.offset,span:Math.min(a.duration-c.offset,c.len*c.speed/fps),curve:speedPresets['匀速'],method:'hold' as Interpolation,pitch:false,reverse:false}
}
export function combinedRate(curve:SpeedPoint[],speed:number):SpeedPoint[]{
 const combined:SpeedPoint[]=curve.map(([x,v])=>[x,speed*v])
 assert(validCurve(combined),'匀速与曲线叠加后超出 0.1 到 8 倍，请先在时间属性中恢复 1 倍速度。')
 return combined
}
export function makeWarp(p:Project,c:Clip,fps:number,opts:WarpOptions):{source:Asset;warp:Warp;len:number}{
 const {source,first,span}=originalRange(p,c,fps)
 assert(source&&!source.offline&&!source.changed&&span>.0001&&first+span<=source.duration+.0001,'原片不可用或范围已变，请先检查素材')
 const curve=opts.reset?speedPresets['匀速']:opts.curve
 assert(validCurve(curve),'请使用 2 至 16 个变速点，速度范围为 0.1 至 8 倍')
 const frames=Math.max(1,Math.round(span*fps/area(curve))),seconds=frames/fps
 const warp:Warp={source:source.id,first,span,seconds,curve,reverse:opts.reset?false:opts.reverse,fps}
 if(opts.method&&opts.method!=='hold'&&source.kind==='video'&&!opts.reset)warp.method=opts.method
 if(source.audio&&opts.pitch===true&&!opts.reset)warp.pitch=true
 assert(validWarp(warp),'片段时长或变速参数有误')
 return {source,warp,len:Math.max(1,Math.round(seconds*fps/(opts.takeRate?1:c.speed)))}
}
export function originalTime(map:Warp,outputSeconds:number){
 const v=area(map.curve,clamp(outputSeconds/map.seconds,0,1))/area(map.curve)
 return map.first+map.span*(map.reverse?1-v:v)
}

/** Media time of the decoded forward frame, including frame-order reversal. */
export function cameraTime(a:Asset|undefined,sec:number){
 if(!a?.warp)return sec
 const w=a.warp
 const i=clamp(Math.floor(sec*w.fps+1e-5),0,Math.round(w.seconds*w.fps)-1)
 const t=w.reverse?w.seconds-(i+1)/w.fps:i/w.fps
 return w.first+w.span*area(w.curve,clamp(t/w.seconds,0,1))/area(w.curve)
}
export function mediaTime(a:Asset|undefined,sec:number){
 if(!a?.warp)return sec
 const w=a.warp
 const t=invertArea(w.curve,(sec-w.first)/w.span*area(w.curve))*w.seconds
 if(sec<w.first-.00001||sec>w.first+w.span+.00001)return -Infinity
 return w.reverse?w.seconds-1/w.fps-t:t
}
