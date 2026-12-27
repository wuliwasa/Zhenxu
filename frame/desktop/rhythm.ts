import {type Asset,type Project,type Clip,assert,active,findClip} from '../core/model'
import {peaks,type Rhythm} from '../core/rhythm'
import {ff,cfg,progressArgs,atomic,mediaDir,shortHash,readJson} from './system'
import {inputArgs} from './media'
import {checkAssets} from './projects'
import path from 'node:path'
/** Three-band spectral flux from the user's own clip. PCM is discarded as soon as each block is measured. */
export async function measureRhythm(a:Asset,c:Clip,fps:number,signal:AbortSignal,progress:(v:number)=>void):Promise<Rhythm>{
 const seconds=c.len*c.speed/fps
 assert(a&&a.audio&&!c.freeze&&seconds>0,'请选择带声音的片段')
 assert(seconds<=7200,'请将两小时以上的声音分段分析')
 const ref={...a}
 await checkAssets([ref])
 assert(!ref.offline&&!ref.changed,'素材已变化，请重新链接')
 const file=path.join(mediaDir(a.hash),'beats-'+shortHash(JSON.stringify([c.offset,seconds,'v2']))+'.json')
 const ready=await readJson<Rhythm|null>(file,null)
 if(ready&&Array.isArray(ready.hits))return ready
 let low=0,mid=0,count=0,b=0,m=0,h=0,p0=0,p1=0,p2=0
 const flux:number[]=[]
 let hold:Buffer=Buffer.alloc(0)
 await ff(['-ss',String(c.offset),...inputArgs(a.path),'-map','0:a:0','-vn','-ac','1','-ar','12000','-t',String(seconds),'-c:a','pcm_f32le','-f','f32le','-progress','pipe:2','pipe:1'],{
    signal,nice:true,errLine:progressArgs(progress,seconds),chunk:buf=>{
     const v=hold.length?Buffer.concat([hold,buf]):buf
     let i=0
     for(;i+4<=v.length;i+=4){
       const x=v.readFloatLE(i)
       low+=(x-low)*.072;mid+=(x-mid)*.5
       b+=low*low;m+=(mid-low)**2;h+=(x-mid)**2
       if(++count===120){
         const v0=Math.log1p(b*290),v1=Math.log1p(m*460),v2=Math.log1p(h*720)
         flux.push(Math.max(0,v0-p0)*1.1+Math.max(0,v1-p1)*.65+Math.max(0,v2-p2)*.8)
         p0=.33*p0+.67*v0;p1=.33*p1+.67*v1;p2=.33*p2+.67*v2
         b=m=h=count=0
       }
     }
     hold=Buffer.from(v.subarray(i))
   }})
 const r=peaks(flux)
 await atomic(file,JSON.stringify(r))
 return r
}
