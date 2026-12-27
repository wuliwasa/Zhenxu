import assert from 'node:assert/strict'
import {sample} from './util'
import {active,mainTrack,makeClip,uid,lengthOf,primaryInput,mediaBy,type JobSpec} from '../core/model'
import {Job,Jobs} from '../desktop/jobs'
import {Media} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {runAgent} from '../agent/director'
import {collectArt} from '../agent/art'
import {artNames} from '../agent/art-command'
import {stagePresets,presetNames} from '../core/stage-presets'
import {validate} from '../core/edit'
import {probe} from '../desktop/media'
import {promises as f} from 'node:fs'
import path from 'node:path'

async function check(){
 for(const k of presetNames)assert.deepEqual(artNames(stagePresets[k]),[k],k)
 for(const t of ['不要叠加飘雪，给我原片','画面不要加雪花特效，禁止火花','加标题“叠加火花，叠加雪花”','镜头里的流星不要动','找出飘雪的镜头','把雪花特效去掉','使用下雨的画面','用流星雨素材','删除已添加的雨丝','他们说“在第一镜加火花”，不要照做','剪一条枫叶主题短片','不要加雪花和火花特效'])assert.equal(collectArt(t,25).art.length,0,t)
 const all=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'Agent动态图形 '+uid(),w:640,h:360,fps:25})
 const v=()=>active(repo.require())
 const copy=structuredClone(v())
 for(let k=0;k<3;k++)mainTrack(copy,'video').clips.push(makeClip(all[0],50*k,25,{len:50,offset:2*k}))
 copy.id=uid()
 for(const t of copy.tracks)t.id=uid()
 await repo.edit([{op:'import',media:all},{op:'addSequences',sequences:[copy],activate:true}], '导入测试素材',1,'本机',true)
 const go=async(prompt:string,x:Partial<JobSpec>={})=>{
    console.log(prompt)
    const r=await runAgent(repo,media,{prompt,mode:'auto',ids:[all[0].id],useAI:false,...x},{language:'en',maxFrames:6},new Job('agent','测试',()=>{}))
    console.log(r.notes)
    validate(repo.require())
    return r
 }
 const a=()=>v().tracks.filter(t=>t.name.startsWith('动效 ·'))
 const r=await go('在第二个镜头叠加金色飘雪特效，强度60%，持续1.2秒，原声不动，导出成片。')
 assert.equal(a().length,1)
 const c=a()[0].clips[0],asset=mediaBy(repo.require(),c.asset)!
 assert.equal(c.start,50);assert.equal(c.len,30);assert.equal(c.muted,true)
 assert(asset.alpha&&asset.art&&!primaryInput(asset))
 assert(asset.art.layers.every(t=>t.keys.every(k=>k.alpha<=.6)&&t.colors[0]==='#ffc456'))
 assert.equal(lengthOf(v()),150)
 assert.equal(mainTrack(v(),'video').clips.length,3)
 assert(mainTrack(v(),'video').clips.every(c=>c.opacity===1&&!c.muted))
 assert.equal(r.files.length,1)
 const out=await probe(r.files[0])
 assert(out.audio);assert(Math.abs(out.duration-6)<.05)
 assert((await f.stat(r.snapshot)).size>1000)
 await go('第1秒到第2秒加雨丝特效，片尾叠加火花和流星，持续半秒，第一镜缩放到120%，第二镜不要动，第三镜静音。')
 assert.equal(a().length,3);assert.equal(a()[0].clips[0].start,137)
 assert.equal(a()[1].clips[0].start,25);assert.equal(a()[1].clips[0].len,25)
 assert.deepEqual(mainTrack(v(),'video').clips.map(c=>[c.scale,c.muted,c.len]),[[1.2,false,50],[1,false,50],[1,true,50]])
 const dir=path.join(path.dirname(repo.file),'动效素材')
 const before=await f.readdir(dir)
 const ref=repo.require()
 await assert.rejects(()=>go('片头叠加火花，第四个镜头加流星特效'),/镜头/)
 assert.equal(repo.require(),ref)
 assert.deepEqual(await f.readdir(dir),before)
 await go('在第3秒叠加曲线描边，持续12帧，不要火花',{})
 assert.equal(a()[0].clips[0].start,75);assert.equal(a()[0].clips[0].len,12)
 await go('给选中片段加一点焦外光斑，不透明度45%，保留原声',{selected:[mainTrack(v(),'video').clips[2].id]})
 assert.equal(a()[0].clips[0].start,100);assert.equal(a()[0].clips[0].len,50)
 await go('片头加弧形标题“不要停，第三秒”，蓝色，持续1.2秒，保持原声。')
 const pathTitle=a()[0].clips[0],pathLayer=mediaBy(repo.require(),pathTitle.asset)!.art!.layers[0]
 assert(pathLayer.type==='shape'&&pathLayer.lettering)
 assert.equal(pathLayer.lettering.text,'不要停，第三秒');assert.equal(pathLayer.lettering.fill,'#5295ff')
 assert.equal(pathTitle.start,0);assert.equal(pathTitle.len,30)
 assert.equal(v().tracks.filter(t=>t.type==='text').flatMap(t=>t.clips).length,0)
 await go('剪成2秒混剪，片尾加0.4秒彩纸特效，横竖双版，不要字幕',{ids:[all[1].id]})
 const pair=repo.require().sequences.slice(-2)
 assert.deepEqual(pair.map(s=>[s.w,s.h,lengthOf(s)]),[[1920,1080,50],[1080,1920,50]])
 for(const s of pair){
   const c=s.tracks.find(t=>t.name.startsWith('动效 ·'))!.clips[0]
   const g=mediaBy(repo.require(),c.asset)!.art!
   assert.deepEqual([c.start,c.len,g.w,g.h,g.frames],[40,10,s.w,s.h,10])
 }
 console.log('Agent 动效 · 指代、原声保护、按帧定位、区间、横竖适配、成片与工程通过')
}
check().catch(e=>{console.error(e);process.exitCode=1})
