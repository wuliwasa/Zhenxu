
import assert from 'node:assert/strict'
import {sample,movingFixture} from './util'
import {Job} from '../desktop/jobs'
import {probe} from '../desktop/media'
import {type Shot} from '../agent/analyze'
import {parseGoal} from '../agent/intents'
import {sequence} from '../core/model'
import {unload,type Client} from '../agent/brain'
import {recut} from '../agent/storyline'
import {placed} from '../agent/coverage'
async function test(){
 const all=await sample(),a=all[2],b=await probe(await movingFixture())
 const goal=parseGoal({mode:'mix',ids:[],prompt:'只要深色背景上带有白色记号的橘红色小方块，避免彩色电视测试条。'},sequence())
 const images=[a,b]
 const pool:Shot[]=images.map((x,i)=>({a:x.id,start:0,end:4,line:'',sig:x.hash,point:1.4,score:.73+i*.1,motion:0}))
 const rows=[placed(pool[0],a,11,43,25,'橘红色的小方块。',true)]
 const before=structuredClone(rows[0])
 const notes:string[]=[],job=new Job('agent','复审',()=>{})
 const client:Client={calls:0,maxCalls:4,signal:job.signal,note:n=>console.log(n)}
 await recut(rows,pool,images,{boosts:new Map(),required:new Set()},new Map(),goal,25,notes,job,client,6)
 console.log('真实模型原剪与备选对比',notes,'结果',rows[0].clip.name)
 assert.equal(client.calls,1);assert.equal(rows[0].clip.len,before.clip.len);assert.equal(rows[0].clip.start,before.clip.start);assert.equal(rows[0].clip.id,before.clip.id)
 assert(notes.some(x=>x.includes('比较 1 组画面')))
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
