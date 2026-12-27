
import assert from 'node:assert/strict'
import {sample} from './util'
import {Job} from '../desktop/jobs'
import {indexCatalog,searchCatalog,Thumbnails} from '../agent/catalog'
import {unload} from '../agent/brain'
import {Media} from '../desktop/media'
async function test(){
 const all=await sample(),list=[all[0],all[2],all[5]]
 const job=new Job('index','索引',t=>console.log(t.detail))
 console.time('检索准备')
 const res=await indexCatalog(list,{update(){}} as unknown as Media,job,{speech:true,vision:true,language:'auto'})
 console.timeEnd('检索准备')
 console.log(res);assert.equal(res.bad.length,0)
 const shots=await searchCatalog(list,{mode:'shot',sort:'quality'})
 assert(shots.tagged>0);assert(shots.items.some(x=>x.text.length>0));console.log(shots.items.slice(0,3))
 const words=await searchCatalog(list,{mode:'words',query:'country'})
 console.log(words);assert(words.items.length>0)
 assert.equal((await searchCatalog([all[2]],{mode:'words',query:'country'})).items.length,0)
 const q=await searchCatalog(list,{mode:'black'})
 console.log(q);assert(q.items.length>0)
 const thumbs=new Thumbnails()
 const data=await Promise.all(shots.items.slice(0,8).map(x=>thumbs.thumb(list.find(a=>a.id===x.id)!,x.point)))
 assert(data.every(x=>x?.startsWith('data:image/jpeg;base64,')))
 thumbs.reset()
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
