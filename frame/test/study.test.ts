import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {setup,root} from './util'
import {studyProject} from '../desktop/study'
import {Projects} from '../desktop/projects'
import {active,uid,lengthOf} from '../core/model'
import {cfg,mediaDir} from '../desktop/system'

async function check(){
 setup()
 const base=path.join(root,'随片工程 '+uid())
 const file=await studyProject(base),clone=await studyProject(base)
 const work=new Projects(()=>{})
 let p=(await work.open(file)).project
 const orig=p.id
 assert.equal(p.media.length,16)
 assert(p.media.every(a=>!a.changed&&!a.offline))
 assert.equal(p.sequences.length,2)
 assert(p.sequences.every(s=>lengthOf(s)===450))
 const first=active(p)
 assert.equal(first.tracks.filter(t=>t.type==='audio'&&t.clips.length).length,4)
 assert.equal(first.tracks.flatMap(t=>t.clips).filter(c=>c.kinetic).length,6)
 const another=(await work.open(clone)).project
 assert.notEqual(file,clone);assert.notEqual(orig,another.id)
 const a=p.media[0],b=p.media[1]
 const past=new Date(2001,1,1)
 const fd=await fs.open(a.path,'r+')
 const buf=Buffer.alloc(1)
 await fd.read(buf,0,1,300003)
 buf[0]^=255
 await fd.write(buf,0,1,300003)
 await fd.close()
 await fs.utimes(a.path,past,past)
 await fs.utimes(b.path,past,past)
 p=(await work.open(file)).project
 assert(p.media[0].changed)
 assert(!p.media[1].changed)
 assert.equal(work.recents[0].key,p.media[1].hash)
 assert.equal((await work.recentCards())[0].key,undefined)
 const dest=mediaDir(p.media[1].hash)
 await fs.mkdir(dest,{recursive:true})
 await fs.copyFile(path.resolve(__dirname,'../assets/study.jpg'),path.join(dest,'thumb.jpg'))
 assert.equal((await work.recentCards())[0].key,p.media[1].hash)
 assert.equal(work.recents[0].key,p.media[1].hash)
 assert.equal(p.media[1].stamp,past.getTime())
 const changed=(await work.open(clone)).project
 assert(changed.media.every(x=>!x.changed&&!x.offline))
 const bad=path.join(base,'bad-lesson.zip')
 const archive=await fs.readFile(path.join(cfg.tools,'first-lesson.zip'))
 archive[5000]^=1
 await fs.writeFile(bad,archive,{flag:'wx'})
 await assert.rejects(studyProject(base,bad),/不符/)
 console.log('随片副本、双时间线、四条音轨、单字节损坏、时间戳变化、独立工程和归档校验通过')
}
check().catch(e=>{console.error(e);process.exitCode=1})
