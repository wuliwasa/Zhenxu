
import assert from 'node:assert/strict'
import {sample} from './util'
import path from 'node:path'
import {readJson,makeTemp,discardTemp,ff} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {transcript} from '../desktop/speech'
async function main(){
 const a=(await sample())[3]
 const dir=await makeTemp()
 try{
   const file=path.join(dir,'三分钟转写续接.wav')
   await ff([...inputArgs(a.path),'-af','apad=whole_dur=181,aloop=loop=1:size=8688000,atrim=duration=195','-ar','16000',file])
   const source=await probe(file)
   assert(source.duration>=191)
   const ac=new AbortController()
   await assert.rejects(()=>transcript(source,'en',ac.signal,(v,text)=>{
    if(text.includes('保存转写进度')){console.log(text);ac.abort()}
   },true),/取消/)
   let resumed=false
   const r=await transcript(source,'en',new AbortController().signal,(v,text)=>{if(text.includes('接续转写'))resumed=true})
   assert(resumed)
   console.log('接续完成',r.words[0],r.words.at(-1),r.lines.length)
   assert(r.words[0].s<5&&r.words.at(-1)!.e>185)
   assert(r.words.every((x,i)=>!i||x.s>=r.words[i-1].e))
   assert.deepEqual(r,await transcript(source,'en',new AbortController().signal,()=>{throw Error('未命中缓存')}))
 }finally{await discardTemp(dir)}
}
main().catch(e=>{console.error(e);process.exitCode=1})
