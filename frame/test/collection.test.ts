import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {Job} from '../desktop/jobs'
import {fileKey,Projects} from '../desktop/projects'
import {scanRelinks,applyRelinks,verifyCollection} from '../desktop/relink'
import {sample,root} from './util'
import {uid} from '../core/model'
import {probe} from '../desktop/media'
import {apply} from '../core/edit'

async function main(){
 const source=await sample()
 const dir=await fs.mkdtemp(path.join(root,'交付-'))
 const j=()=>new Job('verify','核对',()=>{})
 const repo=new Projects(()=>{})
 await repo.create({name:'团队-'+uid(),w:960,h:540,fps:30,dir})
 const first=structuredClone(source[0])
 first.tag='室内';first.starred=true;first.notes='人声'
 const another=path.join(dir,path.basename(first.path))
 await fs.copyFile(first.path,another)
 const second=await probe(another)
 await repo.edit([{op:'import',media:[first,second,source[2]]},{op:'add',asset:first.id,start:0}], '导入',1)
 const test=await repo.duplicate('交接',dir,true,j())
 assert.equal(test.bytes,first.size*2+source[2].size)
 const json=JSON.parse(await fs.readFile(test.file,'utf8'))
 assert(json.media.every((a:any)=>!path.isAbsolute(a.path)))
 assert.equal(new Set(json.media.map((a:any)=>a.path)).size,3)
 const check=await verifyCollection(test.file,j());assert.equal(check.issues.length,0)
 const repeated=await repo.duplicate('交接',dir,false,j())
 assert.notEqual(repeated.file,test.file)
 const next=new Projects(()=>{})
 await next.open(test.file);assert(next.require().media.every(a=>!a.offline&&!a.changed))
 const conditions=await fs.readdir(dir)
 const cancel=j()
 cancel.update=pct=>{if(pct>0)cancel.cancel()}
 await assert.rejects(()=>repo.duplicate('中途停止',dir,true,cancel),/取消/)
 assert.deepEqual(await fs.readdir(dir),conditions)
 const modified=next.require().media[2]
 const handle=await fs.open(modified.path,'r+')
 const bytes=await fs.readFile(modified.path)
 await handle.write(Buffer.from([bytes[0]^0xff]),0,1,0)
 await handle.close()
 assert.equal((await verifyCollection(test.file,j())).issues.length,1)
 await assert.rejects(()=>next.duplicate('已变更的工程',dir,true,j()),/改变|变动/)
 assert.deepEqual(await fs.readdir(dir),conditions)
 const lost=new Projects(()=>{})
 await lost.create({name:'重连',w:960,h:540,fps:30,dir})
 const offline=[first,source[2]].map(a=>({...a,path:path.join(dir,'旧位置',path.basename(a.path)),offline:true}))
 for(const a of offline)a.hash=fileKey(a)
 await lost.edit([{op:'import',media:offline},{op:'add',asset:offline[0].id,start:0}],'待重连',1)
 const conflict=await scanRelinks(lost.require(),dir,j())
 assert(!conflict.rows.some(r=>r.match))
 assert(conflict.rows[0].reason.includes('多个'));assert(conflict.rows[1].reason.includes('采样'))
 const plan=await scanRelinks(lost.require(),path.dirname(first.path),j())
 assert(plan.rows.every(x=>x.match&&x.signature))
 await applyRelinks(lost,plan,plan.rows.map(r=>r.id),j())
 const now=lost.require().media[0]
 assert.equal(now.tag,'室内');assert.equal(now.notes,'人声');assert(now.starred)
 assert(now.path===first.path&&!now.offline&&!now.changed)
 await assert.rejects(()=>applyRelinks(lost,plan,[now.id],j()),/变动/)
 await lost.restore('undo');assert(lost.require().media[0].offline)
 await lost.restore('redo');assert(!lost.require().media[0].offline)
 const render=structuredClone(lost.require())
 render.media[0].sequenceInfo={pattern:'shot',first:0,last:1,count:2,fps:30,missing:0,policy:'strict'}
 assert.throws(()=>apply(render,[{op:'relink',id:first.id,value:source[1]}],'测试','衍生保护',true),/关联/)
 console.log('打包重开、校验损坏、中止清理、同名冲突、离线找回、重连撤销与衍生保护通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
