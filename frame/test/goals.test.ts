
import assert from 'node:assert/strict'
import {sample,root} from './util'
import {Job,Jobs} from '../desktop/jobs'
import {Media} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {active,lengthOf,project,makeClip,frameAt,uid,JobSpec,Project,mainTrack} from '../core/model'
import {parseGoal,planEdit} from '../agent/cutter'
import {apply,validate} from '../core/edit'
import {runAgent} from '../agent/director'
import {unload} from '../agent/brain'
import {audit} from '../core/quality'
import {cfg} from '../desktop/system'
async function test(){
 const all=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 const p=project('语义设置',960,540,25);p.media=all
 const s=active(p),v=mainTrack(s,'video')
 const c=makeClip(all[0],0,25,{offset:1,len:60}),d=makeClip(all[0],60,25,{offset:6,len:60})
 v.clips.push(c,d)
 const parse=(prompt:string)=>parseGoal({prompt,mode:'auto',ids:[],selected:[d.id]},s)
 for(const [prompt,m,time] of [['做成三分二十秒的剧情片','story',200],['剪成时长一分半，开头淡入半秒','mix',90],['剪三条切片，每条1分30秒','shorts',90],['选中片段缓慢推进','edit',0],['检查并修复意外黑闪，保留原声','repair',0],['剪成20秒，标题“耳朵里的3分钟”，淡入0.4秒','mix',20],['混剪成两分半钟','mix',150],['混剪成3分钟半','mix',210],['生成字幕','subtitles',0],['混剪成半分钟，开头渐显','mix',30]] as [string,string,number][]){
   const goal=parse(prompt);assert.equal(goal.mode,m,prompt);assert.equal(goal.target,time,prompt)
 }
 assert.equal(parse('剪成 6 秒横竖各一版').paired,true)
 for(const style of ['J','L']){
  const plan=await planEdit(p,parse('选中片段做 '+style+' 剪 0.4 秒'))
  const sound=plan.s.tracks.find(t=>t.name==='交叠原声')!.clips[0]
  assert(sound);assert.equal(sound.start,style==='J'?50:60);assert.equal(sound.len,70);assert.equal(frameAt(sound,80,25),frameAt(d,80,25))
 }
 const fx=await planEdit(p,parse('选中片段用青橙调色，增加35%暗角，胶片颗粒，缓慢推进，降噪，音量降低3dB，圆形转场0.4秒'))
 const right=mainTrack(fx.s,'video').clips[1]
 console.log('指令修改',right)
 assert.equal(right.inFx,'circle');assert.equal(right.fadeIn,10);assert.equal(right.db,-3);assert(right.denoise)
 assert.equal(right.effects?.find(x=>x.kind==='vignette')?.amount,.35);assert.equal(right.effects?.length,2);assert(right.grade);assert(right.keys.length>=2)
 assert.equal(d.keys.length,0)
 const t=await planEdit(p,parse('选中镜头加标题“测试一下”，逐字出现，持续两秒'))
 assert.equal(t.s.tracks[0].clips[0].text,'测试一下');assert.equal(t.s.tracks[0].clips[0].len,50);assert(t.s.tracks[0].clips[0].reveal)
 const no=await planEdit(p,parse('不要翻转，不用放大，禁止删除选中片段，只给它加标题“前3秒删除，静音并旋转90度”'))
 assert.equal(no.s.tracks[0].clips[0].text,'前3秒删除，静音并旋转90度')
 const kept=mainTrack(no.s,'video').clips[1];assert(!kept.flipX&&!kept.muted&&kept.rotation===0&&kept.scale===1)
 const precise=await planEdit(p,parse('选中片段不要暗角，不要淡出，只缩小20%，增加胶片颗粒15%'))
 const item=mainTrack(precise.s,'video').clips[1];assert.equal(item.scale,.8);assert.equal(item.fadeOut,0);assert.equal(item.effects?.length,1)
 assert.equal(item.effects?.[0].amount,.15)
 assert(!parse('混剪，不需要导出').export)
 assert.equal(parse('识别字幕').mode,'subtitles')
 const both=await planEdit(p,parse('选中片段加交叉溶解，原声不要动'))
 assert.equal(both.s.tracks.flatMap(t=>t.type==='audio'?t.clips:[]).length,2)
 await repo.create({name:'全自动多版 '+uid(),w:960,h:540,fps:25})
 await repo.edit([{op:'import',media:all}], '导入测试素材',1)
 const seq=()=>active(repo.require())
 async function go(spec:Partial<JobSpec>,ids:number[]){
    const job=new Job('agent','测试',e=>{if(e.logs.at(-1)===e.detail)console.log(e.detail)})
    const r=await runAgent(repo,media,{prompt:'',mode:'auto',export:true,ids:ids.map(i=>all[i].id),useAI:false,...spec},{language:'en',maxFrames:6},job)
    console.log(r.message,r.notes,r.files)
    validate(repo.require());return r
 }
 const r=await go({prompt:'剪成4秒的混剪，横竖各一版，画面用青橙，保留完整画面，做交叉溶解，保留原声，响度统一为-16 LUFS，不要字幕，导出。'},[0,1,2])
 assert.equal(r.files.length,2);assert.equal(repo.require().sequences.length,3)
 assert.equal(r.reports[0].frames,100);assert.equal(r.reports[1].frames,100)
 assert(r.reports[0].checks.some(x=>x.includes('LUFS')))
 for(const report of r.reports){
    console.log('交付复测',report.measurement,report.delivery?.checks.map(x=>[x.name,x.actual]))
    assert(report.measurement?.audio&&Math.abs(report.measurement.lufs!+16)<1)
    assert(report.delivery?.checks.some(x=>x.name==='镜头转场'&&x.status==='ok'))
 }
 assert.equal(seq().w,1920);assert.equal(repo.require().sequences[2].w,1080)
 await repo.edit([{op:'activate',id:repo.require().sequences[0].id},{op:'add',asset:all[5].id,start:0}], '异常镜头',repo.require().revision)
 const old=seq().id
 const m=await go({prompt:'审片并自动修复短闪黑，保留原声，复检成片'},[5])
 assert(m.files.length===1);assert.notEqual(seq().id,old);assert(seq().tracks.some(t=>t.clips.some(x=>x.repair)))
 assert(!m.report.issues.some(x=>x.name==='疑似黑闪'))
 console.log('指令、J/L、取景、横竖双版、规范响度、成片自主复修通过')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
