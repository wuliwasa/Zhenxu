import {setup} from './util'
import type {Project} from '../core/model'
import {frame} from '../desktop/render'
import {imageEngine} from '../desktop/pictures'
export async function compare(p:Project,shot:string,t:number){
 setup()
 const src=Buffer.from(shot.split(',')[1],'base64')
 const a=await imageEngine()(src).ensureAlpha().raw().toBuffer()
 const png=await frame(p,t,360,undefined,undefined,true,true)
 const b=await imageEngine()(png).ensureAlpha().raw().toBuffer()
 if(a.length!==b.length)throw Error('不同尺寸的输出')
 let union=0,alphas=0,n=0,rgbs=0,lost=0
 for(let i=0;i<a.length;i+=4){
   const ka=a[i+3],kb=b[i+3]
   if(Math.max(ka,kb)<=8)continue
   union++
   alphas+=Math.abs(ka-kb)
   if(ka>240&&kb>240){
      n++
      for(let j=0;j<3;j++)rgbs+=Math.abs(a[i+j]-b[i+j])
   }
   if((ka>128)!==(kb>128))lost++
 }
 return {union,n,alpha:alphas/union,delta:rgbs/(3*n),lost:lost/union}
}
