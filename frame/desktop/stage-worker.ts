import path from 'node:path'
import {parentPort,workerData} from 'node:worker_threads'
import {prepareArtFonts} from './fonts'
import {illustrate} from '../core/illustrate'
import {type Program,validStage} from '../core/stage'
import {assert} from '../core/model'

const d:Program=workerData.d
const output=new Uint8Array(workerData.shared)
assert(validStage(d),'动效参数无效')
const addon=path.resolve(__dirname,'../node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node')
const api=require(addon),{CanvasElement}=api
prepareArtFonts(api,d)
const canvas=new CanvasElement(d.w,d.h)
const ctx=canvas.getContext('2d') as CanvasRenderingContext2D
// Acknowledge each encoded frame before drawing the next. getImageData
// explicitly returns straight alpha; the native surface is premultiplied.
parentPort!.on('message',(f:number)=>{
   illustrate(ctx,d,f,d.w,d.h)
   const bytes=ctx.getImageData(0,0,d.w,d.h).data
   output.set(bytes)
   parentPort!.postMessage({frame:f,length:bytes.byteLength})
})
