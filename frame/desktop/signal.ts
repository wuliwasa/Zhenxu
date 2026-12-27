
import {promises as f} from 'node:fs'
import path from 'node:path'
import {assert,clamp,uid,type Asset,type Project,type Sequence} from '../core/model'
import {bakeSequence} from '../core/rig'
import {frameBias} from '../core/pts'
import {readSignal,type RawSignal,type MeterRequest} from '../core/signal'
import {ingestColor,inputArgs} from './media'
import {ff,makeTemp,discardTemp} from './system'
import {visibleSize} from './render'
import {graph} from './graph'
import {masterStamp} from './depth'
import {monitorURL} from './monitor-png'

type Sample={p:Project;s:Sequence;at:number;noCaptions?:boolean}|{a:Asset;time:number}
type Session={id:string;rev:number;token:string;width:number;frames:(RawSignal|undefined)[]}
let loaded:Session|undefined
export function holdSignal(p:Project,width:number,frames:(RawSignal|undefined)[]){
 const token=uid()
 loaded={id:p.id,rev:p.revision,token,width,frames}
 return token
}
export function releaseSignal(token?:string){
 if(!token||token===loaded?.token)loaded=undefined
}
export function sampleSignal(p:Project,x:MeterRequest){
 assert(loaded&&loaded.id===p.id&&loaded.rev===p.revision&&loaded.token===x.token,'图像已更新，重新取帧后再取样。')
 return readSignal(x,loaded.frames,loaded.width)
}
/**
 * One decode, two outputs. The window displays a small PNG while raw 4:4:4
 * stays in the main process. Never sample the browser's 8-bit display canvas.
 * Temporaries are removed on success, cancellation, or decode error.
 */
export async function captureSignal(info:Sample,short:number,signal:AbortSignal){
 const dir=await makeTemp()
 try{
   let w:number,h:number,commands:string,args:string[]
   if('p' in info){
      const {s,p,at}=info
      ;({w,h}=visibleSize(s,short))
      const input=await graph({p,seq:bakeSequence(p,s,at,at+1),w,h,video:true,audio:false,subs:!info.noCaptions,deep:true},at,at+1,dir,'inspect')
      const pos=input.indexOf('-map')
      assert(pos>=0&&input[pos+1]==='[vout]','没有生成复核画面')
      args=input.slice(0,pos)
      commands=await f.readFile(path.join(dir,'inspect.ffgraph'),'utf8')
   }else{
      const {a,time}=info
      const k=Math.min(1,short/Math.min(a.w,a.h),4096/Math.max(a.w,a.h))
      w=Math.max(1,Math.round(a.w*k));h=Math.max(1,Math.round(a.h*k))
      const t=clamp(time,0,Math.max(0,a.duration-1/Math.max(1,a.fps||30)))
      const seek=a.kind==='video'?Math.floor(Math.max(0,t-.18)*4)/4:0
      args=[...(seek?['-ss',seek.toFixed(6)]:[]),...inputArgs(a.path,a),'-filter_complex_threads','3','-/filter_complex','inspect.ffgraph']
      const align=a.kind==='video'?['settb=1/1000000',`setpts=PTS-${Math.round((t-seek)*1e6)}-${frameBias(a)}`,'fps=30:round=up:start_time=0']:[]
      commands='[0:V:0]'+[...align,'trim=end_frame=1',...ingestColor(a),`scale=${w}:${h}:flags=bicubic:out_color_matrix=bt709:out_range=tv`,'format=yuv444p10le','setsar=1',masterStamp].join(',')+'[vout]'
   }
   assert(w>0&&h>0&&w<=4096&&h<=4096&&w*h<=4096*2160,'当前帧超过 10 位取样尺寸上限')
   await f.writeFile(path.join(dir,'inspect.ffgraph'),commands+';[vout]split[meter][screen];[screen]scale=in_color_matrix=bt709:in_range=tv:out_range=full,format=rgb24[display]')
   const planes=new Uint16Array(w*h*3),bytes=Buffer.from(planes.buffer)
   let offset=0
   await ff([...args,'-map','[meter]','-frames:v','1','-threads:v','1','-c:v','rawvideo','-pix_fmt','yuv444p10le','-f','rawvideo','pipe:1',
      '-map','[display]','-frames:v','1','-threads:v','2','-c:v','png','-compression_level','2','-f','image2','-update','1','monitor.png'],
      {signal,cwd:dir,timeout:90000,chunk:b=>{
         assert(offset+b.length<=bytes.length,'取样数据超过约定尺寸')
         b.copy(bytes,offset);offset+=b.length
      }})
   assert(offset===bytes.length,'未取得完整的高位深画面')
   const url=monitorURL(await f.readFile(path.join(dir,'monitor.png')))
   return {url,raw:{w,h,planes}}
 }finally{await discardTemp(dir)}
}
