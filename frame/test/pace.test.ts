import {measureSource} from '../desktop/pace'
import {processTask} from '../desktop/tracking'
import {choosePace,type MaterialSlice,type Matching} from '../core/pace-match'
import {resolvePace} from '../agent/pace-command'
import {project,active} from '../core/model'
import {setup} from './util'
import {pacingSamples} from './pace-jig'
import {makeTemp,discardTemp} from '../desktop/system'
import {measurePace,paceSchedule,readPace,adjustPace,movementName} from '../core/pace'
import {detectScenes,savedScenes} from '../desktop/scenes'
import {probe} from '../desktop/media'
import {Job} from '../desktop/jobs'
import assert from 'node:assert/strict'
async function test(){
 setup()
 const dir=await makeTemp()
 try{
   const {guide,sources}=await pacingSamples(dir)
   const a=await probe(guide)
   const job=new Job('scenes','参照切点',()=>{})
   const index=await detectScenes(a,job,undefined,30,true)
   assert.equal(index.frames,96)
   const sheet=measurePace(a,index,30)
   console.log('参考镜头',sheet.rows.map(x=>[x.at,x.width,x.join,movementName(x),x.dx,x.stability,x.movement,x.rgb]))
   assert.deepEqual(sheet.rows.map(r=>r.at),[0,24,66])
   assert.deepEqual(sheet.rows.map(movementName),['左移','平稳','右移'])
   assert.equal((await savedScenes(a,undefined,30,true))?.frames,96)
   const p=project('参照实验',640,360,30)
   p.media=[a,...await Promise.all(sources.map(v=>probe(v)))]
   const inputs=p.media.slice(1)
   const pool=(await Promise.all(inputs.map(x=>measureSource(x,active(p),job)))).flat()
   const names=pool.map(x=>movementName(x.look))
   console.log('可选镜头',names)
   assert.deepEqual(names,['左移','平稳','右移'])
   const rows=paceSchedule(sheet,30)
   const picks=choosePace(rows,pool,30,{match:'movement'})
   assert.deepEqual(picks.picks.map(x=>x.i),[0,1,2])
   const tone=choosePace(rows,pool,30,{match:'tone'})
   console.log('色调优先',tone.picks.map(x=>x.i))
   assert.deepEqual(tone.picks.map(x=>x.i),[2,1,0])
   const pin=choosePace(rows,pool,30,{pins:[{row:0,asset:pool[2].asset,offset:.2}]})
   assert.equal(pin.picks[0].i,2)
   assert.equal(pin.picks[0].offset,.2)
   assert.throws(()=>choosePace(rows,[pool[0]],30,{shortage:'strict'}))
   const parsed=resolvePace(p,{mode:'auto',prompt:'按参考片“参照 看节奏”的节奏剪成 2 秒，色调匹配 30%，关闭素材原声，关闭字幕',ids:[]})!
   assert.equal(parsed.goal.target,2)
   assert.equal(parsed.goal.pace!.grade,.3)
   assert.equal(parsed.goal.pace!.silent,true)
   assert.equal(parsed.assets.length,3)
   assert.throws(()=>resolvePace(p,{mode:'auto',prompt:'按参考片“参照 看节奏”的节奏剪成 2 秒',ids:[inputs[0].id]}))
   assert.throws(()=>resolvePace(p,{mode:'auto',prompt:'按参考片“参照 看节奏”的节奏剪成 2 秒',ids:[],useCloud:true}))
   const rescale=paceSchedule(sheet,29.97,1.6)
   assert.deepEqual(rescale.map(r=>r.at),[0,12,33])
   assert.equal(rescale.reduce((n,r)=>n+r.length,0),48)
   const pair=adjustPace(sheet,0,'delete',1)
   const move=adjustPace(adjustPace(pair,23,'add'),24,'move',1)
   assert.deepEqual(move.rows.map(x=>x.at),[0,24,66])
   const transition=adjustPace(move,0,'join',2,{join:'mix',width:12})
   assert.equal(transition.rows[2].width,12)
   assert(!JSON.stringify(readPace({...sheet,file:'info'} as any)).includes('info'))
   assert.throws(()=>readPace({...sheet,rows:[sheet.rows[2]]}))
   assert.throws(()=>readPace({...sheet,rows:[{...sheet.rows[0],dx:NaN}]}))
   assert.throws(()=>paceSchedule(sheet,24,.04))
   let state=319114
   const rng=(n:number)=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>3)%n
   for(let trial=0;trial<60;trial++){
     const hz=[24,29.97,30,48,60][rng(5)]
     const lots=Array.from({length:4+rng(16)},(_,i):MaterialSlice=>{
       const v=pool[rng(3)],start=rng(10)/hz,out=start+(rng(100)+12)/hz
       return {...v,asset:String(i),in:start,out,point:(start+out)*.5}
     })
     let start=0
     const order=Array.from({length:4+rng(30)},(_,index)=>{
       const row={...rows[rng(3)],index,length:2+rng(90),at:start}
       start+=row.length
       return row
     })
     const r=choosePace(order,lots,hz,{})
     assert(r.loss<=r.prior+1e-5)
     const taken=new Set<string>()
     for(const [i,pick] of r.picks.entries()){
       const seg=lots[pick.i]
       assert(pick.offset>=seg.in-.000001&&pick.offset+pick.len/hz<=seg.out+.000001)
       assert.equal(pick.len+pick.hold,order[i].length)
       const f=Math.round((pick.offset-seg.in)*hz)
       if(!pick.len)continue
       for(let k=-pick.spareIn;k<pick.len+pick.spareOut;k++){
         const key=pick.i+':'+(f+k)
         assert(!taken.has(key),'原片或转场区间重复 '+key)
         taken.add(key)
       }
     }
   }
   const lots=Array.from({length:1500},(_,i)=>({...pool[i%3],asset:'asset'+i}))
   const schedule=Array.from({length:360},(_,i)=>({...rows[i%3],index:i}))
   const startTime=performance.now()
   let ticks=0
   const timer=setInterval(()=>ticks++,10)
   try{
      const r=await processTask<Matching>({mode:'pace',plan:schedule,slices:lots,fps:30,opts:{},rounds:2})
      assert.equal(r.picks.length,360)
      assert(!r.picks.some(q=>q.hold||q.reused))
      assert(ticks>0)
      console.log('360 镜匹配 1500 份候选',Math.round(performance.now()-startTime)+' ms，主线程定时响应',ticks)
      const ctrl=new AbortController()
      const pending=processTask<Matching>({mode:'pace',plan:schedule,slices:lots,fps:30,opts:{},rounds:2},ctrl.signal)
      ctrl.abort()
      await assert.rejects(()=>pending)
   }finally{clearInterval(timer)}
   console.log('节奏表、精确切点、运动估计、变帧率、手动校正与导入校验通过')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
