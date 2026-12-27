import assert from 'node:assert/strict'
import {diffSnapshot,joinSnapshot} from '../core/transaction'
import {validate,apply,type Op} from '../core/edit'
import {active,mainTrack,uid,type Snapshot,type Project,makeClip,sequence} from '../core/model'
import {timeline} from './util'
import {viewClips,hitAt} from '../core/timeline-index'
const shape=(p:Project)=>JSON.stringify(p)
const snap=(project:Project):Snapshot=>({project,file:'local',history:[],undo:true,redo:false})
async function main(){
 let p=await timeline()
 const origin=mainTrack(active(p),'video').clips[0].id
 const secondary=sequence('旁路',1920,1080,24)
 p.sequences.push(secondary)
 const check=(ops:Op[],delta=true)=>{
  const old=shape(p)
  const r=apply(p,ops,'test','transaction',true,true)
  assert.equal(shape(p),old,'previous project was mutated')
  validate(r.p)
  const changes=diffSnapshot(p,snap(r.p))
  if(delta)assert(changes)
  if(changes){
    const back=joinSnapshot(structuredClone(p),structuredClone(changes))!
    assert.deepEqual(back.project,r.p)
    assert(!joinSnapshot(back.project,changes))
  }
  p=r.p
  return r.ids
 }
 check([{op:'key',id:origin,frame:2,patch:{x:.2}},{op:'key',id:origin,frame:18,patch:{x:.6}}])
 check([{op:'set',id:origin,patch:{x:.26}},{op:'key',id:origin,frame:14,patch:{opacity:.8}}])
 const [part]=check([{op:'split',id:origin,frame:30}])
 check([{op:'speed',id:part,value:1.5},{op:'trim',id:origin,start:5,end:22}])
 check([{op:'group',ids:[origin,part]}])
 check([{op:'move',id:part,track:active(p).tracks[1].id,start:20},{op:'slip',id:part,seconds:.02}])
 check([{op:'marker',frame:23,text:'复查'}])
 check([{op:'project',patch:{brief:'试读'}},{op:'track',id:active(p).tracks[1].id,patch:{db:-3}}])
 check([{op:'newTrack',type:'text'},{op:'text',track:'$last',start:0,len:30,text:'标题'},{op:'set',id:'$last',patch:{text:'标题一'}}])
 const layer=mainTrack(active(p),'text')
 check([{op:'trackMatte',id:active(p).tracks[2].id,source:layer.id,mode:'alpha',hide:true}])
 check([{op:'delete',ids:[origin,part]}])
 check([{op:'newSequence',name:'三小时 1 万条字幕'}],false)
 const t=mainTrack(active(p),'text')
 t.clips=Array.from({length:10000},(_,i)=>makeClip(undefined,i*32,30,{text:'对白 '+i,len:26,caption:true}))
 const chosen=t.clips[3221]
 const r=apply(p,[{op:'set',id:chosen.id,patch:{text:'修改'}}],'test','single',true,true)
 const message=diffSnapshot(p,snap(r.p))!
 const bytes=JSON.stringify(message).length
 console.log('1万条字幕修改1条，增量字符数',bytes);assert(bytes<4000)
 const all=t.clips.map(c=>c.id)
 console.time('一万条批量样式')
 const z=apply(p,[{op:'set',ids:all,patch:{opacity:.84}}],'test','many',true,true)
 console.timeEnd('一万条批量样式')
 assert(mainTrack(active(z.p),'text').clips.every(c=>c.opacity===.84))
 assert(t.clips.every(c=>c.opacity===1))
 const gone=apply(p,[{op:'delete',ids:all}],'test','remove',true,true)
 assert.equal(mainTrack(active(gone.p),'text').clips.length,0)
 assert.equal(viewClips(t,chosen.start+1,chosen.start+2)[0].id,chosen.id)
 assert.equal(hitAt(t,chosen.start+4,.2)?.id,chosen.id)
}
main().catch(e=>{console.error(e);process.exitCode=1})
