
import {Projects} from '../desktop/projects'
import {extractChannels} from '../desktop/channels'
import {canSplit51} from '../core/channels'
import {sample} from './util'
import {makeClip,project,active,mainTrack,uid,track,type OutputSettings} from '../core/model'
import {homeField,matrixAt,speakers,validSpatial,positionKey,pointAt,dropKey} from '../core/spatial'
import {spliceAll,validate,apply} from '../core/edit'
import {Job} from '../desktop/jobs'
import {render} from '../desktop/render'
import {ff,discardTemp,makeTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import assert from 'node:assert/strict'
async function raw(file:string){
 const {stdout}=await ff([...inputArgs(file),'-vn','-map','0:a:0','-c:a','pcm_f32le','-f','f32le','pipe:1'])
 return new Float32Array(stdout.buffer,stdout.byteOffset,stdout.byteLength/4)
}
async function test(){
 const media=await sample(),dir=await makeTemp()
 const p=project('环绕验收',640,360,30),s=active(p);p.media=media
 const sound=media[3],front=mainTrack(s,'video')
 front.clips=[makeClip(media[0],0,30,{len:72,muted:true})]
 const o:OutputSettings={format:'wav',codec:'cpu',quality:'master',qc:true,subs:false}
 const save=async(extra:Partial<OutputSettings>={})=>{
  validate(p)
  const r=await render(p,{...o,surround:true,name:uid(),...extra},dir,new Job('export','空间定位',()=>{}))
  assert.equal((await probe(r.file)).streams?.[0].channels,extra.surround===false?2:6)
  return r
 }
 try{
   const sp={...homeField,width:0}
   assert(validSpatial(sp))
   for(const item of [{x:3},{send:-80},{center:1.2},{y:NaN},{mode:'FZ'},{path:{x:[{f:10,v:.1}],y:[]}}])assert(!validSpatial({...sp,...item} as any))
   const a=mainTrack(s,'audio')
   const base=makeClip(sound,0,s.fps,{len:72,offset:2.2,db:-8})
   a.clips=[base]
   const stereo=await raw((await save({surround:false})).file)
   assert.equal(stereo.length,72*1600*2)
   const path=positionKey(positionKey(positionKey(sp,0,{x:-1,y:0}),36,{x:0,y:0}),71,{x:1,y:1})
   a.spatial=path
   assert.deepEqual(pointAt(dropKey(path,36),0),{x:-1,y:0})
   const double=mainTrack(active(apply(p,[{op:'sequence',patch:{fps:60}}]).p),'audio').spatial!
   assert.deepEqual(pointAt(double,21*2),pointAt(path,21))
   const opened=mainTrack(active(apply(p,[{op:'add',asset:media[0].id,start:12,len:6,mode:'insert'}]).p),'audio').spatial!
   for(let i=12;i<72;i++)assert(Math.abs(pointAt(opened,i+6).x-pointAt(path,i).x)<1e-8)
   const shrink=structuredClone(s)
   spliceAll(shrink,[{start:7,end:19},{start:41,end:45}])
   const cut=mainTrack(shrink,'audio').spatial!
   for(let i=0;i<56;i++){
     const orig=pointAt(path,i<7?i:i<29?i+12:i+16),after=pointAt(cut,i)
     assert(Math.abs(orig.x-after.x)+Math.abs(orig.y-after.y)<1e-8)
   }
   const move=await raw((await save()).file)
   const check=(result:Float32Array,start:number)=>{
    let err=0
    const M=new Float64Array(12)
    for(let i=0;i<result.length/6;i++){
      const n=i+start*1600
      matrixAt(path,n/1600,M)
      for(let j=0;j<6;j++)err=Math.max(err,Math.abs(result[i*6+j]-(stereo[2*n]*M[j*2]+stereo[2*n+1]*M[j*2+1])))
    }
    console.log('移动声像 ·',result.length/6,'采样 · 最大误差',err)
    assert(err<.00004)
   }
   check(move,0)
   check(await raw((await save({range:[12,60]})).file),12)
   a.spatial={...sp,send:-9}
   const low=await raw((await save()).file)
   assert(low.some((v,i)=>i%6===3&&Math.abs(v)>.00003))
   assert(low.every((v,i)=>[2,3].includes(i%6)||v===0))
   a.clips=[];delete a.spatial
   for(const [i,mode] of speakers.entries()){
     const t=track('audio',mode)
     t.clips=[makeClip(sound,i*12,s.fps,{len:12,offset:2.2+i*.03,db:-9})]
     t.spatial={...sp,mode}
     s.tracks.push(t)
   }
   const master=await save()
   const isolated=await raw(master.file),peaks=[0,0,0,0,0,0]
   let leak=0
   assert.equal(isolated.length,72*1600*6)
   for(let i=0;i<isolated.length;i++){
      const idx=i%6,peak=Math.abs(isolated[i])
      if(idx!==Math.floor(i/(1600*12*6)))leak=Math.max(leak,peak)
      peaks[idx]=Math.max(peaks[idx],peak)
   }
   console.log('六声道峰值',peaks,'交叉泄漏',leak)
   assert(peaks.every(x=>x>.001));assert(leak<.00001)
   const repo=new Projects(()=>{})
   await repo.create({name:'母版重组',w:640,h:360,fps:30,dir})
   const asset=await probe(master.file)
   assert(canSplit51(asset.streams![0]))
   await repo.edit([{op:'import',media:[asset]},{op:'add',asset:asset.id,start:0,len:72}],'多声道原片',1)
   const original=mainTrack(active(repo.require()),'audio').clips[0]
   await extractChannels(repo,repo.require(),{id:original.id,asset:asset.id,choices:speakers.map((_,i)=>({stream:0,channel:i,assign51:true})),link:true,mute:true},new Job('channels','逐路拆分',()=>{}))
   assert.deepEqual(active(repo.require()).tracks.filter(t=>t.spatial).map(t=>t.spatial!.mode),speakers)
   const remaster=async(foldDown=false)=>raw((await render(repo.require(),{...o,surround:!foldDown,foldDown,name:uid()},dir,new Job('export','重组',()=>{}))).file)
   const again=await remaster(),folded=await remaster(true)
   assert.equal(again.length,isolated.length)
   assert.equal(folded.length*3,isolated.length)
   let max=0,down=0
   for(let i=0;i<again.length;i++)max=Math.max(max,Math.abs(again[i]-isolated[i]))
   for(let i=0;i<folded.length;i++){
     const c=i%2,n=(i-c)*3,value=isolated[n+c]+Math.SQRT1_2*(isolated[n+2]+isolated[n+4+c])
     down=Math.max(down,Math.abs(folded[i]-value))
   }
   console.log('环绕重组',max,'折叠立体声',down)
   assert(max<1e-6&&down<1e-6)
   for(const opt of [{format:'mov',codec:'prores',mux:true},{format:'mp4',normalize:-18},{format:'webm'}] as Partial<OutputSettings>[]){
    const r=await save(opt)
    console.log('5.1 + 分轨',opt,(await probe(r.file)).streams?.map(x=>x.channels))
    assert(r.report.checks.some(x=>x.includes('已核实声道布局')))
    const pts=await raw(r.file)
    if(opt.format==='mov')assert.deepEqual(pts,isolated)
   }
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
