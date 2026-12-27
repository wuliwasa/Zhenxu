import fs from 'node:fs'
import {assert} from '../core/model'
import {editWindow,zoneBlock,energy,noiseModel,type Signal,type Energy} from '../core/frequency'
import {type Spectrum,type Span,validSpectrum} from '../core/spectral'

const block=131072
export type SoundJob={file:string;range:Span;plan:Spectrum;learn?:Signal;mono:boolean;baseline?:number}
export type SoundStats=Energy&{before:Energy;floor?:number;samples:number}
export function processSound({file,range,plan,learn,mono,baseline=0}:SoundJob,progress:(x:number)=>void):SoundStats{
 assert(validSpectrum(plan),'修音操作不完整')
 const count=range.b-range.a
 const select=editWindow(plan)
 const model=plan.print&&learn?noiseModel(learn,plan.size,plan.print.auto):undefined
 const live=(z:Spectrum['zones'][number])=>!z.off&&z.db!==0&&z.a<range.b&&z.b>range.a
 const tasks=plan.zones.filter(live),reference=plan.zones.slice(0,baseline).filter(live).length
 assert(!tasks.some(z=>z.op==='clean')||model,'缺少噪声样本')
 const fd=fs.openSync(file,'r+')
 const load=(a:number,b:number):Signal=>{
    assert(a>=range.a&&b<=range.b&&b>=a,'声音窗口越界')
    const pcm=new Float32Array((b-a)*2),dst=new Uint8Array(pcm.buffer)
    for(let i=0;i<dst.length;){
       const n=fs.readSync(fd,dst,i,dst.length-i,(a-range.a)*8+i)
       assert(n,'读取修音缓冲区中断');i+=n
    }
    return {a,b,pcm}
 }
 const save=(at:number,v:Float32Array)=>{
    const body=new Uint8Array(v.buffer,v.byteOffset,v.byteLength)
    for(let i=0;i<body.length;){
       const n=fs.writeSync(fd,body,i,body.length-i,(at-range.a)*8+i)
       assert(n,'保存修音暂存文件失败');i+=n
    }
 }
 const work=tasks.reduce((s,z)=>s+Math.min(z.b,range.b)-Math.max(z.a,range.a),0)+count*.08
 let worked=0,reported=0
 const step=(amount:number)=>{
   worked+=amount
   if(worked-reported>work*.002){reported=worked;progress(Math.min(.999,worked/work))}
 }
 try{
    assert(count>0&&count*8===fs.fstatSync(fd).size,'采样长度不一致')
    const measure=():Energy=>{
       let peak=0,over=0,squares=0
       for(let a=range.a;a<range.b;a+=block){
          const b=Math.min(range.b,a+block)
          const level=energy(load(a,b).pcm)
          peak=Math.max(peak,level.peak)
          squares+=level.rms*level.rms*(b-a)
          over+=level.over/(mono?2:1)
          step(.04*(b-a))
       }
       return {peak,over:Math.round(over),rms:Math.sqrt(squares/count)}
    }
    let before:Energy|undefined
    for(const [i,z] of tasks.entries()){
      if(i===reference)before=measure()
      const start=Math.max(z.a,range.a),stop=Math.min(z.b,range.b),fft=select(z)
      let tail:Float32Array|undefined
      for(let a=start;a<stop;a+=block){
         const b=Math.min(stop,a+block),n=fft.size
         // Preserve pre-roll before overwriting this block in place. Re-reading
         // modified samples at the next boundary would apply the edit twice.
         const x=load(Math.max(range.a,a-n),Math.min(range.b,b+n))
         if(tail)x.pcm.set(tail)
         if(b<stop)tail=x.pcm.slice(2*(b-n-x.a),2*(b-x.a))
         const v=zoneBlock(x,{a,b},z,fft,model)
         save(a,v);step(b-a)
      }
    }
    const result=measure()
    progress(1)
    return {...result,floor:model?.floor,before:before||result,samples:count}
 }finally{fs.closeSync(fd)}
}
