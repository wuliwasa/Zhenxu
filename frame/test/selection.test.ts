import assert from 'node:assert/strict'
import {sample} from './util'
import {type Word,type Transcript,project,active} from '../core/model'
import {parseGoal} from '../agent/intents'
import {Job} from '../desktop/jobs'
import {speechUnits,removeRetakes,talkPlan,interviewWindows,nonOverlapping,materialScope,visualSelection} from '../agent/selection'
async function main(){
 const media=await sample(),a={...media[0],duration:750}
 const words:Word[]=[]
 for(let i=0;i<180;i++){
   const t=i===171?'设备维护成本占了百分之十五。':i===172?'今年人工费用没有上涨。':i===173?'销售部门也没有参加。':'欢迎回来介绍参观环节'+i+'。'
   words.push({s:i*4+.2,e:i*4+3.2,t,confidence:.93})
 }
 const tr={language:'zh',words,lines:words},docs=new Map([[a.id,tr]])
 const seq=active(project('选段测试',640,360,30))
 const j=()=>new Job('agent','选择',()=>{})
 const spec=(prompt:string)=>parseGoal({mode:'talk',ids:[a.id],prompt,target:8},seq)
 const notes:string[]=[]
 const one=await talkPlan([a],docs,spec('重点讲维护成本，必须保留“人工费用没有上涨”，跳过“销售部门”'),undefined,j(),notes)
 const line=one.map(x=>x.line).join('')
 assert(line.includes('设备维护成本')&&line.includes('今年人工费用没有上涨。'),line)
 assert(!line.includes('销售部门'))
 assert(one.reduce((n,q)=>n+q.end-q.start,0)<=8.05)
 assert(one[0].start>680&&one[0].start<one[1].start)
 console.log('180 句中选出',one.map(x=>[x.start,x.line]))
 await assert.rejects(()=>talkPlan([a],docs,spec('必须保留“这段话不存在”'),undefined,j(),[]),/未在转写/)
 const repeated=['今天的总收入是十万。','今天的总收入是十五万。','今天我们不打算参加','今天我们打算参加会议。','当时外面在下雨','当时外面在下雨我们决定走近路。','刚才有人敲门。','刚才有人敲门。'].map((t,i)=>({s:i*2,e:i*2+1,t}))
 const q=speechUnits(a,{language:'zh',lines:repeated,words:repeated},true)
 const filtered=removeRetakes(q,[])
 assert.equal(filtered.length,6)
 for(const i of [0,1,2,3,5])assert(filtered.some(x=>x.line===repeated[i].t))
 assert.equal(filtered.filter(x=>x.line==='刚才有人敲门。').length,1)
 const candidates=interviewWindows(a,tr,15)
 const picked=nonOverlapping([...candidates].sort((a,b)=>b.score-a.score),12)
 assert.equal(picked.length,12)
 for(const u of picked){assert(u.end-u.start<=15.001);assert(!picked.some(x=>x!==u&&Math.min(x.end,u.end)>Math.max(x.start,u.start)+.04))}
 const selected=visualSelection(candidates,media,spec('聚焦维护成本'),5)
 assert(selected.selected.some(x=>x.line.includes('维护成本')))
 const list=materialScope(media,'只用素材“'+media[2].name+'”、“'+media[0].name+'”，按顺序剪')
 assert.deepEqual(list.list.map(a=>a.id),[media[2].id,media[0].id])
 assert.throws(()=>materialScope(media,'只用素材“不存在.mp4”'),/找不到/)
 const rest=materialScope(media,'不用素材“'+media[2].name+'”')
 assert.equal(rest.list.length,media.length-1)
 console.log('转写后半段、数字/否定保留、去重、时间去重、文件范围、候选上限通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
