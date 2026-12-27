
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {sample} from './util'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {active,uid,type Task,type JobSpec} from '../core/model'
import {Media,probe} from '../desktop/media'
import {DeliveryMonitor} from '../desktop/watch'
import {signoffInfo,decide} from '../desktop/signoff'
import {rememberDelivery,sampleDelivery,describe} from '../desktop/receipt'
import {runAgent,orderPreview} from '../agent/director'
import {deliveryPlan} from '../agent/movie'
import {readOptions} from '../agent/delegate'
import {outputFor} from '../core/delivery'
async function test(){
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{}),all=await sample()
 const go=(prompt:string,opt:Partial<JobSpec>={})=>deliveryPlan({prompt,mode:'auto',ids:[],...opt})
 assert.equal(go('将“4k 母版”作为标题，输出普通版，不要分轨').movie,'h264')
 assert.equal(go('不要额外交付母版，先交 MP4').movie,'h264')
 assert.equal(go('4k原片先导出720p，HEVC 10 位').shortEdge,720)
 assert.equal(go('输入为4K，输出主片').shortEdge,0)
 assert.equal(go('导出 4K HEVC Main10').movie,'main10')
 assert.equal(go('导出成 4k 透明背景视频').shortEdge,2160)
 assert.equal(go('导出成 4k 透明背景视频').movie,'alpha')
 assert.equal(go('要外挂字幕，不烧录').subtitlePolicy,'sidecar')
 assert.equal(go('导出视频，不要外挂字幕').subtitlePolicy,'burn')
 assert.equal(go('先导出 WebM，然后关闭',{movie:'hevc'}).movie,'hevc')
 assert.equal(go('给我有字和无字两版').cleanCopy,true)
 assert.equal(go('请另交总混 WAV、WAV 分轨和审片版',{wavTracks:false}).wavTracks,false)
 assert.equal(go('出个净版').subtitlePolicy,'clean')
 assert.throws(()=>go('导出 webm 和内嵌多音轨'))
 assert.throws(()=>readOptions({movie:'bad'},30))
 assert.throws(()=>readOptions({shortEdge:99999},30))
 assert.throws(()=>readOptions({embeddedTracks:1},30))
 assert.equal(outputFor(readOptions({movie:'main10',shortEdge:720},45)).deep,true)
 await repo.create({name:'多规格委托 '+uid(),w:640,h:360,fps:25})
 await repo.edit([{op:'import',media:all},{op:'add',asset:all[0].id,start:0,len:44},{op:'add',asset:all[3].id,start:0,len:44},{op:'text',text:'交付字幕',caption:true,start:2,len:40}], '导入',1)
 const p=repo.require()
 const spec:JobSpec={prompt:'导出 540p ProRes 422 HQ 母版，内嵌多音轨，另附审片版，另交净版，另存总混 WAV，另交 WAV 分轨。',mode:'auto',ids:[],useAI:false,export:true,faceCheck:false}
 const plan=orderPreview(p,spec)
 console.log('任务解析',plan.summary)
 assert.equal(plan.mode,'audit')
 const expected=go(spec.prompt)
 assert.deepEqual(plan.delivery,expected)
 for(const key of ['embeddedTracks','wavTracks','wavMix','reviewCopy','cleanCopy'] as const)assert(expected[key],key)
 const job=new Job('agent','多规格交付',()=>{})
 const result=await runAgent(repo,media,spec,{language:'en',maxFrames:3},job)
 const task:Task={...job.state,result,state:'done'}
 assert.equal(repo.require().revision,p.revision)
 const status=()=>signoffInfo(p,repo.file,task,0)
 const data=result.report.delivery!
 const report=result.report
 console.log('交付文件',report.attachments?.map(a=>a.label),report.issues)
 assert.equal(data.height,540)
 assert.equal(result.extras.length,5)
 assert.equal(report.attachments?.length,6)
 assert(report.attachments.every(a=>a.sha?.length===64&&a.size))
 assert.equal(path.extname(result.file),'.mov')
 const a=await probe(result.file)
 assert.equal(a.codec,'prores');assert.equal(a.streams?.length,3)
 assert.equal((await status()).live,true)
 const record=rememberDelivery(task)
 assert.equal(describe(task,record,true)[0].movie,'prores')
 assert((await sampleDelivery(record,0,43,new AbortController().signal)).data.length>1500)
 const view=new DeliveryMonitor()
 const key=uid()
 const first=await view.open(result.file,key)
 assert(first.proxy)
 const second=await view.open(first.path,key)
 assert(!second.proxy)
 assert.equal((await view.pixel(key,17)).slice(0,22),'data:image/png;base64,')
 view.stop(key);await assert.rejects(view.pixel(key,4))
 console.log('多轨母版、附件、SRT、助手抽帧、代理播放和原帧核验通过')
 const input={index:0,frame:5,type:'accepted' as const,text:'试验',reviewer:'本机测试'}
 const signed=await decide(p,repo.file,task,input,()=>true)
 const sheet=await f.readFile(signed.sheet,'utf8')
 for(const a of report.attachments)assert(sheet.includes(a.sha!))
 const target=report.attachments.find(a=>a.role==='wavMix')!
 const original=await f.readFile(target.file)
 original[original.length-1]^=1;await f.writeFile(target.file,original)
 await assert.rejects(decide(p,repo.file,task,input,()=>true),/交付附件/)
 await f.appendFile(target.file,' ')
 assert((await status()).missing?.includes(target.label))
 console.log('附件内容变更与长度变化检测通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
