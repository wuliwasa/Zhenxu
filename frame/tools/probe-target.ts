import path from 'node:path'
import {base,setup} from '../test/util'
import {probe} from '../desktop/media'
import {unload,type Client} from '../agent/brain'
import {defaultPortrait} from '../core/portrait'
import {locateSubject} from '../agent/locate'
async function probeModel(){
 setup()
 const client:Client={calls:0,maxCalls:15,signal:new AbortController().signal,note:console.log}
 const clip=await probe(path.join(base,'选区与遮挡.mkv'))
 const asset=await probe(path.join(base,'../check-portraits/astronaut.png'))
 for(const [src,time,label] of [[clip,.5,'黄色圆形'],[clip,1,'中间的黄色圆盘'],[clip,2.01,'画面上的黄色圆形'],[asset,0,'宇航员的脸部'],[asset,0,'白色太空头盔'],[asset,0,'红色的轿车']] as const){
   const t=performance.now()
   const notes:string[]=[]
   const hit=await locateSubject(client,src,{...defaultPortrait,first:0,count:1,fps:30,source:src.id},time,label,notes)
   console.log(notes)
   console.log(label,time,Math.round(performance.now()-t),JSON.stringify(hit))
 }
}
probeModel().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
