import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {setup,root} from './util'
import {studyPick,studyProject} from '../desktop/study'
import {Journal} from '../desktop/journal'
import {Projects} from '../desktop/projects'
import {active,uid,lengthOf} from '../core/model'
import {storeFolder,stillFile} from '../desktop/journal-files'

async function check(){
 setup()
 const base=path.join(root,'直剪实录 '+uid())
 const file=await studyProject(base,undefined,true)
 const repo=new Projects(()=>{})
 const log=repo.journal=new Journal(repo,{read:()=>({stills:false})})
 const p=(await repo.open(file)).project
 assert.equal(p.sequences.length,3)
 assert.equal(lengthOf(active(p)),450)
 assert.equal(active(p).name,'03 · 拾光手记')
 const list=await log.list()
 assert.equal(list.items.length,6)
 assert.equal(list.stills,19)
 assert.equal(list.ignored,0)
 assert(list.items.every(r=>r.project===p.id&&r.source==='direct'))
 assert.equal(new Set(list.items.map(t=>t.session)).size,1)
 let nodes=0,pics=0,drawings=0
 for(const card of list.items){
   const d=await log.detail(card.id)
   assert.equal(d.steps.length,card.count)
   assert.equal(d.requests.length,0)
   pics+=d.log.filter(i=>i.picture).length
   for(let i=0;i<d.steps.length;i++){
      const frame=await log.show(card.id,i)
      assert(frame.scene&&frame.thumb,frame.offline)
      assert.equal(frame.tracks.length,9)
      assert.equal(lengthOf(frame.scene),450)
      nodes++
      if(frame.tracks.some(t=>t.changed||t.clips.some(c=>c.changed)))drawings++
   }
 }
 assert.equal(nodes,19);assert.equal(pics,9);assert(drawings>=8)
 const v=await log.show(studyPick,4)
 assert(v.scene?.tracks.flatMap(t=>t.clips).some(c=>c.text==='拾光手记'))
 const item=p.media.find(a=>v.scene?.tracks.some(t=>t.clips.some(c=>c.asset===a.id)))!
 assert(item?.path.startsWith(base+path.sep))
 const bytes=await fs.readFile(item.path),stat=await fs.stat(item.path)
 await fs.writeFile(item.path,bytes.subarray(0,1000))
 const fallback=await log.show(studyPick,4)
 assert(!fallback.scene&&fallback.thumb===v.thumb&&fallback.offline&&fallback.tracks.length===9)
 await assert.rejects(log.restore(studyPick,4,p.revision),/已移动|已变更|修改/)
 assert.equal(repo.require().revision,p.revision)
 await fs.writeFile(item.path,bytes);await fs.utimes(item.path,stat.atime,stat.mtime)
 const photo=stillFile(storeFolder(file,p.id),studyPick,2)
 assert(photo.startsWith(base+path.sep))
 const copy=await fs.readFile(photo);copy[170]^=32
 await fs.writeFile(photo,copy)
 const now=await log.show(studyPick,2)
 assert(now.scene&&!now.thumb)
 const restored=await log.restore(studyPick,2,p.revision)
 assert.equal(restored.revision,p.revision+1)
 const again=repo.require()
 assert.equal(again.sequences.length,4)
 assert.equal(again.active,restored.id)
 assert(active(again).tracks.flatMap(t=>t.clips).some(c=>c.text==='拾光'))
 assert.deepEqual(again.sequences.find(t=>t.id===p.active),active(p))
 await assert.rejects(log.restore(studyPick,1,p.revision),/工程有新的修改/)
 const fresh=await studyProject(base,undefined,true)
 const newer=(await repo.open(fresh)).project
 assert.notEqual(newer.id,p.id);assert.notEqual(fresh,file)
 assert.equal(newer.sequences.length,3)
 assert((await log.show(studyPick,2)).thumb)
 assert.equal((await log.list()).items.length,6)
 log.shutdown()
 console.log('实录 6 批 19 个节点、9 份取样、9 轨 450 帧、丢片回看、损坏图片保护、复制与恢复通过')
}
check().catch(e=>{console.error(e);process.exitCode=1})
