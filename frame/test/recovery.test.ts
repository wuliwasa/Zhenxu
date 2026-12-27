import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {setup} from './util'
import {Projects,historyFolder} from '../desktop/projects'
import {active,uid} from '../core/model'
async function main(){
 setup()
 const a=new Projects(()=>{}),b=new Projects(()=>{}),copy=new Projects(()=>{})
 await a.create({name:'保存保护 '+uid(),fps:30,w:1280,h:720})
 const file=a.file
 await b.open(file)
 const change=async(repo:Projects,text:string)=>repo.edit([{op:'text',text,start:0,len:30}],'写入 '+text,repo.require().revision)
 const r=await Promise.allSettled([change(a,'甲'),change(b,'乙')])
 assert.equal(r.filter(x=>x.status==='fulfilled').length,1)
 const live=a.require().revision===2?a:b,other=live===a?b:a
 const stable=await fs.readFile(file,'utf8')
 await assert.rejects(change(other,'过时版本'),/磁盘上的工程/)
 assert.equal(await fs.readFile(file,'utf8'),stable)
 await other.open(file,true)
 await change(other,'第三版')
 await change(other,'第四版')
 await change(other,'第五版')
 const top=await fs.readFile(file,'utf8')
 let calls=0
 await assert.rejects(other.edit([{op:'text',text:'已撤销',start:0,len:40}],'授权截止',5,'连接',true,other.require().id,()=>++calls<3),/授权/)
 assert.equal(top,await fs.readFile(file,'utf8'))
 assert.equal(other.require().revision,5)
 await fs.writeFile(file,'test-damaged')
 await assert.rejects(change(other,'不能覆盖'),/磁盘上的工程/)
 await copy.open(file)
 assert.notEqual(copy.file,file);assert.equal(copy.require().revision,5)
 assert.equal(await fs.readFile(file,'utf8'),'test-damaged')
 assert.equal(active(copy.require()).tracks[0].clips.length,4)
 assert.notEqual(copy.require().id,live.require().id)
 const h=historyFolder(file)
 await fs.writeFile(path.join(h,'5.json'),'test-damaged')
 await fs.writeFile(path.join(h,'4.json'),'test-damaged')
 await copy.close();await copy.open(file)
 assert.equal(copy.require().revision,3)
 const healed=copy.file
 await change(copy,'新建修复稿')
 await copy.restore('undo')
 await copy.close();await copy.open(healed)
 assert.equal(active(copy.require()).tracks[0].clips.length,2)
 await copy.restore('redo')
 assert.equal(active(copy.require()).tracks[0].clips.length,3)
 console.log('双实例写冲突、保存前撤权、原文件保留、最新副本和连续两处备份损坏恢复、恢复后重开撤销重做通过')
}
main().catch(err=>{console.error(err);process.exitCode=1})
