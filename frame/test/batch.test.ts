
import path from 'node:path'
import {promises as f} from 'node:fs'
import assert from 'node:assert/strict'
import {root,timeline} from './util'
import {uid,active,mainTrack,seqClone,type Task} from '../core/model'
import {templates,type BatchRequest,batchTitle,queuePieces} from '../core/batch'
import {queueState,resumeBatch,processQueue,updatePreset,savedPresets} from '../desktop/batch'
import {Job} from '../desktop/jobs'
import {probe} from '../desktop/media'
import {cfg,run} from '../desktop/system'
async function test(){
 const p=await timeline(),s=active(p),t=seqClone(s,'另一条')
 p.sequences.push(t);t.in=20;t.out=70
 const folder=path.join(root,'批量导出',uid())
 const preset=(id:string)=>{const x=templates.find(v=>v.key===id);assert(x,id);return x}
 const request:BatchRequest={sequences:[s.id,t.id],mode:'points',pattern:batchTitle,presets:[preset('publish'),preset('subtitle')],folder}
 s.marks=[12,36,84].map(frame=>({id:uid(),frame,text:'第 '+frame+' 帧',kind:'note' as const}))
 assert.equal(queuePieces(p,{...request,mode:'marks'}).length,10)
 assert.equal(queuePieces(p,{...request,mode:'shots'}).length,12)
 const current=mainTrack(s,'video').clips[1]
 const one=queuePieces(p,{...request,sequences:[s.id],mode:'selection',selection:[current.id]})
 assert.deepEqual(one.map(x=>[x.lo,x.hi]),[[75,135],[75,135]])
 const silent={key:'edited',label:'本地预设'+uid(),options:{...preset('preview').options,bitrate:850,gop:12,silent:true,codec:'cpu' as const,height:360}}
 const ids=await updatePreset({add:silent})
 assert((await savedPresets())[0].options.silent)
 assert(!(await updatePreset({remove:ids[0].key})).some(x=>x.label===silent.label))
 const batch=queueState(p,{...request,presets:[silent,preset('subtitle')]})
 let persisted:Task|undefined
 const job=new Job('batch','测试中断',()=>{})
 job.state.state='running'
 await assert.rejects(processQueue(p,batch,job,async t=>{persisted=structuredClone(t);if(t.result?.batch?.rows[0]?.state==='done')job.cancel()}),/取消/)
 assert.equal(persisted!.result.batch.rows[0].state,'done')
 const file=persisted!.result.batch.rows[0].files[0],check=await probe(file)
 assert(!check.audio)
 const key=await run(cfg.probe,['-v','error','-select_streams','v:0','-show_entries','packet=pts_time,flags','-of','json',file],{})
 const packets=JSON.parse(key.stdout.toString()).packets
 const frames=packets.flatMap((x:any,i:number)=>x.flags.includes('K')?[i]:[])
 assert(frames.length>8&&frames.every((v:number,i:number)=>!i||v-frames[i-1]<=12))
 const st=await f.stat(file)
 persisted!.state='error'
 const next=resumeBatch(p,persisted!)
 assert.equal(next.rows.length,3)
 const old=t.masterDb;t.masterDb=-2
 assert.throws(()=>resumeBatch(p,persisted!),/已修改/)
 t.masterDb=old
 const out=await processQueue(p,next,new Job('batch','恢复',()=>{}),async()=>{})
 assert.equal(out.bad.length,0);assert(out.batch.rows.every(r=>r.state==='done'))
 assert.equal((await f.stat(file)).mtimeMs,st.mtimeMs)
 assert.equal(out.reports.find(r=>r.frames===50)!.frames,50)
 console.log('中断、恢复、时间线变更拒绝、50帧区域、受限码率与关键帧间隔、静音导出通过',frames,out.message)
 const alt=structuredClone(p)
 alt.sequences[0].tracks[0].clips=[]
 const mixed=queueState(alt,{...request,sequences:[s.id],presets:[preset('subtitle'),preset('poster')]})
 const except=await processQueue(alt,mixed,new Job('batch','跳过失败',()=>{}),async()=>{})
 assert.equal(except.bad.length,1);assert.equal(except.batch.rows[1].state,'done')
 console.log('单条缺字幕不影响其他输出',except.message)
}
test().catch(e=>{console.error(e);process.exitCode=1})
