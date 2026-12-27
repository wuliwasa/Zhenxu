
import {sample} from './util'
import {transcript} from '../desktop/speech'
import assert from 'node:assert/strict'
async function test(){
 const a=(await sample())[0];console.time('本机人声测试')
 const r=await transcript(a,'en',new AbortController().signal,(p,l)=>{if(p<.1)console.log(l)},true)
 console.timeEnd('本机人声测试')
 console.log(r.language,r.lines.length,'行',r.words.length,'词',r.words.at(-1)?.e)
 assert(r.words.length>8)
}
test().catch(e=>{console.error(e);process.exitCode=1})
