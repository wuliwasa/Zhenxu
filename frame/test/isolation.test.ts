import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {sample} from './util'
import {active,mainTrack,mediaBy,findClip} from '../core/model'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {render} from '../desktop/render'
import {Projects} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {readSignal} from '../desktop/spectral'
import {previewSplit,commitSplit,stopSplit} from '../desktop/isolation'
import {type SeparateMode,baseLevels,isolatedInput,splitPlan,pairedStems,listenOriginal} from '../core/isolation'
import {validate,apply} from '../core/edit'
async function test(){
 const assets=await sample(),dir=await makeTemp()
 const job=()=>new Job('isolate','分轨验收',()=>{})
 try{
  const file=path.join(dir,'采样定位.mov')
  await ff([...inputArgs(assets[0].path),...inputArgs(assets[3].path),'-map','0:V:0','-map','1:a:0','-c:v','copy','-c:a','pcm_s24le','-ar','48000','-af','pan=stereo|c0=c0|c1=0.6*c0','-t','6',file])
  const a=await probe(file),repo=new Projects(()=>{})
  await repo.create({name:'分轨验收',w:640,h:360,fps:30,dir})
  const get=()=>repo.require()
  await repo.edit([{op:'import',media:[a,assets[3]]},{op:'add',asset:a.id,offset:.145,start:12,len:85,speed:1.2,patch:{db:-3,audioIn:5,audioOut:8}}],'入轨',1)
  const c=mainTrack(active(get()),'video').clips[0],id=c.id
  const orig=isolatedInput(get(),id)
  assert.equal(orig.first,6960)
  assert.equal(orig.length,163200)
  const {range}=orig
  const src=await readSignal(a,2,range)
  const req=(method:SeparateMode,bin=false)=>({id,method,levels:baseLevels(method),bin})
  const preview=(method:SeparateMode)=>previewSplit(get(),{project:get().id,revision:get().revision,id,method,at:range.a})
  assert.throws(()=>splitPlan(get(),{...req('bands'),levels:[0,15]}))
  assert.throws(()=>splitPlan(get(),{...req('clean'),levels:[0,Infinity]}))
  assert.throws(()=>splitPlan(get(),{...req('clean'),levels:[-60,-60]}))
  assert.throws(()=>apply(get(),[{op:'isolate',request:req('clean')}]),/分离/)
  const cancel=job()
  cancel.cancel()
  await assert.rejects(commitSplit(repo,get(),req('clean'),cancel))
  const cut=preview('clean')
  stopSplit();await assert.rejects(cut)
  for(const name of ['clean','high','voice','bands'] as const){
    const t0=performance.now()
    const data=await preview(name)
    const pcm=data.pcm.map(b=>new Float32Array(b))
    const original=pcm.pop()!
    assert.deepEqual(original,src.pcm)
    assert.equal(data.stats.samples,orig.length)
    assert(pcm.length===(name==='bands'?4:2))
    let peakDiff=0
    for(let i=0;i<original.length;i++)peakDiff=Math.max(peakDiff,Math.abs(original[i]-pcm.reduce((n,v)=>n+v[i],0)))
    assert(peakDiff<1e-6)
    assert(data.stats.levels[0].rms>.002)
    console.log(name,Math.round(performance.now()-t0),'ms',peakDiff)
    if(name!=='bands')continue
    const result=await commitSplit(repo,get(),{...req(name),levels:[0,-60,-4,0]},job())
    assert.equal(result.ids.length,4)
    validate(get())
    const m=pairedStems(get(),id)!
    assert(m?.original.c.muted&&m.parts.length===4)
    for(const [i,part] of m.parts.entries()){
      assert.equal(part.c.start,c.start);assert.equal(part.c.speed,c.speed);assert.equal(part.c.audioIn,5)
      assert.equal(part.c.db,-3);assert.equal(part.c.audioOut,8)
      assert.equal(part.c.group,m.original.c.group)
      assert.equal(part.t.db,i===2?-4:0);assert.equal(part.t.muted,i===1)
      const q=mediaBy(get(),part.c.asset)!
      assert(q.separated&&q.separated.method===name&&q.separated.index===i)
      const wav=await readSignal(q,2,{a:0,b:orig.length})
      let maxDiff=0
      for(let k=0;k<wav.pcm.length;k++)maxDiff=Math.max(maxDiff,Math.abs(wav.pcm[k]-pcm[i][k]))
      assert(maxDiff<1e-5,'试听与落盘差异 '+maxDiff)
    }
    const exact=structuredClone(get())
    const unit=pairedStems(exact,id)!
    for(const {c,t} of [...unit.parts,unit.original]){
      c.speed=1;t.db=0;t.muted=false
    }
    const mix=async()=>{
       const movie=await render(exact,{format:'wav',quality:'master',codec:'cpu',subs:true,qc:true},dir,job())
       const raw=(await ff([...inputArgs(movie.file),'-f','f32le','-ar','48000','-ac','2','pipe:1'])).stdout
       return new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
    }
    const merged=await mix()
    listenOriginal(exact,id,true)
    const originalPass=await mix()
    assert.equal(merged.length,originalPass.length)
    let peak=0,total=0
    for(let j=0;j<merged.length;j++){const d=merged[j]-originalPass[j];peak=Math.max(peak,Math.abs(d));total+=d*d}
    console.log('总线 24 位 WAV 原声与四轨比较',merged.length/2,'采样，峰值差',peak,'RMS',Math.sqrt(total/merged.length))
    assert(peak<1e-5)
    const old=structuredClone(get())
    const pair=pairedStems(old,id)!
    pair.parts[0].c.locked=true
    assert.throws(()=>listenOriginal(old,id,true))
    delete pair.parts[0].c.locked;pair.parts[0].c.start++
    assert(!pairedStems(old,id))
    pair.parts[0].c.start--;pair.parts[2].c.muted=true
    listenOriginal(old,id,true)
    assert(!pair.original.c.muted&&pair.parts.every(k=>k.c.muted))
    listenOriginal(old,id,false)
    assert(pair.original.c.muted&&pair.parts[2].c.muted&&!pair.parts[0].c.muted)
    mediaBy(old,pair.parts[2].c.asset)!.separated!.index=4
    assert.throws(()=>validate(old),/分轨/)
    await repo.open(repo.file,true)
    validate(get())
    assert(pairedStems(get(),result.ids[2])?.original.c.muted)
    await repo.edit([{op:'compare-stems',id,original:true}],'切回原片',get().revision,'本机',true,get().id)
    assert(!pairedStems(get(),id)!.original.c.muted)
    await repo.edit([{op:'compare-stems',id,original:false}],'启用分轨',get().revision,'本机',true,get().id)
    assert(pairedStems(get(),id)!.original.c.muted)
  }
  const v=await repo.edit([{op:'add',asset:assets[3].id,start:133,len:14}],'原录音',get().revision)
  const q=await commitSplit(repo,get(),{...req('clean',true),id:v.ids[0]},job())
  assert(!q.ids.length&&q.assets.length===2)
  assert.equal(mediaBy(get(),q.assets[0])!.streams![0].channels,assets[3].streams![0].channels)
  validate(get())
  assert(!(await fs.readdir(path.dirname(repo.file))).some(n=>n.startsWith('.zx-job-')))
  console.log('4 种人声处理，浮点分轨、起点/速度、A/B、原声保护、取消、重开和再编辑通过')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
