import assert from 'node:assert/strict'
import {setup} from './util'
import {fixture,w,h,fps,circle} from './subject-fixture'
import {Media,probe} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {active,uid,mediaBy,mainTrack,type JobSpec} from '../core/model'
import {ff} from '../desktop/system'
import {defaultPortrait,portraitPlan} from '../core/portrait'
import {runAgent,orderPreview} from '../agent/director'
import {unload} from '../agent/brain'
import {targetKeys,objectTask} from '../agent/subject-command'
import {validSubject} from '../core/subject'
import {readBox} from '../agent/locate'
async function check(){
 setup()
 const a=await fixture()
 const repo=new Projects(()=>{}),q=new Jobs(()=>{}),m=new Media(repo,q,()=>{})
 await repo.create({name:'智能选区 '+uid(),w,h,fps})
 const p=()=>repo.require(),clip=()=>mainTrack(active(p()),'video').clips[0]
 await repo.edit([{op:'import',media:[a]},{op:'add',asset:a.id,start:0,len:42}],'测试原片',p().revision)
 const ref=active(p()).id
 assert(!objectTask('加上标题“物体抠像”，不要抠出画面中的物体。'))
 assert(!objectTask('我不要物体抠像，只想重新调色。'))
 assert(!objectTask('抠出人物，保持原声'))
 assert.equal(objectTask('把视频里的“字幕”删掉，抠出“黄色圆盘”。')?.label,'黄色圆盘')
 assert(!readBox({found:true,bbox_2d:[23,40,130,90],point_2d:[300,0]},0))
 const o=portraitPlan(p(),clip(),fps,defaultPortrait).options
 const raw='选中镜头做物体抠像，片段帧15，保留点 (172,120)，排除点 (250,123)；片段帧25 选框 (34%,26%,20%,38%)；片段帧30 从此帧隐藏，只跟踪，羽化0.6。'
 const target=objectTask(raw)!
 const keys=targetKeys(target,o,clip(),a,fps,0)
 assert.deepEqual([...keys.keys.keys()],[15,25,30])
 assert(validSubject({mode:target.mode,anchors:[...keys.keys.values()]}))
 assert.equal(keys.keys.get(25)?.box?.[1],.26)
 assert.equal(target.options.feather,.6);assert.equal(target.mode,'flow')
 const task=()=>new Job('agent','目标',t=>{if(t.logs.length&&t.logs.at(-1)===t.detail)console.log(t.detail)})
 const params=(prompt:string,settings:Partial<JobSpec>={}):JobSpec=>({prompt,mode:'auto',ids:[a.id],selected:[clip().id],export:false,useAI:false,faceCheck:false,frame:15,...settings})
 const run=(spec:JobSpec)=>runAgent(repo,m,spec,{maxFrames:4,language:'auto'},task())
 const prev=p().revision
 await assert.rejects(()=>run(params('抠出“黄色圆盘”，仅跟踪。')),/本机视觉模型/)
 await assert.rejects(()=>run(params('物体抠像，保留点(12388,120)')),/检查原片坐标/)
 await assert.rejects(()=>run(params('物体抠像，片段帧50，保留点(172,120)')),/超出片段/)
 assert.equal(p().revision,prev)
 const semantic=params('请抠出“黄色圆形”，用片段帧15定位，仅跟踪，导出透明背景 MOV，检查并复检。',{useAI:true,export:true,budget:4})
 const preview=orderPreview(p(),semantic)
 console.log('预读',preview.summary,preview.notes)
 assert.equal(preview.mode,'edit');assert.equal(preview.delivery?.movie,'alpha')
 const result=await run(semantic)
 console.log(result.message,result.notes)
 const asset=mediaBy(p(),clip().asset)!
 assert(asset.alpha&&asset.portrait?.subject?.mode==='flow'&&asset.portrait.subject.anchors.length===1)
 assert(result.files.length===1&&result.snapshot)
 const movie=await probe(result.files[0])
 assert(movie.alpha&&movie.w===w&&movie.h===h)
 assert.equal(movie.codec,'prores')
 assert.notEqual(active(p()).id,ref)
 const {stdout}=await ff(['-i',movie.path,'-an','-vf','alphaextract,format=gray','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'])
 assert.equal(stdout.length,42*w*h)
 const values=[]
 for(let f=0;f<42;f++){
    const [cx,cy]=circle(f);let hit=0,union=0
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
       const keep=(x-cx)**2+(y-cy)**2<=45**2,visible=stdout[(f*h+y)*w+x]>127
       if(keep&&visible)hit++
       if(keep||visible)union++
    }
    values.push(hit/Math.max(1,union))
 }
 console.log('透明 MOV 每帧 IoU 最小值和平均值',Math.min(...values),values.reduce((a,b)=>a+b,0)/values.length)
 assert(Math.min(...values)>.88)
 await repo.edit([{op:'activate',id:ref}],'回原始',p().revision)
 const before=p().revision
 await assert.rejects(()=>run(params('物体抠像，抠出“红色的轿车”，用片段帧 15。',{useAI:true})),/没有找到可靠/)
 assert.equal(p().revision,before)
 await run(params(raw))
 const multiple=mediaBy(p(),clip().asset)!
 assert.equal(multiple.portrait!.subject!.anchors.length,3)
 assert(multiple.portrait!.subject!.anchors.at(-1)!.empty)
 console.log('语义定位、复核、透明 MOV、空目标、精确多点与隐藏全部通过')
 const apply=(prompt:string)=>run(params(prompt,{ids:p().media.map(a=>a.id)}))
 assert.equal(objectTask('跟踪“黄色圆形”并打码，强度80%。')?.treatment?.op,'mosaic')
 assert.equal(objectTask('移除“黄色圆形”并补齐背景，前后各参考18帧。')?.treatment?.span,18)
 assert.equal(objectTask('移除“黄色圆形”并补齐背景，前后各参考18帧。')?.label,'黄色圆形')
 assert(!objectTask('标题为“跟踪物体打码”，不要抠出物体'))
 await apply('沿用选区，给目标加马赛克，强度80%。')
 const mosaic=mediaBy(p(),clip().asset)!
 assert.equal(mosaic.portrait?.subject?.treatment?.op,'mosaic')
 assert.equal(mosaic.portrait?.subject?.treatment?.power,80)
 assert.equal(mosaic.portrait?.subject?.anchors.length,3)
 assert.equal(clip().effects?.length||0,0)
 assert.equal(clip().blur||0,0)
 await apply('沿用选区，只虚化背景，强度 45%。')
 const blurred=mediaBy(p(),clip().asset)!
 assert.equal(blurred.portrait?.subject?.treatment?.op,'blur')
 assert(blurred.portrait?.invert)
 assert.equal(clip().blur||0,0)
 await apply('沿用选区，改为黑白遮罩')
 assert.equal(mediaBy(p(),clip().asset)!.portrait?.subject?.treatment?.op,'alpha')
 assert.equal(mainTrack(active(p()),'video').matte,undefined)
 await apply('撤下物体抠像，恢复原片')
 assert.equal(clip().asset,a.id)
 const fixed=await apply('选中镜头移除物体并补齐背景，片段帧15，保留点(172,120)，前后各参考 24 帧。')
 console.log(fixed.notes)
 assert.equal(mediaBy(p(),clip().asset)!.portrait?.subject?.treatment?.op,'repair')
 assert.equal(active(p()).tracks.flatMap(t=>t.clips).length,1)
 console.log('选区局部效果、移除、背景虚化与全片效果互不干扰')
}
check().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
