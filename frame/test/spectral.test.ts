import assert from 'node:assert/strict'
import path from 'node:path'
import {sample} from './util'
import {active,mainTrack,mediaBy,findClip,clamp} from '../core/model'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {previewAudio,readSignal,commitSound} from '../desktop/spectral'
import {changeSignal,section,noiseModel,energy,dbValue,WindowFFT,zoneAt,spansAt} from '../core/frequency'
import {fftSizes,fullZone,brushZone,pairedRepair,soundSource,validSpectrum,sampleRate as sr,type Spectrum} from '../core/spectral'
import {validate,apply} from '../core/edit'
async function test(){
 const assets=await sample(),dir=await makeTemp()
 const job=()=>new Job('spectral','修音验收',()=>{})
 try{
   const file=path.join(dir,'双声道校对.mov')
   await ff([...inputArgs(assets[0].path),...inputArgs(assets[3].path),'-map','0:V:0','-map','1:a:0','-c:v','copy','-c:a','pcm_s24le','-ar','48000','-af','pan=stereo|c0=c0|c1=0.5*c0','-t','6',file])
   const a=await probe(file)
   assert(a.duration>5)
   const repo=new Projects(()=>{})
   await repo.create({name:'频谱修音验收',w:640,h:360,fps:30,dir})
   const get=()=>repo.require()
   const raw=await repo.edit([{op:'import',media:[a]},{op:'add',asset:a.id,offset:.27,start:15,len:150,patch:{db:-7,audioIn:3,audioOut:6}}],'声画原片',1)
   const c=mainTrack(active(get()),'video').clips[0],id=c.id
   const orig=soundSource(get(),id)
   assert.equal(orig.first,12960);assert.equal(orig.length,sr*5)
   const {range}=orig
   const src=await readSignal(a,2,range)
   const print={a:range.a,b:range.a+sr,auto:true}
   const profile=section(src,print)
   assert(energy(src.pcm).rms>.002)
   const gain=fullZone('gain',range.a+501,range.b-20700)
   gain.db=-12;gain.side='left';gain.edge=0;gain.fade=0
   const factor=10**(-12/20)
   for(const size of fftSizes){
      const plan={size,zones:[gain]}
      const changed=changeSignal(src,plan)
      let e=0,outside=0,other=0
      for(let i=0;i<src.pcm.length;i+=2){
         const v=src.pcm[i],t=range.a+(i>>1)
         if(t>=gain.a&&t<gain.b)e=Math.max(e,Math.abs(changed.pcm[i]-v*factor))
         else if(v!==changed.pcm[i])outside++
         if(changed.pcm[i+1]!==src.pcm[i+1])other++
      }
      console.log('窗',size,'误差上限',e,'框外、右声道变化',outside,other)
      assert(e<1e-6&&outside===0&&other===0)
   }
   const side=changeSignal(src,{size:4096,zones:[{...gain,side:'width'}]})
   const mid=changeSignal(src,{size:4096,zones:[{...gain,side:'center'}]})
   let err=0
   for(let i=0;i<src.pcm.length;i+=2){
      const x=src.pcm[i],y=src.pcm[i+1]
      err=Math.max(err,Math.abs(side.pcm[i]+side.pcm[i+1]-x-y),Math.abs(mid.pcm[i]-mid.pcm[i+1]-x+y))
   }
   console.log('中侧声道分离误差上限',err)
   assert(err<1e-6)
   // Analyze the spectrum of the supplied speech. No generated tones.
   const response=(y:Float32Array,hz:number)=>{
      const f=Math.PI*2*hz/sr,k=2*Math.cos(f),n=3*sr
      let b=0,c=0
      for(let i=0;i<n;i++){
         const a=y[(sr+i)*2]*(.5-.5*Math.cos(2*Math.PI*i/n))+k*b-c
         c=b;b=a
      }
      return b*b+c*c-k*b*c
   }
   for(const mains of [50,60] as const){
      const fixed=changeSignal(src,{size:512,zones:[{...fullZone('hum',range.a,range.b),mains,edge:0}]})
      const level=(shift:number)=>{
         let pre=0,post=0
         for(let hz=mains+shift;hz<950;hz+=mains){
            pre+=response(src.pcm,hz);post+=response(fixed.pcm,hz)
         }
         return 10*Math.log10(post/pre)
      }
      const center=level(0),adjacent=level(13)
      console.log('工频',mains,'谐波中心变化',center,'相隔 13Hz 处变化',adjacent)
      assert(center< -16&&Math.abs(adjacent)<.01)
   }
   const band={...gain,side:'both' as const,lo:340,hi:800,db:-18}
   const selectedBand=changeSignal(src,{size:8192,zones:[band]})
   for(const hz of [132,205,395,440,700,930,1170]){
      const change=10*Math.log10(response(selectedBand.pcm,hz)/response(src.pcm,hz))
      console.log(hz,'Hz',change)
      assert(Math.abs((hz>=340&&hz<=800?-18:0)-change)<.05)
   }
   const brush=brushZone({...gain,side:'both',db:-48},{time:8400,radius:580,line:[[25000,1700],[39000,2600],[200000,400]]},range)
   const zones=[gain,brush,fullZone('ess',range.a+271,range.b-1102),fullZone('clean',range.a,range.b),fullZone('hum',range.a,range.b-16)]
   assert.equal(zoneAt([brush,zones[3]],39000,2600),0)
   assert.equal(zoneAt([brush,zones[3]],160000,2600),1)
   assert.equal(zoneAt([{...brush,off:true},zones[3]],39000,2600),1)
   const reversed={...brush,brush:{...brush.brush!,line:[...brush.brush!.line].reverse()}}
   for(let x=17000;x<207000;x+=737){
     const f=spansAt(brush,x).flat().map(v=>v.toFixed(4))
     assert.deepEqual(f,spansAt(reversed,x).flat().map(v=>v.toFixed(4)))
   }
   const plan:Spectrum={size:4096,zones,print}
   assert(validSpectrum(plan)&&!validSpectrum({...plan,size:5 as any})&&!validSpectrum({...plan,zones:[{...brush,db:Infinity}]}))
   const profilePower=noiseModel(profile,4096,true)
   const t0=performance.now()
   const selected=changeSignal(src,plan,profilePower)
   console.log('五次频谱编辑耗时',Math.round(performance.now()-t0),'ms',dbValue(energy(src.pcm).rms),dbValue(energy(selected.pcm).rms))
   const task={id,plan},cancel=job();cancel.cancel()
   await assert.rejects(commitSound(repo,get(),task,cancel))
   assert.throws(()=>apply(get(),[{op:'spectral',request:task}]),/频谱修音/)
   const result=await commitSound(repo,get(),task,job())
   const asset=mediaBy(get(),result.asset)!
   assert(asset.restored&&asset.streams?.[0].channels===2)
   assert.equal(result.ids[0],pairedRepair(get(),active(get()),id))
   const output=await readSignal(asset,2,{a:0,b:orig.length})
   let errors=0,max=0
   for(let i=0;i<output.pcm.length;i++){
     const d=Math.abs(output.pcm[i]-selected.pcm[i])
     if(d!==0)errors++
     max=Math.max(max,d)
   }
   console.log('重新解码与预听一致性',errors,max,result.stats)
   assert.equal(errors,0)
   const repaired=findClip(active(get()),result.ids[0])!.c
   assert.equal(repaired.group,findClip(active(get()),id)!.c.group)
   assert(findClip(active(get()),id)!.c.muted)
   assert.equal(repaired.db,-7);assert.equal(repaired.audioIn,3);assert.equal(repaired.audioOut,6)
   const address=repo.file
   await repo.open(address,true)
   validate(get())
   const x=soundSource(get(),repaired.id)
   assert.equal(x.source.id,a.id);assert.deepEqual(x.prior?.plan,plan)
   const page=await previewAudio(get(),{project:get().id,revision:get().revision,id:repaired.id,span:{a:range.a+2*sr,b:range.b}})
   const start=sr*4
   assert.deepEqual(page.pcm,src.pcm.subarray(start))
   await repo.edit([{op:'split',id:repaired.id,frame:75}],'音轨剪短',get().revision)
   const r=active(get()).tracks.flatMap(t=>t.clips).find(c=>c.type==='audio'&&c.start===75)!
   assert(r)
   const before=soundSource(get(),r.id)
   assert.equal(before.first,range.a+2*sr)
   await commitSound(repo,get(),{id:r.id,plan},job(),true)
   const restored=findClip(active(get()),r.id)!.c
   assert.equal(restored.asset,a.id)
   assert.equal(restored.offset,before.first/sr)
   validate(get())
   console.log('本机频谱编辑、分块、重开、分割保留与声音还原通过')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
