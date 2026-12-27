import {fileAt,title,digest,parseList,verify} from '../desktop/distribution'
import {setup} from './util'
import {makeTemp,discardTemp} from '../desktop/system'
import path from 'node:path'
import {promises as f} from 'node:fs'
import assert from 'node:assert/strict'
async function test(){
 setup()
 const root=await makeTemp()
 try{
   for(const name of ['.','C:\\Windows','....\\test','abc\\..\\x','x/y','x\\\\a','工程\\a','数据\\b','缓存\\test','aux.txt','b\\NUL','evil:stream','\\outside'])assert.throws(()=>fileAt(root,name))
   const name='第一层\\帧序.example'
   const abs=fileAt(root,name)
   await f.mkdir(path.dirname(abs));await f.writeFile(abs,'ab')
   const m={name:'帧序',version:'1.0',size:2,sha256:[[name,2,await digest(abs)]]}
   await f.writeFile(path.join(root,title),JSON.stringify(m))
   assert.throws(()=>parseList(JSON.stringify({...m,size:4,sha256:[...m.sha256,...m.sha256]}),root))
   const result=await verify(root)
   assert.equal(result.bad,0);assert.equal(result.bytes,2)
   const stop=new AbortController()
   stop.abort();await assert.rejects(verify(root,stop.signal),/停止/)
   await f.writeFile(abs,'ac')
   assert.equal((await verify(root)).bad,1)
   await f.unlink(abs)
   assert.equal((await verify(root)).bad,1)
   console.log('清单读取、目录隔离、同大小文件变化、取消、文件丢失检查通过')
 }finally{await discardTemp(root)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
