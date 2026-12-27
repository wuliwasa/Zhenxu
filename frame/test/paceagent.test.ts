import {setup} from './util'
import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {type JobSpec,active,uid,lengthOf,mainTrack} from '../core/model'
import {orderPreview,runAgent} from '../agent/director'
import {Job,Jobs} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {Media,probe} from '../desktop/media'
import {validate} from '../core/edit'
import {adjustPace} from '../core/pace'
import {getChart,scanChart} from '../desktop/pace'
import {pacingSamples} from './pace-jig'
async function test(){
 setup()
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'参照组片 '+uid(),w:640,h:360,fps:30})
 const dir=path.dirname(repo.file)
 const {guide,sources}=await pacingSamples(dir)
 const renamed=path.join(dir,'附加样片.mkv')
 await fs.copyFile(guide,renamed)
 const files=await Promise.all([guide,...sources,renamed].map(x=>probe(x)))
 const [ref,a,b,c,copy]=files
 await repo.edit([{op:'import',media:files}],'导入',repo.require().revision)
 const seq=()=>active(repo.require())
 const clips=()=>mainTrack(seq(),'video').clips
 const go=async(prompt:string,opts:Partial<JobSpec>={})=>{
    const spec:JobSpec={mode:'auto',ids:[],export:false,prompt,useAI:false,faceCheck:false,...opts}
    const pre=orderPreview(repo.require(),spec)
    assert.equal(pre.modeLabel,'参照剪辑');console.log(pre.summary)
    assert.equal(pre.sourceCount,opts.ids?.length===2?1:3)
    const r=await runAgent(repo,media,spec,{language:'zh',maxFrames:8},new Job('agent','参照任务',()=>{}))
    console.log(r.message,r.notes.slice(3,10),r.report.issues.map(i=>i.name))
    validate(repo.require())
    assert(seq().tracks.every(t=>t.clips.every(c=>c.asset!==ref.id&&c.asset!==copy.id)))
    return r
 }
 const first=await go('按参考片“参照 看节奏”的切点和运动方向组片，关闭素材原声，无字幕，复检并导出',{export:true})
 assert.equal(first.report.frames,96)
 assert(first.snapshot&&first.file)
 assert.deepEqual(clips().map(c=>c.start),[0,24,66])
 assert.deepEqual(clips().map(c=>c.asset),[a.id,b.id,c.id])
 assert(clips().every(c=>c.muted))
 const scan=await scanChart(repo.require(),ref.id,new Job('scenes','提取节奏',()=>{}))
 const sheet=await getChart(repo.require(),ref.id,scan.key)
 const cross=adjustPace(sheet,0,'join',1,{join:'mix',width:8})
 const fade=adjustPace(cross,0,'join',2,{join:'fade',width:8})
 await go('按参考节奏表，色调优先，保留标记，匹配色调 32%，剪成 2 秒',{pace:{sheet:fade,source:ref.id}})
 assert.equal(lengthOf(seq()),60)
 assert.deepEqual(clips().map(c=>c.asset),[c.id,b.id,a.id])
 assert.deepEqual(clips().map(c=>c.start+(c.seam?.right||0)),[0,15,41])
 assert.equal(clips()[1].seam?.left,3)
 assert.equal(clips()[2].fadeIn,2)
 assert.equal(seq().marks.length,3)
 assert.equal(clips()[0].grade?.secondary?.match?.amount,.32)
 await repo.edit([{op:'tag',id:ref.id,patch:{reference:true}}],'设为参考',repo.require().revision)
 assert(repo.require().media[0].reference)
 await go('按参考片节奏剪一条，第二镜保持平稳 → 第 1 镜调成黑白',{pace:{pins:[{row:0,asset:b.id,offset:.4}],drive:true}})
 assert.equal(clips()[0].asset,b.id);assert.equal(clips()[0].offset,.4);assert(clips()[0].keys.length)
 assert.equal(clips()[0].saturation,0)
 const revision=repo.require().revision
 await assert.rejects(()=>go('按参考片节奏剪成 9 秒，不足时停止',{ids:[ref.id,a.id]}),/缺少/)
 assert.equal(repo.require().revision,revision)
 const held=await go('按参考片节奏剪成 9 秒',{ids:[ref.id,a.id]})
 assert.equal(lengthOf(seq()),270)
 for(let f=0;f<270;f++)assert.equal(clips().filter(c=>c.start<=f&&c.start+c.len>f).length,1,'定格补足 F'+f)
 assert(!held.report.issues.some(i=>i.name==='画面空档'))
 assert(clips().some(c=>c.freeze))
 await go('按参考片节奏剪成 3 秒，不够允许复用',{ids:[ref.id,a.id]})
 assert.equal(lengthOf(seq()),90)
 assert(clips().some(c=>c.note?.includes('复用')))
 console.log('自动分析 · 时间重排 · 参考隔离 · 叠化 · 关键帧 · 指定入点 · 复检交付通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
