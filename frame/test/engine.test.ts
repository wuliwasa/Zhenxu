import path from 'node:path'
import assert from 'node:assert/strict'
import {sample} from './util'
import {cfg} from '../desktop/system'
import {extractJPEG} from '../desktop/media'
import {think,Client,objectSchema,unload,computeInfo,type Timing} from '../agent/brain'
async function test(){
 const a=await sample()
 const test=process.env.ZX_BENCH_GPU
 cfg.inferMode=test==='vk'?'vulkan':test==='cpu'?'cpu':'auto'
 console.log('测试引擎',path.basename(cfg.infer))
 const JPEG=async(i:number,t:number)=>await extractJPEG(a[i],t,320,192)
 const pics=await Promise.all([[0,1.7],[2,0],[1,3.2],[5,7.6],[0,7.6],[5,3.7]].map(async([i,t],j)=>({id:'画面 '+(j+1),data:await JPEG(i,t)})))
 const metrics:Timing[]=[]
 const client:Client={calls:0,maxCalls:10,signal:new AbortController().signal,note:console.log,timing:d=>{console.log(JSON.stringify(d));metrics.push(d)}}
 const started=performance.now()
 const r=await think(client,'剪成15秒横版的短片。仅给出用户要求的秒数，返回 {"seconds":15}',[],objectSchema({seconds:{type:'integer'}}),60)
 assert.equal(r.seconds,15);console.log('设备',computeInfo())
 if(test==='12')assert.equal(computeInfo().live,'CUDA')
 if(test==='cpu')assert.equal(computeInfo().live,'CPU')
 console.log('文本含冷启动耗时',Math.round(performance.now()-started))
 const summary=[]
 for(const count of [1,4,6,2]){
   const before=performance.now()
   const schema=objectSchema({description:{type:'string',maxLength:48},pick:{type:'integer'}})
   const out=await think(client,`从这 ${count} 张素材里找出画面带有白字数值、背景有彩色条纹的第一张图。说出这张图片上的文字或画面细节，切勿虚构。输出 {"description":"可见内容，不超过30字","pick":从1开始的图片编号}。`,pics.slice(0,count),schema,125)
   assert(Number.isInteger(out.pick)&&out.pick>=1&&out.pick<=count)
   summary.push([count,Math.round(performance.now()-before),out.description,out.pick])
   console.log('选择',summary.at(-1))
 }
 console.log('总用时',Math.round(performance.now()-started))
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
