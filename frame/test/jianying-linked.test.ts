import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {active,end,gain,mainTrack,makeClip,newKey,project,type Asset,type Clip,type Project} from '../core/model'
import {linkedInfo} from '../core/handoff'
import {apply} from '../core/edit'
import {impactOp} from '../core/impact'
import {handoff} from '../desktop/handoff'
import {Job} from '../desktop/jobs'
import {probe} from '../desktop/media'
import {discardTemp,makeTemp} from '../desktop/system'
import {base,fixtures,setup} from './util'

type Span={start:number;duration:number}
type Segment={material_id:string;source_timerange:Span;target_timerange:Span;speed:number;volume:number}
type Material={id:string;path:string;duration:number;has_audio?:boolean;type:string}
type Draft={
 duration:number
 tracks:{type:string;segments:Segment[]}[]
 materials:{videos:Material[];audios:Material[];texts:{id:string;content:string}[]}
}

async function test(){
 setup()
 const [source,music,photo]=await Promise.all(['01 访问.mp4','04 声音.wav','03_灰阶测试.png'].map(file=>probe(path.join(fixtures,file))))
 assert(source.audio&&source.duration>=10)
 const p=project('剪映原片验收',1280,720,30000/1001),s=active(p)
 p.media=[source,music,photo]
 const primary=mainTrack(s,'video'),overlay=s.tracks.find(t=>t.type==='video'&&t!==primary)!
 const first=makeClip(source,0,s.fps,{len:61,offset:2,db:-6})
 const second=makeClip(source,end(first),s.fps,{len:62,offset:5.5,speed:1.5,muted:true})
 const inset=makeClip(source,5,s.fps,{len:50,offset:1,muted:true,scale:.4})
 const still=makeClip(photo,end(inset),s.fps,{len:47})
 const sound=makeClip(music,10,s.fps,{len:40,offset:.25})
 const title=makeClip(undefined,0,s.fps,{len:18,text:'章节标题'})
 const caption=makeClip(undefined,18,s.fps,{len:63,caption:true,text:'听见原声'})
 primary.clips.push(first,second)
 overlay.clips.push(inset,still)
 mainTrack(s,'audio').clips.push(sound)
 mainTrack(s,'text').clips.push(title,caption)
 const before=JSON.stringify(p),dest=await makeTemp(base)
 const job=()=>new Job('exchange','原片关联测试',()=>{})
 const write=(q:Project,folder=dest)=>handoff(q,folder,{target:'draft',source:true},job())
 try{
   const result=await write(p),folder=path.dirname(result.file)
   assert('linked' in result&&result.linked===true)
   assert.equal(path.basename(result.file),'draft_content.json')
   assert.equal(path.dirname(folder),dest)
   assert(!(await fs.readdir(folder,{recursive:true})).some(file=>/\.(mp4|wav)$/i.test(file)),'关联模式不应渲染分镜或重复导出声音')
   const original=await fs.readFile(result.file,'utf8'),doc:Draft=JSON.parse(original)
   const us=(frame:number)=>Math.round(frame*1e6/s.fps)
   const target=(c:Clip)=>({start:us(c.start),duration:us(end(c))-us(c.start)})
   assert.equal(doc.duration,us(end(second)))
   const segments=(kind:string)=>doc.tracks.filter(t=>t.type===kind).flatMap(t=>t.segments)
   const visual=segments('video'),audio=segments('audio'),text=segments('text')
   assert.equal(doc.tracks.filter(t=>t.type==='video').length,2)
   assert.equal(visual.length,4)
   assert.equal(audio.length,1,'视频原声不能再复制到额外的音轨')
   function check(c:Clip,a:Asset){
     const isAudio=c.type==='audio'
     const seg=(isAudio?audio:visual).find(x=>x.target_timerange.start===us(c.start))!
     assert.deepEqual(seg.target_timerange,target(c))
     const media=(isAudio?doc.materials.audios:doc.materials.videos).find(m=>m.id===seg.material_id)!
     assert.equal(path.normalize(media.path),a.path)
     if(a.kind==='image'){assert.equal(media.type,'photo');return}
     if(!isAudio)assert.equal(media.has_audio,true)
     assert.equal(media.duration,Math.round(a.duration*1e6))
     assert.equal(seg.source_timerange.start,Math.round(c.offset*1e6))
     assert.equal(seg.speed,c.speed)
     // Targets are rounded at absolute frame boundaries. Source times can
     // differ by a microsecond if the clip starts at a fractional frame time.
     assert(Math.abs(seg.source_timerange.duration-c.len*c.speed*1e6/s.fps)<=2)
     assert(seg.source_timerange.start>0&&seg.source_timerange.start+seg.source_timerange.duration<media.duration,'左右两侧均应保留可拖回的原片')
     assert(Math.abs(seg.volume-(c.muted?0:gain(c.db)))<.00001)
   }
   check(first,source);check(second,source);check(inset,source);check(still,photo);check(sound,music)
   assert.equal(text.length,2)
   for(const cue of [title,caption]){
     const seg=text.find(x=>x.target_timerange.start===us(cue.start))!
     assert.deepEqual(seg.target_timerange,target(cue))
     assert.equal(JSON.parse(doc.materials.texts.find(t=>t.id===seg.material_id)!.content).text,cue.text)
   }
   assert.equal(JSON.stringify(p),before)
   const fx=apply(p,[impactOp(s,'shockwave',5),impactOp(s,'snow',12,{seconds:2}),
     impactOp(s,'punch',84),impactOp(s,'speedlines',99),impactOp(s,'mist',53),
     impactOp(s,'shockwave',30,{strength:0})]).p
   const effects=active(fx).tracks.flatMap(t=>t.clips).filter(c=>c.adjustment)
   const wave=effects.find(c=>c.start===5)!
   const mist=effects.find(c=>c.start===53)!
   wave.name='用户重命名'
   mist.name='冲击波'
   const effectInfo=()=>linkedInfo(fx).effectNames.sort()
   assert.deepEqual(effectInfo(),['冲击波','震动','冲刺','雪花'].sort())
   wave.hidden=true
   assert(!effectInfo().includes('冲击波'))
   wave.hidden=false
   wave.optics![0].local=1
   assert(!effectInfo().includes('冲击波'))
   delete wave.optics![0].local
   wave.optics![0].off=true
   assert(!effectInfo().includes('冲击波'))
   delete wave.optics![0].off
   wave.keys=[{...newKey(wave,0),opacity:0}]
   assert(!effectInfo().includes('冲击波'))
   wave.keys=[]
   wave.scale=.5
   assert(!effectInfo().includes('冲击波'))
   wave.scale=1
   wave.crop.l=.1
   assert(!effectInfo().includes('冲击波'))
   wave.crop.l=0
   const tracks=active(fx).tracks
   const upper=mainTrack(active(fx),'video')
   tracks.unshift({...upper,id:'upper'})
   assert(!effectInfo().includes('冲击波'))
   tracks.shift()
   const baseDoc=JSON.parse(await fs.readFile((await write(fx)).file,'utf8'))
   assert.equal(baseDoc.materials.video_effects.length,0,'默认关联模式不启用剪映原生特效')
   const out=await handoff(fx,dest,{target:'draft',source:true,nativeEffects:true},job())
   const native:Draft&{materials:{video_effects:{id:string;name:string;resource_id:string;apply_target_type:number}[]}}=JSON.parse(await fs.readFile(out.file,'utf8'))
   const lanes=native.tracks.filter(t=>t.type==='effect')
   assert(lanes.length>=2)
   assert.equal(native.materials.video_effects.length,4)
   assert.equal(native.tracks.flatMap(t=>t.type==='audio'?t.segments:[]).length,1)
   assert.deepEqual(native.tracks.filter(t=>t.type==='video').flatMap(t=>t.segments.map(seg=>seg.source_timerange)),visual.map(seg=>seg.source_timerange))
   for(const lane of lanes){
     let until=0
     for(const seg of lane.segments){
       const time=seg.target_timerange
       assert(time.start>=until)
       until=time.start+time.duration
       assert.deepEqual(time,target(effects.find(c=>us(c.start)===time.start)!))
       const material=native.materials.video_effects.find(m=>m.id===seg.material_id)!
       assert.equal(material.apply_target_type,2)
       assert.match(material.resource_id,/^\d+$/)
       if(time.start===us(5))assert.equal(material.name,'冲击波')
     }
   }
   await assert.rejects(write(p,folder),/草稿总目录/)
   const variant=structuredClone(p),v=active(variant),row=mainTrack(v,'video'),c=row.clips[0]
   c.keys=[{...newKey(c,0),db:-60,opacity:0},newKey(c,30),newKey(c,60)]
   mainTrack(v,'audio').muted=true
   v.tracks.find(t=>t.type==='video'&&t!==row)!.hidden=true
   assert(linkedInfo(variant).approximate)
   assert.equal(linkedInfo(variant).images,0)
   const varied:Draft=JSON.parse(await fs.readFile((await write(variant)).file,'utf8'))
   assert.equal(varied.tracks.filter(t=>t.type==='video').length,1)
   assert(!varied.materials.videos.some(m=>path.normalize(m.path)===photo.path))
   assert.equal(varied.tracks[0].segments[0].volume,gain(-6))
   assert.equal(varied.tracks.find(t=>t.type==='audio')!.segments[0].volume,0)
   assert.equal(varied.materials.videos[0].duration,Math.round(source.duration*1e6))
   const frozen=structuredClone(p)
   mainTrack(active(frozen),'video').clips[0].freeze=true
   assert(linkedInfo(frozen).blocked)
   await assert.rejects(write(frozen))
   const retry=await write(p)
   assert.notEqual(retry.file,result.file)
   const contents=(await fs.readdir(dest)).sort()
   for(const change of [{offline:true},{changed:true},{size:source.size+1},{sample:'0'.repeat(64)},{path:path.join(dest,'不存在.mp4')},{path:fixtures}]){
     const q=structuredClone(p)
     Object.assign(q.media[0],change)
     await assert.rejects(write(q))
   }
   const tooLong=structuredClone(p)
   mainTrack(active(tooLong),'video').clips[1].offset=source.duration-.1
   await assert.rejects(write(tooLong),/超过原素材/)
   assert.deepEqual((await fs.readdir(dest)).sort(),contents,'失败时不得留下半成品')
   assert.equal(await fs.readFile(result.file,'utf8'),original)
   assert.equal(JSON.stringify(p),before)
   console.log('剪映原片关联通过，双向余量、变速、同源多剪点、叠层、单独音轨、原声静音、图片与文字、无效素材和原稿保护')
 }finally{await discardTemp(dest)}
}
test().catch(err=>{console.error(err);process.exitCode=1})
