import path from 'node:path'
import {cfg,ff,pipeInput,run,abortError} from './system'
import {passes,uniforms,floatsPerPass} from '../core/light'
import {type Optic} from '../core/optics'
import {assert} from '../core/model'

export type LightSource={
 w:number;h:number;base:number;count:number;fps:string;rate:number;hold:boolean;alpha:boolean
 effects:Optic[];dir:string;decode:string[];pair?:boolean
}
export function passHeader(source:LightSource){
 const {w,h,base,count,rate,hold,alpha,effects,pair}=source
 const list=passes(effects,alpha)
 const fixed=4*(6+list.length*2)
 const bytes=fixed+count*list.length*floatsPerPass*4
 assert(w>0&&h>0&&w<=16384&&h<=16384&&w*h<=41943040,'源画面超出特效合成上限，请先缩小素材。')
 assert(list.length&&count>=1&&count<=1000000&&bytes<=128*1024*1024,'镜头特效时长超出单次渲染范围，请分段导出。')
 const out=Buffer.allocUnsafeSlow(bytes)
 const header=new Int32Array(out.buffer,out.byteOffset,fixed/4)
 header.set([0x3146585a,w,h,count,pair?2:hold?1:0,list.length])
 list.forEach((p,i)=>header.set([p.id,p.flags],6+i*2))
 for(let f=0;f<count;f++)for(let i=0;i<list.length;i++){
   const u=new Float32Array(out.buffer,out.byteOffset+fixed+(f*list.length+i)*floatsPerPass*4,floatsPerPass)
   uniforms(list[i],w,h,base+f,rate,u)
 }
 return out
}
// Chain decoder -> RGBA16 shader -> compositor. All three are back-pressured.
// For adjustment layers the original and the lit plane share one raw frame.
export function lightInput(source:LightSource){
 const packaged=path.basename(__dirname).toLowerCase()==='app.asar'
 const tool=path.join(packaged?path.dirname(__dirname):__dirname,'lumen.exe')
 const root=packaged?path.dirname(path.dirname(__dirname)):path.join(cfg.tools,'electron')
 const {w,h,fps,dir,decode,count,hold,pair}=source
 const fd=pipeInput(async(sink,signal)=>{
   if(signal.aborted)throw abortError()
   const header=passHeader(source)
   await run(tool,[root,cfg.hardware?'gpu':'cpu'],{nice:true,signal,sink,cwd:dir,outputSize:w*h*count*(pair?16:8),supply:async(stdin,signal)=>{
     if(signal.aborted)throw abortError()
     // Do not transfer this handle before the entire uniform header is written.
     await new Promise<void>((ok,fail)=>stdin.write(header,(e?:Error|null)=>e?fail(e):ok()))
     await ff([...decode,'-an','-threads','2','-frames:v',String(hold?1:count),'-fps_mode','passthrough','-pix_fmt','rgba64le','-f','rawvideo','pipe:1'],
        {nice:true,cwd:dir,signal,sink:stdin,outputSize:w*h*(hold?1:count)*8})
   }})
 })
 return ['-f','rawvideo','-threads','1','-pix_fmt','rgba64le','-s',w+'x'+(pair?2*h:h),'-framerate',fps,'-i',fd]
}
