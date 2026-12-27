
import {sample} from './util'
import {extractJPEG} from '../desktop/media'
import {think,available,Client,unload,str,objectSchema} from '../agent/brain'
import assert from 'node:assert/strict'
async function test(){
 const a=await sample()
 assert(await available())
 const t:Client={calls:0,maxCalls:3,signal:new AbortController().signal,note:console.log}
 console.time('加载模型并理解指令')
 const r=await think(t,'从要求“请把素材剪成一条十五秒短片”找出秒数。回复 {"seconds":数字}',[],objectSchema({seconds:{type:'integer'}}),120)
 console.log(r);assert.equal(r.seconds,15);console.timeEnd('加载模型并理解指令')
 console.time('视觉取帧推理')
 const m=await think(t,'请说明图像的主要内容和颜色，按 {"describe":"不超过40字"} 回答',[{id:'画面1',data:await extractJPEG(a[2],0)}],objectSchema({describe:str}),120)
 console.log(m);assert(m.describe);console.timeEnd('视觉取帧推理')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
