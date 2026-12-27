
import assert from 'node:assert/strict'
import {sample} from './util'
import {Projects} from '../desktop/projects'
import {Media,probe} from '../desktop/media'
import {Jobs,Job} from '../desktop/jobs'
import {active,mainTrack,uid,end,lengthOf,makeClip,type Asset,type Transcript,type Sequence} from '../core/model'
import {runAgent} from '../agent/director'
import {unload} from '../agent/brain'
import {parseGoal} from '../agent/intents'
import {pairCues,cueWindows,terms,placed,clipTags,type Row} from '../agent/coverage'
import {alternatives,applyRecut} from '../agent/storyline'
import {validate} from '../core/edit'
import {type Shot} from '../agent/analyze'
async function test(){
 const all=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'配画 '+uid(),w:640,h:360,fps:25})
 await repo.edit([{op:'import',media:all}], '原片',1)
 const current=()=>active(repo.require())
 const snap=()=>structuredClone(current())
 const job=()=>new Job('agent','配画验证',()=>{})
 const mix=parseGoal({ids:[],mode:'mix',prompt:'完整保留旁白，按句子配画面'},current())
 const pics=['瀑布 山林','江南 水乡','日落 码头','江南 河流'].map((tag,i)=>({...all[2],tag,id:uid(),hash:String(i+1).repeat(32)}))
 const shots:Shot[]=pics.map((a,i)=>({a:a.id,sig:a.hash,start:0,end:5,motion:.06,score:.84,point:0,line:''}))
 const content=['日落的时候。','江南的水乡。','还有一条瀑布。']
 const text=content.map((t,i)=>({t,s:i*3+.1,e:i*3+2.8}))
 const cues=cueWindows(text,25,225,4,3)
 const ctx={required:new Set<Shot>(),boosts:new Map<Shot,number>()}
 const tags=await clipTags(shots,pics)
 const r=pairCues({windows:cues,audio:[],length:225},shots,pics,shots,ctx,tags,mix,25,[])
 assert.deepEqual(r.rows.map(v=>shots.indexOf(v.shot)),[2,1,0]);assert.equal(end(r.rows.at(-1)!.clip),225)
 const duplicate=[0,0,1].map((i,n)=>placed(shots[i],pics[i],n*50,50,25,'',true))
 const swaps=alternatives(duplicate,shots,pics,ctx,tags,mix,25)
 assert.equal(swaps.length,1);assert(swaps[0].fixed);assert(applyRecut(duplicate,swaps[0],25,[],'测试'))
 assert.equal(new Set(duplicate.map(r=>r.shot)).size,3)
 const old=structuredClone(duplicate);assert(!applyRecut(duplicate,swaps[0],25,[],'重复套用'));assert.deepEqual(old,duplicate)
 const before=[0,0].map((i,n)=>placed(shots[i],pics[i],n*50,50,25,'',true))
 for(const change of [{repairs:0},{prompt:'素材顺序'},{prompt:'原样'}])assert.equal(alternatives(before,shots,pics,ctx,tags,{...mix,...change},25).length,0)
 assert.equal(alternatives(before,shots,pics,{...ctx,required:new Set([shots[0]])},tags,mix,25).length,0)
 assert.equal(alternatives(before.map(x=>({...x,clip:{...x.clip,muted:false}})),shots,pics.map(a=>({...a,audio:true})),ctx,tags,mix,25).length,0)
 console.log('三段配画标签命中，重复指纹换镜、限额、顺序、对白与必留保护均通过')
 async function go(ids:number[],prompt:string,target=0,output=false){
   const result=await runAgent(repo,media,{prompt,ids:ids.map(i=>all[i].id),target,mode:'auto',export:output,captions:true,useAI:false},{language:'en',maxFrames:6},job())
   const s=current(),v=mainTrack(s,'video'),a=mainTrack(s,'audio')
   console.log(prompt,lengthOf(s),result.notes)
   assert.equal(s.name.slice(0,4),'旁白配画')
   validate(repo.require())
   assert(v.clips.length&&v.clips.every((c,i)=>c.muted&&(!i||c.start===end(v.clips[i-1]))))
   assert.equal(end(v.clips.at(-1)!),lengthOf(s))
   assert(a.clips.length&&a.clips.every(c=>c.asset===all[3].id&&!c.muted))
   assert(end(a.clips.at(-1)!)<=lengthOf(s))
   assert(s.tracks[0].clips.length>0)
   if(output){
    const file=await probe(result.files[0])
    assert(file.audio&&Math.abs(file.duration-lengthOf(s)/s.fps)<.05)
    assert(!result.report.issues.some(x=>/黑场|黑闪|黑画面/.test(x.name)))
   }
   return snap()
 }
 const one=await go([1,3],'旁白按句配画，不要原声',0,true)
 assert.equal(lengthOf(one),Math.round(all[3].duration*25));assert(mainTrack(one,'video').clips.at(-1)!.freeze&&one.marks.length)
 const two=await go([1,2,3],'配音加上图片和画面，完整保留旁白，剪成 6 秒',6)
 assert.equal(lengthOf(two),Math.round(all[3].duration*25))
 assert(mainTrack(two,'video').clips.every(c=>!c.freeze))
 const three=await go([1,2,3],'把旁白剪成 8 秒短片，去掉大停顿，配画面。',8,true)
 assert.equal(lengthOf(three),200);assert(end(mainTrack(three,'audio').clips.at(-1)!)>=160)
 assert(mainTrack(three,'audio').clips.every(c=>c.offset>0))
 const rev=repo.require().revision
 await assert.rejects(go([1,3],'使用完整旁白，不要定格'),/原片长度不足/)
 assert.equal(repo.require().revision,rev)
 console.log('不足画面定格与标记、保护全句、短配音、字幕和拒绝定格通过')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
