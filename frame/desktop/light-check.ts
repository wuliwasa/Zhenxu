import {promises as fs} from 'node:fs'
import path from 'node:path'
import {assert,end,type Project,type Sequence} from '../core/model'
import {hasOptics} from '../core/optics'
import {bakeSequence} from '../core/rig'
import {ff,makeTemp,discardTemp} from './system'
import {graph,chunks} from './graph'
import {visibleSize} from './render'
export type LightSample={w:number;h:number;planes:Uint16Array}

/** The inspection monitor also needs RGB and chroma. An automatic light
 * check needs only ten-bit luma. Amortize shader setup for nearby samples,
 * but never render long gaps or whole 4K clips just to obtain a few frames. */
export async function captureLights(p:Project,s:Sequence,points:number[],signal:AbortSignal,checkpoint:()=>Promise<unknown>){
 const short=Math.min(216,s.w,s.h,Math.floor(4096*Math.min(s.w,s.h)/Math.max(s.w,s.h)))
 const {w,h}=visibleSize(s,short),size=w*h
 assert(!!short&&w>0&&h>0&&w<=4096&&h<=4096,'光效取样长宽比过大')
 assert(points.length<=12&&points.every(t=>Number.isSafeInteger(t)&&t>=0),'光效取样位置无效')
 const times=[...new Set(points)].sort((a,b)=>a-b)
 const assets=new Map(p.media.map(a=>[a.id,a.w*a.h]))
 const groups:number[][]=[]
 const near=(a:number,b:number)=>{
   if(b-a>33)return false
   let load=size
   for(const t of s.tracks)if(t.type==='video'&&!t.hidden)for(const c of t.clips)if(!c.hidden&&c.start<=b&&end(c)>a){
      if(c.steady||c.roto?.length||c.pins?.length||c.rig||c.shutter)return false
      if(hasOptics(c))load+=c.adjustment?size:assets.get(c.asset!)??size
   }
   return load*(b-a+1)<=16000000&&chunks(s,a,b+1,8,true).length===1
 }
 for(const at of times){
   const last=groups.at(-1)
   if(!last||!near(last[0],at))groups.push([at])
   else last.push(at)
 }
 const samples=new Map<number,LightSample>()
 const read=async(range:number[])=>{
    await checkpoint()
    const dir=await makeTemp()
    try{
      const lo=range[0],hi=range.at(-1)!+1
      const args=await graph({p,seq:bakeSequence(p,s,lo,hi),w,h,video:true,audio:false,subs:false,deep:true},lo,hi,dir,'measure')
      assert(args.pop()==='[vout]','没有可用的复核画面')
      const filter=range.length===hi-lo?'':"select='"+range.map(at=>'eq(n,'+(at-lo)+')').join('+')+"',"
      await fs.appendFile(path.join(dir,'measure.ffgraph'),';[vout]'+filter+'extractplanes=y[light]')
      const planes=new Uint16Array(size*range.length),bytes=Buffer.from(planes.buffer)
      let offset=0
      await ff([...args,'[light]','-fps_mode','passthrough','-threads:v','1','-c:v','rawvideo','-pix_fmt','gray10le','-f','rawvideo','pipe:1'],
        {signal,cwd:dir,nice:true,timeout:90000,chunk:b=>{
           assert(offset+b.length<=bytes.length,'取样画面过多')
           b.copy(bytes,offset);offset+=b.length
        }})
      assert(offset===bytes.length,'未取得完整的亮度平面')
      range.forEach((at,i)=>samples.set(at,{w,h,planes:planes.subarray(i*size,(i+1)*size)}))
    }finally{await discardTemp(dir)}
 }
 for(const group of groups){
   try{await read(group)}
   catch(e){
     if(signal.aborted||group.length===1)throw e
     for(const at of group)await read([at])
   }
 }
 return points.map(at=>samples.get(at)!)
}
