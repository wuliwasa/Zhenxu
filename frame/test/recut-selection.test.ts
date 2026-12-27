import assert from 'node:assert/strict'
import {sample} from './util'
import {active,atKey,project,makeClip,end,lengthOf,newKey} from '../core/model'
import {apply,validate} from '../core/edit'
import {initialScope,targets,checkRequest,type RecutRequest} from '../core/recut-scope'
import {buildRecut,type Change} from '../core/recut'
import {recutIntent} from '../agent/recut-intent'
import {planRecut} from '../agent/recut'
import {frame} from '../desktop/render'
import {Job} from '../desktop/jobs'
async function test(){
 const media=await sample(),p=project('局部重剪',640,360,30),s=active(p)
 p.media=[media[0],media[1],media[3]];const [a,b,m]=p.media
 const [captions,fx,main,,music]=s.tracks
 const clip=(x:number)=>makeClip(a,x,s.fps,{len:60,offset:.25,muted:true})
 const one=clip(0),two=clip(60),three=clip(120)
 main.clips.push(one,two,three)
 const title=makeClip(undefined,31,30,{caption:true,text:'下过，出发',len:25})
 captions.clips.push(title)
 const bed=makeClip(m,0,30,{len:174,db:-7})
 bed.keys=[{...newKey(bed,2),ease:[.1,.86],db:-12},{...newKey(bed,75),db:-4,ease:[.66,.84]},{...newKey(bed,172),db:-8}]
 music.clips.push(bed)
 const effect=makeClip(a,0,30,{len:180,asset:undefined,muted:true,adjustment:true,brightness:1.14})
 fx.clips.push(effect)
 validate(p)
 const original=JSON.stringify(p)
 const req=(range:[number,number],ids:string[]=[],prompt='',variant=0):RecutRequest=>({project:p.id,sequence:p.active,revision:p.revision,range,ids,prompt,variant})
 const rebuild=(request:RecutRequest,...changes:Change[])=>buildRecut(p,{request,changes,summary:'',notes:[],vision:false})
 const plain=(q:RecutRequest)=>rebuild(q,...recutIntent(q,checkRequest(p,q)).actions)
 const job=()=>new Job('recut','测试',()=>{})
 assert.deepEqual(initialScope(p,[three.id,one.id],undefined,8).range,[0,180])
 assert.deepEqual(initialScope(p,[],undefined,70).range,[60,120])
 assert.deepEqual(initialScope(p,[one.id],[12,39],0).range,[12,39])
 const part=req([15,165],[one.id,three.id])
 assert.deepEqual(targets(p,part).map(x=>[x.lo,x.hi]),[[15,60],[120,165]])
 const cut:Change={id:one.id,kind:'detail',from:17,to:42,x:43,y:51,strength:36}
 const attempt=rebuild(part,cut)
 assert.equal(lengthOf(attempt),lengthOf(s))
 assert.equal(attempt.tracks.filter(t=>t.name==='局部重剪')[0].clips[0].muted,true)
 assert.throws(()=>rebuild(part,{...cut,id:two.id,from:68,to:90}),/选区/)
 assert.throws(()=>rebuild(part,{...cut,from:14}),/选区/)
 assert.throws(()=>rebuild(part,{...cut,to:61}),/选区/)
 assert.throws(()=>rebuild(part,cut,cut),/重叠/)
 assert.throws(()=>rebuild({...part,revision:0},cut),/已更改/)
 assert.throws(()=>rebuild({...part,sequence:'missing'},cut),/已更改/)
 assert.throws(()=>rebuild({...part,ids:['gone']},cut),/变化/)
 assert.throws(()=>rebuild({...part,range:[14.5,40]},cut))
 one.locked=true;assert.throws(()=>rebuild(part,cut));delete one.locked
 main.locked=true;assert.throws(()=>rebuild(part,cut));main.locked=false
 assert.throws(()=>rebuild({...part,range:[25,25]},cut),/时间线内/)
 assert.throws(()=>rebuild({...part,range:[0,181]},cut),/时间线内/)
 for(const key of ['offline','changed'] as const){
   const previous=a[key];a[key]=true
   assert.throws(()=>rebuild(part,cut),/离线/)
   assert.throws(()=>rebuild({...part,source:a.id},cut))
   if(previous===undefined)delete a[key];else a[key]=previous
 }
 const combined=plain(req([15,120],[],'把「下过」改成「夏国」，字幕更清晰，压低配乐')).tracks[0].clips[0]
 assert.equal(combined.text,'夏国，出发')
 assert.equal(combined.style!.bg,'#090b10')
 const bg=plain(req([21,147],[],'配乐太大，压低 7 dB')).tracks.at(-1)!.clips[0]
 for(let f=0;f<174;f++){
   const diff=atKey(bed,f).db-atKey(bg,f).db
   if(f<21||f>=147)assert(Math.abs(diff)<1e-7,'区外原音量 '+f+' '+diff)
   else if(f===75)assert.equal(diff,7)
 }
 const intent=(text:string)=>recutIntent(req([15,120],[],text),checkRequest(p,req([15,120])))
 const keep=intent('不要换镜头，不要减少特效，压低配乐')
 assert(!keep.picture)
 assert.deepEqual(keep.actions.map(c=>c.kind),['duck'])
 assert.deepEqual(intent('节奏紧一点，不要降低配乐，字幕不改').actions,[])
 assert.equal(intent('节奏紧一点，不要降低配乐，字幕不改').picture,true)
 assert.throws(()=>intent('不要修改字幕，把「下过」改成「夏国」'),/保留字幕/)
 const mild=plain(req([32,74],[],'减少特效')).tracks[1].clips[0]
 for(let f=0;f<180;f++)if(f<32||f>=74)assert.equal(atKey(mild,f).opacity,1)
 assert.equal(atKey(mild,50).opacity,.5)
 assert.throws(()=>plain(req([38,61],[],'把「下过」改成「夏国」')),/整条/)
 assert.equal(plain(req([30,61],[],'把「下过」改成「夏国」')).tracks[0].clips[0].text,'夏国，出发')
 assert.throws(()=>plain(req([30,61],[one.id],'压低配乐')),/没有可调/)
 for(const prompt of ['导出全片','删除这一段','特效换成小猫','换镜头','重剪并上传','整条时间线重剪'])assert.throws(()=>plain(req([1,120],[],prompt)))
 const roll=rebuild(req([18,90],[one.id,two.id]),{id:two.id,kind:'roll',donor:one.id,from:60,to:65})
 assert.equal(roll.tracks[2].clips[0].offset,2.25)
 assert.throws(()=>rebuild(req([18,90],[two.id]),{id:two.id,kind:'roll',donor:one.id,from:60,to:65}))
 const other=await planRecut(p,{...req([11,49],[one.id]),source:b.id},job(),false,0)
 const take=other.seq.tracks[2].clips[0]
 assert.equal(take.asset,b.id);assert.equal(take.start,11);assert.equal(end(take),49);assert(take.muted)
 const look={...p,active:other.seq.id,sequences:[...p.sequences,other.seq]}
 validate(look)
 for(const f of [0,10,18,49,151]){
   const o=await frame(p,f,180),k=await frame(look,f,180)
   assert.equal(Buffer.compare(o,k)===0,f!==18,'比较真实渲染帧 '+f)
 }
 const auto=await planRecut(p,part,job(),false,0)
 const retry=await planRecut(p,{...part,variant:1},job(),false,0)
 assert.notDeepEqual(auto.plan.changes,retry.plan.changes)
 assert(auto.plan.changes.every(d=>part.ids.includes(d.id)&&d.from>=15&&d.to<=165))
 const accepted=apply(p,[{op:'addSequences',sequences:[auto.seq]}],'剪辑助手','局部重剪',true,true)
 assert.equal(accepted.p.sequences.length,2)
 assert.equal(active(accepted.p).id,auto.seq.id)
 assert.equal(JSON.stringify(p),original)
 console.log('选区与锁定保护、分离片段、切点余量、替换画面、配乐曲线、跨界字幕、特效、重试与 5 帧真实渲染检查通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
