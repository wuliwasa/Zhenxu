
import {handlesAt} from '../core/curve-math'
import {automationFilter,expression} from './automation'
import {type Mixer,type Interval,stereo,afIn,afOut} from '../core/sound'
import {type Sequence,type Clip,gain,Track} from '../core/model'
const n=(x:number)=>String(+x.toFixed(8))
/** Applies bus processing once per track to the sum of its overlapping clips. */
export function channelFx(s:Sequence,t:Track,m:Mixer,ranges:Interval[],lo:number,hi:number){
 const out:string[]=[]
 if(m.highpass>0)out.push('highpass=precision=f64:f='+n(m.highpass))
 if(m.lows)out.push('bass=precision=f64:f=120:g='+n(m.lows))
 if(m.mids)out.push('equalizer=precision=f64:f=1800:width_type=q:width=1:g='+n(m.mids))
 if(m.highs)out.push('treble=precision=f64:f=6000:g='+n(m.highs))
 if(out.length)out.unshift('aformat=sample_fmts=fltp:channel_layouts=stereo')
 if(m.compression>1)out.push('acompressor=threshold=0.1258925:ratio='+n(m.compression)+':attack=12:release=170:knee=2:makeup=1')
 const automation=automationFilter(t.automation,m.pan,s.fps,lo,hi)
 if(automation)out.push(automation)
 else if(m.pan){
   const [l,r]=stereo(m.pan)
   out.push(`pan=stereo|c0=${n(l)}*c0|c1=${n(r)}*c1`)
 }
 const duck=m.role!=='voice'&&m.duck?ranges.filter(([a,b])=>a-.12*s.fps<hi&&b+.32*s.fps>lo):[]
 if(duck.length){
   const points=duck.flatMap(([a,b])=>[{f:a-.12*s.fps,v:1},{f:a,v:gain(-m.duck)},{f:b,v:gain(-m.duck)},{f:b+.32*s.fps,v:1}])
   const envelope=expression(points,s.fps,lo,hi)
   out.push(`aeval=exprs='val(0)*${envelope}|val(1)*${envelope}':channel_layout=stereo`)
 }
 if(t.db)out.push('volume='+n(gain(t.db)))
 return out
}
export function measure(line:string,result:{lufs?:number;peak?:number;lra?:number}){
 const integrated=/\bI:\s*([+-]?[\d.]+) LUFS/.exec(line)
 const peak=/Peak:\s*([+-]?[\d.]+) dBFS/.exec(line)
 const lra=/LRA:\s*([+-]?[\d.]+) LU\b/.exec(line)
 if(integrated)result.lufs=Number(integrated[1])
 if(peak)result.peak=Number(peak[1])
 if(lra)result.lra=Number(lra[1])
}

/** Evaluate clip volume and fades in the source clip's original sample domain.
 * Video segmentation, camera sampling density and arbitrary IO packet lengths must have no impact. */
export function clipFx(c:Clip,fps:number,lo:number,hi:number){
 const out:string[]=[]
 const base=Math.round(lo/fps*48000)
 const rel=(f:number)=>Math.round((c.start+f)/fps*48000)-base
 const levels=c.keys.map((x,i)=>({f:c.start+x.f,v:x.db,arc:x.arcs?.db&&c.keys[i+1]?handlesAt(x,c.keys[i+1],'db'):undefined,ease:x.ease==='hold'?undefined:x.ease,mode:x.ease==='hold'?'hold' as const:undefined}))
 const volume=levels.length?expression(levels,fps,lo,hi):n(c.db)
 const factors:string[]=[]
 if(!Number.isFinite(Number(volume)))factors.push(`if(lte(st(0,${volume}),-60),0,pow(10,ld(0)/20))`)
 else if(Number(volume))out.push('volume='+n(gain(Number(volume))))
 const left=afIn(c),right=afOut(c)
 if(left&&lo<c.start+left)factors.push(`clip((n-(${rel(0)}))/${rel(left)-rel(0)},0,1)`)
 if(right&&hi>c.start+c.len-right)factors.push(`clip((${rel(c.len)}-n)/${rel(c.len)-rel(c.len-right)},0,1)`)
 if(factors.length)out.push(`aeval=exprs='val(0)*${factors.join('*')}|val(1)*${factors.join('*')}':channel_layout=stereo`)
 return out
}
export function masterFx(s:Sequence,samples:number,dry=false,surround=false,foldDown=false){
 const post=dry?'':`volume=${n(gain(s.masterDb))},alimiter=limit=0.98:level=0:latency=1,`
 const down=surround&&foldDown?'pan=stereo|FL=FL+0.7071067812*FC+0.7071067812*BL|FR=FR+0.7071067812*FC+0.7071067812*BR,':''
 return 'aformat=channel_layouts='+(surround?'5.1':'stereo')+','+down+post+`apad=whole_len=${samples},atrim=end_sample=${samples},asetpts=N/SR/TB`
}
