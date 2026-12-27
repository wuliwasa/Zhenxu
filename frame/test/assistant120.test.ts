import assert from 'node:assert/strict'
import {active,lengthOf,uid,type JobSpec} from '../core/model'
import {timeline} from './util'
import {titleCommand} from '../agent/title-command'
import {runAgent,orderPreview} from '../agent/director'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {Media} from '../desktop/media'

async function test(){
 const p=await timeline(),a=p.media[0]
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'助手字卡 '+uid(),w:640,h:360,fps:30})
 await repo.edit([{op:'import',media:[a]}],'导入素材',1)
 await repo.edit([{op:'add',asset:a.id,start:0,len:75},{op:'text',text:'大雪来了',caption:true,start:1,len:49}],'准备时间线',2)
 const src=active(repo.require())
 const job=(prompt:string):JobSpec=>({mode:'auto',prompt,frame:11,ids:[a.id],export:false,useAI:false,faceCheck:false,captions:false})
 const run=async(prompt:string,mode:JobSpec['mode'])=>{
   const j=job(prompt)
   assert.equal(orderPreview(repo.require(),j).mode,mode)
   await runAgent(repo,media,j,{language:'auto',maxFrames:4,fast:true},new Job('agent','助手字卡测试',()=>{}))
   const s=active(repo.require())
   assert.equal(lengthOf(s),75)
   return s.tracks.flatMap(t=>t.clips)
 }
 const cmd=(text:string)=>titleCommand(src,job(text))?.op
 assert.equal(cmd('在第 2 秒加林薇的名字卡')?.text,'林薇')
 assert.equal(cmd('在第 2 秒加林薇的名字卡')?.start,60)
 assert.equal(cmd('名字卡：陆沉，身份：北境统领')?.detail,'北境统领')
 assert.equal(cmd('给第一个镜头加名字卡“误入第9秒”')?.start,0)
 assert.equal(cmd('在片尾加标题卡“未完待续”，持续1秒')?.start,45)
 assert.equal(cmd('在右上加场景卡“第三试验场”')?.anchor,'far')
 assert.equal(cmd('不要加名字卡“陆沉”'),undefined)
 assert.equal(cmd('加名字卡“林薇”，字体用思源宋体')?.font,'Source Han Serif CN')
 assert.equal(cmd('加名字卡“霞鹜文楷”，不要用思源黑体')?.font,undefined)
 assert.equal(cmd('加标题“在第1秒加名字卡”'),undefined)
 const first=await run('在第 0.5 秒加战术识别名字卡“林薇”，身份“前线指挥官”，持续 1.4 秒，左下','edit')
 const plate=first.find(c=>c.kinetic?.plate)!
 assert(plate);assert.equal(plate.kinetic?.plate,'target')
 assert.equal(plate.text,'林薇\n前线指挥官')
 assert.equal(plate.start,15);assert.equal(plate.len,42)
 const next=await run('把全片字幕换成金色逐词','subtitles')
 const caption=next.find(c=>c.caption)!
 assert.equal(caption.style?.light,'moving')
 assert.equal(caption.text,'大雪来了')
 assert.equal(caption.start,1);assert.equal(caption.len,49)
 assert.equal(next.find(c=>c.kinetic?.plate)?.text,plate.text)
 const changed=await run('把全片字幕字体换成霞鹜文楷','subtitles')
 const styled=changed.find(c=>c.caption)!
 assert.equal(styled.style?.font,'LXGW WenKai')
 assert.deepEqual({...styled.style,font:caption.style!.font},caption.style)
 assert.equal(styled.text,caption.text)
 assert.equal(styled.start,caption.start);assert.equal(styled.len,caption.len)
 assert.equal(changed.find(c=>c.kinetic?.plate)?.style?.font,plate.style?.font)
 const final=await run('第1秒加水墨朱印名字卡“陆沉” → 把全片字幕换成全息通讯','edit')
 assert.equal(final.filter(c=>c.kinetic?.plate).length,2)
 assert.equal(final.find(c=>c.caption)?.style?.fill,'#c4fff6')
 assert.equal(repo.require().sequences.find(t=>t.id===src.id)!.tracks.flatMap(t=>t.clips).length,2)
 console.log('助手字卡、引号隔离、镜头、片尾、位置、原片保护、连续步骤和批量对白样式通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
