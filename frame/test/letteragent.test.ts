import assert from 'node:assert/strict'
import {setup} from './util'
import {Job} from '../desktop/jobs'
import {active,makeClip,project,mainTrack,track,seqClone,type JobSpec} from '../core/model'
import {letterLooks,letterNames} from '../core/letter-presets'
import {letterRequest,directLetters,applyLetters,reviewLetters} from '../agent/letter-command'
import {orderPreview} from '../agent/director'
import {parseGoal} from '../agent/intents'
import {changes} from '../agent/changes'
import {validate} from '../core/edit'
async function run(){
 setup()
 const p=project('逐字助手',640,360,30),s=active(p)
 const job=new Job('agent','逐字检查',()=>{})
 const notes:string[]=[]
 const prompt='在第 1 秒加标题“不要回头”，持续 3 秒，标题动效用鎏金扫光，逐字从中间出现，首尾错开 12 帧，单字时长 18 帧，导出并复检。'
 const spec:JobSpec={mode:'auto',ids:[],prompt}
 const preview=orderPreview(p,spec)
 assert.equal(preview.mode,'edit')
 assert.equal(preview.modeLabel,'逐字动效')
 assert(!preview.notes.some(x=>x.includes('时间线为空')))
 assert(preview.export)
 const run=(prompt:string,ids:string[]=[])=>applyLetters(s,letterRequest(prompt)!,parseGoal({...spec,mode:'edit',prompt},s),notes,new Set(ids))
 const goal=parseGoal({...spec,mode:'edit'},s)
 const touched=run(prompt)
 const a=s.tracks[0].clips[0]
 assert(touched.has(a.id))
 assert.equal(a.text,'不要回头')
 assert.equal(a.start,30)
 assert.equal(a.len,90)
 assert.equal(a.kinetic?.stack[0].delay,12)
 assert.equal(a.kinetic?.stack[0].length,18)
 assert.equal(a.kinetic?.stack[0].order,'middle')
 assert.equal(a.reveal,undefined)
 const original=seqClone(s,'之前')
 run('把选中标题的逐字动效换成立体海报，第一层单字旋转 -19 度，发光强度 12%，光晕色用青色，厚度 10%。',[a.id])
 assert.equal(a.kinetic?.glow,.12)
 assert.equal(a.kinetic?.depth,.1)
 assert.equal(a.kinetic?.rim,'#63ece6')
 assert.equal(a.kinetic?.stack[0].turn,-19)
 assert(changes(original,s,1,'动效').notes.some(x=>x.includes('逐字动效')))
 run('把当前标题的逐字动效第 1 层改为第 0 帧权重 0%，第 14 帧权重 130%，第 21 帧权重 0%，线性，错开 0 帧。',[a.id])
 assert.deepEqual(a.kinetic?.stack[0].times?.map(k=>[k.at,k.value]),[[0,0],[14,130],[21,0]])
 run('关闭当前标题的逐字动效。',[a.id])
 assert(a.kinetic?.off)
 run('恢复标题动效。',[a.id])
 assert(!a.kinetic?.off)
 run('移除这个标题的逐字动效。',[a.id])
 assert.equal(!!a.kinetic,false)
 assert(!letterRequest('添加标题“标题动效用鎏金扫光”。'))
 assert(!letterRequest('不要给标题加呼吸动效。'))
 assert(!letterRequest('标题动效只检查，不修改。'))
 assert(!letterRequest('给视频加翻页转场，补字幕。'))
 assert.equal(directLetters('组合素材，剪成 15 秒，加标题“风雪夜”，文字用冰蓝折光。','auto'),undefined)
 assert.equal(directLetters('识别字幕，字幕动效用跟读弹字。','auto'),'subtitles')
 const t=track('text','字幕')
 const xx=makeClip(undefined,0,30,{caption:true,text:'归途 风雪',len:18,cues:[{from:0,to:2,at:0,end:8},{from:3,to:5,at:8,end:18}]})
 const keep=makeClip(undefined,20,30,{caption:true,text:'不改',len:18,locked:true})
 t.clips=[xx,keep];s.tracks.push(t)
 for(const id of letterNames){
   const text='给选中标题设置文字动效'+letterLooks[id].name
   assert.equal(letterRequest(text)?.id,id)
   run(text,[a.id]);validate(p)
 }
 run('给全部字幕加跟读弹字，强调色改为青色，按字处理。')
 assert.equal(xx.cues?.length,4)
 assert.equal(xx.cues?.[2].at,8)
 assert(!keep.kinetic)
 assert.equal(xx.kinetic?.stack[0].color,'#63ece6')
 assert.equal(xx.kinetic?.stack[0].unit,'letter')
 run('选中标题的动效换成鎏金扫光，首尾错开 120 帧，单字时长 90 帧。',[a.id])
 assert(a.kinetic!.stack[0].delay<60)
 // Simulate a hand-placed title crossing the top and right safe area.
 a.x=.94;a.y=.004;a.style!.size=.2
 const probe=async (repairs:number)=>reviewLetters(s,{...goal,repairs},job,notes,touched)
 const before=await probe(0)
 assert(before.some(v=>v.clip===a.id))
 assert.equal(a.x,.94)
 const after=await probe(2)
 assert(a.x<.94&&a.y>.004)
 assert(!after.some(v=>v.clip===a.id))
 assert.equal(xx.x,.5)
 const xy={x:a.x,y:a.y}
 a.x=.99;a.keys=[{x:.99,y:.5,scale:1,opacity:1,rotation:0,db:0,f:0}]
 assert((await probe(2)).some(v=>v.clip===a.id))
 assert.equal(a.x,.99)
 console.log('安全范围复查',xy,before,notes.slice(-6))
 validate(p)
 console.log('动效指令、范围、词级时间、24 组样式、可见性检查和静态标题自动复修通过')
}
run().catch(e=>{console.error(e);process.exitCode=1})
