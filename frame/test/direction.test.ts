
import assert from 'node:assert/strict'
import {arcs,arcBody,pinnedName,changePin,amount,copyArc,readArc,arcPrompt,arcTimeline,fitFrames,cutCount} from '../core/direction'
import {active,project,uid,type Asset,type Transcript} from '../core/model'
import {type Shot} from '../agent/analyze'
import {distribute,framing,maximum} from '../agent/arc-fit'
import {cast,type CastScope} from '../agent/arc-select'
import {instructions,parseGoal} from '../agent/intents'
import {wholeAssembly} from '../agent/direct'
import {orderPreview} from '../agent/director'
import type {SceneFeature} from '../core/scenes'
import {sample} from './util'
import {processTask} from '../desktop/tracking'
async function main(){
 assert.equal(arcBody('导演模式 · 动作预告，建议镜长=1/2/2/1/1.5，4 镜 → 片名「导演剪辑」'),'4 镜 → 片名「导演剪辑」')
 assert.equal(readArc('导演剪辑 · 漫画短剧，动作预告风格')?.name,'漫画短剧')
 for(const [body,whole] of [['从全部素材中选 4 个镜头，原声保留原样',false],['原样保留同期声，剪成 9 秒',false],['不用完整拼接',false],['每段完整',true],['全部素材原样拼接',true],['给片头加标题「完整拼接」',false]] as const)assert.equal(wholeAssembly({mode:'mix',prompt:'导演剪辑，'+body} as any),whole,body)
 let seed=61793
 const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 for(const arc of arcs){
    assert.deepEqual(readArc(instructions(arcPrompt(arc))),arc)
    const q=copyArc(arc)
    q.weight[0]=17;q.pace[3]=2.6;q.motion[1]=35;q.marks=false
    assert.deepEqual(readArc(instructions(arcPrompt(q))),q)
    for(const n of [1,2,3,4,5,6,8,30,60,220,1200]){
      const rows=arcTimeline(q,n,n*40+2,30000/1001)
      assert(rows.every(v=>v.len>=1&&v.stage>=0&&v.stage<=4))
      assert.equal(rows.at(-1)!.first+rows.at(-1)!.len,n*40+2)
      assert.equal(rows.length,n)
      if(n>=5)assert.equal(new Set(rows.map(v=>v.stage)).size,5)
    }
 }
 assert(!readArc(instructions('添加片名「导演剪辑」，不要导演模式')))
 assert.throws(()=>readArc('导演剪辑，分段占比=1/2/3/4/0'))
 assert.equal(readArc('导演剪辑，剪一条产品广告')!.name,'商品展示')
 assert(cutCount(arcs[1],30)>cutCount(arcs[4],30)*2)
 for(let i=0;i<2400;i++){
    const n=1+Math.floor(random()*130),weights=Array.from({length:n},()=>.01+random())
    const cap=weights.map(()=>1+Math.floor(random()*200))
    const target=Math.max(n,Math.ceil(amount(cap)*random()*1.3))
    const pieces=fitFrames(weights,cap,target,1+Math.floor(10*random()))
    assert.equal(amount(pieces),Math.min(amount(cap),target))
    assert(pieces.every((a,i)=>Number.isInteger(a)&&a<=cap[i]&&a>=1))
 }
 const refs=await sample()
 const p=project('节奏',640,360,30)
 const a:Asset={...refs[0],id:uid(),duration:2,audio:true}
 const b:Asset={...refs[1],id:uid(),duration:6}
 const pictures=[a,b,refs[2]]
 p.media=pictures
 const sources=new Map(pictures.map(v=>[v.id,v]))
 const shot=(a:Asset,start=0,end=a.duration,score=.8):Shot=>({a:a.id,start,end,point:start+(end-start)*.52,sig:a.id+start,score,line:'',motion:.05})
 const clips=[shot(a),shot(b)],arc=copyArc(arcs[3])
 arc.weight=[20,20,20,20,20]
 const t:Transcript={language:'zh',words:[{s:1.8,e:2.18,t:'关键词'}],lines:[]}
 const profiles=new Map<string,SceneFeature[]>([[a.id,Array.from({length:60},(_,i)=>[i/30,.8,'sig',.1,i>=55] as SceneFeature)]])
 const transcripts=new Map([[a.id,t]])
 const before=distribute(arc,clips,sources,profiles,transcripts,30,120,false)
 const after=distribute(arc,clips,sources,profiles,transcripts,30,120)
 console.log('对白与暗端点',before.after,after.after,after.edits.map(q=>q.span.len))
 assert.equal(before.after.broken,1)
 assert.equal(before.after.weak,1)
 assert.equal(after.after.broken,0)
 assert.equal(after.after.weak,0)
 assert(after.moved===2)
 assert.equal(amount(after.edits.map(x=>x.span.len)),120)
 const worker=await processTask({mode:'arc-fit',pack:[arc,clips,sources,profiles,transcripts,30,120,true]})
 assert.deepEqual(worker,after)
 const unit={...arc,weight:[100,1,1,1,1]}
 for(const fps of [1,12,23.976,25,29.97,30,50,60,100,120]){
    for(const t of [2,3,31,120,187,1024]){
       const output=distribute(unit,clips,sources,profiles,transcripts,fps,t)
       for(const q of output.edits){
          const n=maximum(q.shot,sources.get(q.shot.a)!,fps)
          assert(q.span.len>0&&q.span.len<=n)
          assert(q.span.offset>=q.shot.start-.000001&&q.span.offset+q.span.len/fps<=q.shot.end+.0001)
       }
    }
 }
 const m=framing(shot(a),a,30,after.parts[0],profiles.get(a.id))
 assert.throws(()=>m(61))
 const pool=[shot(a),shot(b,0,2),shot(b,2,4),shot(b,4,6),shot(refs[2],0,4)]
 const setup={mode:'auto' as const,prompt:'导演剪辑 · 节奏快剪，剪成 6 秒，按素材顺序，使用 4 个镜头，复检',useAI:false,ids:pictures.map(v=>v.id)}
 const goal=parseGoal(setup,active(p))
 const options:CastScope={pool,assets:sources,goal,arc,initial:pool.slice(0,3),frames:180,fps:30,original:true,allowShuffle:false,ask:4,required:new Set([pool.at(-1)!]),boosts:new Map(),ranked:[pool[3],pool[0]],votes:new Map(),ordered:true,notes:[]}
 const result=cast({...options,notes:[]})
 assert.deepEqual(await processTask({mode:'arc-select',input:options}),result)
 assert.equal(result.indexes.length,4)
 assert.deepEqual(result.indexes,[...result.indexes].sort((a,b)=>a-b))
 assert(result.indexes.includes(0)&&result.indexes.includes(4))
 const view=orderPreview(p,setup)
 assert.equal(view.modeLabel,'导演剪辑 · 节奏快剪')
 const prompt='导演剪辑 · 动作预告，按时间顺序剪一条 30 秒竖屏 → 第一个镜头加辉光 → 复检导出'
 assert.equal(orderPreview(p,{...setup,prompt}).modeLabel,'导演剪辑 · 动作预告')
 const sourcePool=pool.map((x,i)=>({...x,a:'file'+i,score:i===3?7:.8,line:'',sig:'unique'+i}))
 const catalogue=new Map(sourcePool.map((x,i)=>[x.a,{...b,id:x.a,name:['远景.mp4','明场.mp4','齿轮.mp4','叶片.mp4','外框.mp4'][i]}]))
 const base={...options,ordered:false,original:false,ask:5,pool:sourcePool,initial:sourcePool,assets:catalogue,required:new Set<Shot>(),ranked:[sourcePool[1],sourcePool[3],sourcePool[0]],votes:new Map([[sourcePool[1],{stage:0,description:'亮相'}],[sourcePool[3],{stage:3,description:'演示'}],[sourcePool[0],{stage:4,description:'全貌'}]])}
 const order=(prompt:string)=>cast({...base,goal:{...goal,mode:'mix',prompt},notes:[]}).indexes
 const bind=changePin(changePin('选 5 个镜头','固定首镜','外框.mp4'),'固定尾镜','叶片.mp4')
 assert.equal(pinnedName(bind,'固定首镜'),'外框.mp4')
 assert.equal(changePin(changePin(bind,'固定尾镜',''),'固定首镜',''),'选 5 个镜头')
 const lead=order('导演剪辑，'+bind)
 assert.equal(lead[0],4);assert.equal(lead.at(-1),3)
 const choreo=order('导演剪辑 · 商品展示，先展示明场，收尾用整体远景。')
 assert.equal(choreo[0],1);assert.equal(choreo.at(-1),0);assert.equal(choreo[3],3)
 assert.throws(()=>order('导演剪辑，固定首镜「未知.mp4」'),/不在本次/)
 assert.throws(()=>order('导演剪辑，固定首镜「远景.mp4」，固定首镜「外框.mp4」'),/指定一份/)
 assert.throws(()=>order('导演剪辑，固定尾镜「外框.mp4」，固定首镜「外框.mp4」'),/需要两个/)
 console.log('固定首尾素材、叙事意图、段落错位交换、未知文件和冲突检查通过')
 const mass=Array.from({length:6800},(_,i)=>({...shot(b,0,3),sig:'x'+i,score:random(),motion:random()*.1}))
 console.time('6800 选 440')
 const selected=await processTask<ReturnType<typeof cast>>({mode:'arc-select',input:{...options,pool:mass,initial:mass.slice(0,375),ask:440,required:new Set(),frames:36000,ranked:[],ordered:false}})
 console.timeEnd('6800 选 440')
 assert.equal(selected.indexes.length,440)
 assert.equal(new Set(selected.indexes).size,440)
 console.log('8 种节奏、88 个镜数、2400 组时长分配、分段传递、逐词复查、真实线程通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
