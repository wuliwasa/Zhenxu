import assert from 'node:assert/strict'
import {uid,active,lengthOf} from '../core/model'
import {Projects} from '../desktop/projects'
import {Journal} from '../desktop/journal'
import {sample} from './util'
async function run(){
 const [a]=await sample()
 const repo=new Projects(()=>{})
 let free=false
 const options={record:true,stills:true}
 const lib=repo.journal=new Journal(repo,{read:()=>options,idle:()=>free})
 await repo.create({name:'关闭后继续补图 '+uid(),w:640,h:360,fps:30})
 await repo.edit([{op:'import',media:[a]}],'导入',1)
 const writer=lib.begin(repo.require(),{source:'assistant',title:'保留帧'})!
 const file=repo.file
 await repo.edit([{op:'add',asset:a.id,start:0,len:56}],'开头',2)
 const p=repo.require()
 writer.take(p,active(p),{kind:'assemble',title:'加入镜头',at:21})
 writer.committed(p.revision)
 await writer.finish('done')
 assert(lengthOf(active(p))>0)
 assert.equal((await lib.detail(writer.id)).card.wantPhotos,1)
 assert.equal((await lib.list()).stills,0)
 assert((await lib.detail(writer.id)).steps.some(s=>s.waiting))
 await repo.close();lib.reset()
 options.stills=false
 await repo.open(file)
 await lib.resumePhotos()
 const next=lib.begin(repo.require(),{source:'direct',title:'不留图'})!
 await next.finish('done')
 assert.equal((await lib.detail(next.id)).card.wantPhotos,0)
 free=true
 await lib.drainPictures()
 assert.equal((await lib.list()).stills,0)
 options.stills=true
 await lib.resumePhotos()
 await lib.drainPictures()
 assert((await lib.show(writer.id,1)).thumb)
 assert(!(await lib.show(writer.id,0)).thumb)
 assert(!(await lib.show(next.id,0)).thumb)
 assert.equal((await lib.list()).stills,1)
 const missing=new Set<string>()
 await lib.list(missing)
 assert.equal(missing.size,0)
 await lib.refill(next.id)
 await lib.drainPictures()
 assert.equal((await lib.list()).stills,2)
 free=false
 const more=lib.begin(repo.require(),{source:'assistant',title:'停止补图'})!
 await more.finish('done')
 assert((await lib.detail(more.id)).steps.some(s=>s.waiting))
 options.stills=false;lib.cancelPictures()
 free=true
 await lib.drainPictures()
 assert(!(await lib.show(more.id,0)).thumb)
 assert(!(await lib.detail(more.id)).steps.some(s=>s.waiting))
 lib.shutdown()
 console.log('播放让行、关闭工程后补齐缺图、明确关闭不追补、手动补图和中途关闭留存通过')
}
run().catch(e=>{console.error(e);process.exitCode=1})
