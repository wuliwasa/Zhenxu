import {soundSeek} from './audio-seek'
import {ff} from './system'
import {inputArgs} from './media'
import {type Asset,assert} from '../core/model'
import {hz,pageSize} from '../core/preview'

const active=new Set<AbortController>()
export function clearAudio(){
  for(const c of active)c.abort()
  active.clear()
}
// Preroll both packet boundaries and the resampler. Preserve track start PTS
// and the same mono/downmix rule as the final renderer.
export async function audioPage(a:Asset|undefined,page:number){
 assert(a?.audio&&!a.offline&&!a.changed&&Number.isSafeInteger(page)&&page>=0&&page*pageSize/hz<a.duration+.5,'音频位置无效')
 assert(active.size<8,'预览音频队列已满')
 const ctl=new AbortController()
 active.add(ctl)
 try{
   const first=page*pageSize,seek=Math.max(0,first-hz/4),skip=first-seek
   const position=soundSeek(a,seek/hz)
   const af=[...position.initial,'aresample=48000:async=1:first_pts=0',`atrim=start_sample=${skip}:end_sample=${skip+pageSize}`,'asetpts=N/SR/TB',...(a.stem&&a.stem.channel>=0&&a.streams?.[0].channels===1?['pan=stereo|c0=c0|c1=c0']:[]),'aformat=sample_fmts=fltp:channel_layouts=stereo']
   const {stdout}=await ff([...position.args,...inputArgs(a.path),'-vn','-map','0:a:0','-af',af.join(','),'-ar','48000','-ac','2','-f','f32le','pipe:1'],{timeout:15000,max:pageSize*8,signal:ctl.signal,quiet:true})
   const out=new Float32Array(pageSize*2)
   const samples=new Float32Array(stdout.buffer,stdout.byteOffset,Math.floor(stdout.length/4))
   for(let i=0;i<samples.length/2;i++){
     out[i]=samples[2*i];out[pageSize+i]=samples[2*i+1]
   }
   return out
 }finally{active.delete(ctl)}
}
