
import {type OutputSettings,type Sequence,end} from './model'
import {activeStabilizer} from './steady'

export function deepAvailable(format:OutputSettings['format'],codec:OutputSettings['codec']){
 return format==='frames'||format==='png'||(format==='mov'||format==='mp4')&&codec==='hevc'||format==='mov'&&(codec==='prores'||codec==='prores4444')
}
export function deepNote(s:Sequence,lo:number,hi:number){
 const stages=new Set<string>()
 for(const t of s.tracks){
   if(t.type!=='video'||t.hidden&&!s.tracks.some(ref=>ref.matte?.source===t.id&&!ref.hidden))continue
   for(const c of t.clips){
     if(c.hidden||c.start>=hi||end(c)<=lo)continue
     if(activeStabilizer(c))stages.add('防抖')
     if(c.pins?.length)stages.add('四角透视')
   }
 }
 return stages.size?'使用'+[...stages].join('和')+'的图层使用 10 位双线性采样，动画与快门采样会增加导出时间。':''
}
