import path from 'node:path'
import {promises as f} from 'node:fs'
import {type Asset} from '../core/model'
import type DefaultSharp from 'sharp'
type Sharp=typeof DefaultSharp
let loaded:Sharp|undefined
// Lazy, native, in-process thumbnail work is executed by libvips on its worker pool.
export function imageEngine():Sharp{
 if(!loaded){
   const which=path.resolve(__dirname,'../node_modules/sharp')
   const v:Sharp=require(which)
   v.cache({memory:55,files:0,items:32});v.concurrency(2)
   loaded=v
 }
 return loaded
}
const common=/\.(?:png|jpg|jpeg)$/i
async function verified(file:string){
 if(!common.test(file))return false
 const stream=await f.open(file,'r')
 try{
   const b=Buffer.alloc(16)
   const {bytesRead}=await stream.read(b,0,b.length,0)
   if(bytesRead!==b.length)return false
   return /\.png$/i.test(file)?b.toString('hex',0,8)==='89504e470d0a1a0a':b[0]===255&&b[1]===216&&b[2]===255
 }finally{await stream.close()}
}
const opts={limitInputPixels:119000000,failOn:'error' as const}
export async function quickStill(file:string){
 if(!await verified(file))return
 const m=await imageEngine()(file,opts).metadata()
 if(m.format!=='jpeg'&&m.format!=='png'||m.orientation&&m.orientation!==1||m.depth!=='uchar'||(m.pages||1)>1||!m.width||!m.height||!['srgb','b-w'].includes(m.space))return
 return {w:m.width,h:m.height,fps:0,duration:0,codec:m.format==='jpeg'?'mjpeg':'png',kind:'image' as const,audio:false,rate:0,acodec:'',alpha:m.hasAlpha,hdr:false,vfr:false,
  colorSpace:'',transfer:'',primaries:'',range:m.format==='jpeg'?'pc':'',pixelFormat:m.space==='b-w'?m.hasAlpha?'ya8':'gray':m.format==='jpeg'?m.chromaSubsampling==='4:4:4'?'yuvj444p':m.chromaSubsampling==='4:2:2'?'yuvj422p':m.chromaSubsampling==='4:2:0'?'yuvj420p':'':m.hasAlpha?'rgba':'rgb24'}
}
export async function smallPicture(a:Asset){
 if(a.kind!=='image'||!common.test(a.path)||!await verified(a.path))return
 return imageEngine()(a.path,opts).autoOrient().resize({width:400,height:240,fit:'inside',withoutEnlargement:true}).flatten({background:'#16191d'}).jpeg({quality:83}).toBuffer()
}
