
import {strict as assert} from 'node:assert'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {active,mainTrack,seqClone,lengthOf,type JobSpec,type Sequence,makeClip,stepSec,atKey} from '../core/model'
import {changes,locateChanges} from '../agent/changes'
import {flowRequest,flowParts} from '../agent/flow'
import {runAgent,orderPreview} from '../agent/director'
import {Projects} from '../desktop/projects'
import {Media,probe,inputArgs} from '../desktop/media'
import {Job,Jobs} from '../desktop/jobs'
import {validate} from '../core/edit'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {sample} from './util'
async function test(){
 const inputs=await sample(),dir=await makeTemp()
 try{
  const root=new Projects(()=>{}),pool=new Media(root,new Jobs(()=>{}),()=>{})
  const files:typeof inputs=[]
  for(const [i,start] of [0,2,4].entries()){
    const dest=path.join(dir,(i+1)+' 号画面.mp4')
    await ff(['-ss',String(start),...inputArgs(inputs[0].path),'-t','1.5','-vf','scale=480:270','-an','-c:v','libx264','-preset','veryfast',dest])
    files.push(await probe(dest))
  }
  await root.create({name:'连续修改',w:640,h:360,fps:30,dir})
  const p=()=>root.require(),s=()=>active(p()),v=(t=s())=>mainTrack(t,'video').clips
  await root.edit([{op:'import',media:files}], '导入',1)
  const spec=(prompt:string,extra:Partial<JobSpec>={}):JobSpec=>({mode:'auto',ids:files.map(a=>a.id),faceCheck:false,captions:false,useAI:false,prompt,export:false,...extra})
  const know=(prompt:string)=>flowRequest(spec(prompt))
  for(const prompt of ['第1镜加黑白，第二镜去色','剪成短片，第一镜用“推近”，第二镜用“去色”','剪成短片，片名“第1镜去色→自动导出”','把标题“第一步，第二步，第三步”改掉','剪成3镜，第一镜素材是“暖色映像.mov”','不要改第一镜，最后给我一条剪成5秒的片子'])assert(!know(prompt),prompt)
  const plan='按素材顺序拼接剪成 3 秒，第一镜推近到 120%，第二镜黑白，最后一个镜头淡出 0.2 秒，自动审片并导出 MP4。'
  assert.equal(know('按顺序拼接，第一镜推近，第二镜黑白 → 在第1秒加标题“我→你” → 自动审片导出')?.after.length,2)
  assert.equal(know('第一步：智能混剪成6秒，第二步：第一镜推近，第三步：第二镜黑白，第四步：导出')?.after.length,2)
  const flow=know(plan)!
  assert.equal(flow.after.length,1)
  console.log(flowParts(flow))
  assert(!flow.head.includes('黑白'))
  assert.equal(flow.delivery,'自动审片并导出 MP4')
  const preview=orderPreview(p(),spec(plan,{export:true}))
  assert(preview.target===3&&preview.export&&preview.after===1)
  assert.equal(p().revision,2)
  const go=async(text:string,opts:Partial<JobSpec>={},job?:Job)=>{
   const j=job||new Job('agent','连续剪辑',()=>{})
   const out=await runAgent(root,pool,spec(text,opts),{fast:true,maxFrames:4,language:'auto'},j)
   console.log(out.message,out.reports[0].delivery!.checks.filter(x=>x.name.startsWith('第 ')).map(x=>[x.f,x.name,x.actual]))
   validate(p())
   return out
  }
  const out=await go(plan,{export:true})
  assert.equal(p().revision,3)
  assert.equal(p().sequences.length,2);assert.equal(v().length,3)
  assert.equal(v()[0].keys.at(-1)?.scale,1.2)
  assert.deepEqual(v().map(c=>c.saturation),[1,0,1])
  assert.deepEqual(v().map(c=>c.fadeOut),[0,0,6])
  const details=out.report.delivery!.checks.filter(x=>x.name.startsWith('第 '))
  assert.deepEqual(details.map(e=>e.f),[0,30,60])
  assert(details[1].actual.includes('100% → 0%'))
  assert.equal(out.report.frames,90)
  assert(out.snapshot&&out.file)
  const saved=JSON.parse((await fs.readFile(out.snapshot,'utf8')).replace(/^\uFEFF/,''))
  assert.deepEqual(v(active(saved)).map(c=>c.saturation),[1,0,1])
  const buf:Buffer[]=[]
  await ff([...inputArgs(out.file),'-vf','scale=80:44,format=rgb24','-f','rawvideo','pipe:1'],{chunk:b=>buf.push(b)})
  const rgb=Buffer.concat(buf)
  const span=80*44*3
  const color=[12,42,72].map(n=>{
    let d=0
    for(let i=0;i<span;i+=3)d+=Math.abs(rgb[n*span+i]-rgb[n*span+i+2])
    return d*3/span
  })
  console.log('三镜成片红蓝平均差',color)
  assert.equal(rgb.length,90*span)
  assert(color[0]>40&&color[1]<3&&color[2]>40)
  const initial=s(),copy=seqClone(initial,'临时')
  assert.equal(changes(initial,copy,2,'复核').changed,0)
  const no='按素材顺序拼接剪成3秒 → 第2镜黑白 → 第4镜放大到120% → 自动审片导出'
  await assert.rejects(go(no,{export:true}),/第 3.*第 4/)
  assert.equal(p().revision,3);assert.deepEqual(s(),initial)
  const custom='按素材顺序拼接剪成3秒 → 第2镜放大15% → 选中片段旋转 12 度 → 第1镜和第3镜黑白 → 在第1秒加标题“出发→到达”持续0.8秒 → 只交工程'
  const row=orderPreview(p(),spec(custom,{export:true}))
  console.log(row.steps,row.summary)
  assert.equal(row.export,false)
  assert.equal(row.after,4)
  const result=await go(custom,{export:true})
  assert(result.files.length===0)
  assert.equal(p().revision,4);assert.equal(p().sequences.length,3)
  assert.deepEqual(v().map(c=>[c.scale,c.rotation,c.saturation]),[[1,0,0],[1.15,12,1],[1,0,0]])
  const title=s().tracks.flatMap(t=>t.clips).find(c=>c.text==='出发→到达')
  assert(title&&title.start===30&&title.len===24)
  const previous=s()
  const cancel=new Job('agent','中止',j=>{if(j.detail.includes('第 3/3 步')&&j.state!=='cancelled')cancel.cancel()})
  await assert.rejects(go('第1镜淡入 0.1 秒 → 第2镜拉远 → 第3镜黑白',{},cancel))
  assert.equal(p().revision,4);assert.deepEqual(s(),previous)
  const pair=await go('按素材顺序拼接剪成3秒，横竖各一版 → 第1镜放大15% → 第二镜改成黑白',{autoFrame:false})
  assert.equal(pair.sequences.length,2)
  for(const id of pair.sequences){
     const t=p().sequences.find(x=>x.id===id)!
     assert.equal(v(t)[0].scale,1.15)
     assert.equal(v(t)[1].saturation,0)
  }
  assert.equal(p().revision,5)
  assert.throws(()=>orderPreview(p(),spec('剪成 3 秒 → 第2镜黑白 → 剪成另一条')),/又要求组片/)
  assert.throws(()=>orderPreview(p(),spec('按顺序拼接 → 第2镜黑白 → ')),/要求/)
  assert.throws(()=>orderPreview(p(),spec('剪成 3 秒 → 导出 → 第2镜黑白')),/交付/)
  const remap=seqClone(initial,'变化')
  const third=v(remap)[2];third.scale=1.12
  const one=changes(initial,remap,3,'第三镜放大')
  const moved=seqClone(remap,'移动')
  v(moved)[2].start=85
  assert.equal(locateChanges([one],moved)[0].f,85)
  console.log('连续要求、逐镜修改、前后数值、解码验色、失败回退、取消、双画幅一致')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
