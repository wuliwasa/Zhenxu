
import assert from 'node:assert/strict'
import {sample,setup,fixtures,root} from './util'
import {Projects} from '../desktop/projects'
import {apply,validate} from '../core/edit'
import {active,Project,findClip,atKey,mainTrack,frameAt,end,uid,lengthOf} from '../core/model'
import {cfg,run,dirSize} from '../desktop/system'
import {proxy,extractJPEG,waveform,mediaFile} from '../desktop/media'
import {parseSubtitles,srt} from '../core/caption'
import {Job} from '../desktop/jobs'
import {promises as f} from 'node:fs'
async function test(){
  console.time('并行探测 8 份素材')
  const a=await sample()
  console.timeEnd('并行探测 8 份素材')
  console.table(a.map(m=>({name:m.name,fps:m.fps.toFixed(3),duration:m.duration,codec:m.codec,audio:m.audio,w:m.w,h:m.h})))
  assert.equal(a.length,8);assert.equal(a[4].w,3840);assert(a[0].audio);assert.equal(a[2].kind,'image');assert.equal(a[3].kind,'audio')
  const repo=new Projects(()=>{})
  const name='单元验收-'+uid()
  await repo.create({name,w:1920,h:1080,fps:25})
  const edit=(op:any[],label='测试')=>repo.edit(op,label,repo.require().revision)
  await edit([{op:'import',media:a.slice(0,2)}])
  const {ids}=await edit([{op:'add',asset:a[0].id,start:0},{op:'text',start:20,len:24,caption:true,text:'这是中文测试'}])
  const seq=()=>active(repo.require()),video=()=>mainTrack(seq(),'video')
  assert.equal(lengthOf(seq()),300)
  const file=repo.file
  const stale=repo.require().revision-1
  await assert.rejects(()=>repo.edit([{op:'delete',id:ids[0]}],'拒绝',stale))
  await assert.rejects(()=>edit([{op:'delete',id:ids[1]},{op:'trim',id:ids[0],end:899}]))
  assert(findClip(seq(),ids[1]));assert.equal(lengthOf(seq()),300)
  await edit([{op:'key',id:ids[0],frame:0,patch:{scale:1}},{op:'key',id:ids[0],frame:250,patch:{scale:2}},{op:'split',id:ids[0],frame:100}])
  assert.equal(video().clips[1].offset,4);assert(Math.abs(atKey(video().clips[1],25).scale-1.5)<1e-5)
  await edit([{op:'range',start:30,end:60,ripple:true}])
  assert.equal(lengthOf(seq()),270)
  await repo.restore('undo');assert.equal(lengthOf(seq()),300)
  await repo.restore('redo');assert.equal(lengthOf(seq()),270)
  await repo.close();await repo.open(file);await repo.restore('undo')
  assert.equal(lengthOf(seq()),300)
  assert.equal(parseSubtitles(srt(seq())).at(0)?.t,'这是中文测试')
  await edit([{op:'lock',id:ids[0],value:true}]);await assert.rejects(()=>edit([{op:'delete',id:ids[0]}]))
  const dup=await repo.duplicate('便携验收',root,true,new Job('pack','收集',()=>{}))
  await repo.open(dup.file)
  assert.equal(repo.require().media.length,2);assert(!repo.require().media.some(a=>a.offline||a.changed))
  console.log('版本冲突、原子回退、关键帧分割、波纹删除、保存重开、撤销重做、锁定与打包测试通过')
  console.time('4K HEVC 代理')
  await proxy(a[4],()=>{})
  console.timeEnd('4K HEVC 代理')
  console.log('GPU 加速',cfg.gpuOK,'预览帧', (await extractJPEG(a[4],2)).length,'音频波形',(await waveform(a[0])).length)
}
test().catch(e=>{console.error(e);process.exitCode=1})
