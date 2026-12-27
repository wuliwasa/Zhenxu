/** Pixel-level equivalence of random access vs uninterrupted presentation,
 * from the same decoder backend. Real packet reader, local app protocol. */
const path=require('node:path')
module.exports=async({w,assert,importFixtures,bench,init})=>{
 const file=path.resolve(bench,'9路4K-2.mp4')
 if(!require('fs').existsSync(file))require('node:child_process').execFileSync(process.execPath,['tools/ui-multilayer.cjs'],{windowsHide:true})
 await importFixtures([file])
 const id=(await init()).snapshot.project.media.find(x=>x.path===file).hash
 const code=require('esbuild').buildSync({
   stdin:{contents:"import {readAvc} from './ui/seek-avc';import {acquire,release} from './ui/packet-source';Object.assign(globalThis,{readAvc,acquire,release})",resolveDir:path.resolve('.')},
   platform:'browser',target:'chrome132',format:'iife',bundle:true,write:false
 }).outputFiles[0].text
 await w.evaluate(code)
 for(const soft of [false,true]){
   const result=await w.evaluate(async({id,soft})=>{
     const file='zxmedia://asset/'+id+'/source'
     const r=globalThis.acquire(file)
     const sink=(await r.ready)(soft)
     const targets=[0,1,2,4,7,15,16,17,26,31,40,43,44,45,46,62,74,86,88,89,90,93]
     const refs=new Map(),mismatches=[]
     let formats=new Set(),indices=0
     async function test(frame){
        const bytes=new Uint8Array(frame.allocationSize())
        formats.add(frame.format)
        await frame.copyTo(bytes)
        return [frame.timestamp,frame.displayWidth,frame.displayHeight,frame.format,...new Uint32Array(await crypto.subtle.digest('SHA-256',bytes))].join('_')
     }
     try{
       for await(const sample of sink.samples(0)){
          const i=indices++
          try{
             if(targets.includes(i)){
               const frame=sample.toVideoFrame()
               try{refs.set(i,await test(frame))}finally{frame.close()}
             }
          }finally{sample.close()}
          if(i>=93)break
       }
       for(const i of targets.reverse()){
          const hit=await globalThis.readAvc(r.avc,(i+(i%3)*.31)/30+.000003,soft,new AbortController().signal)
          if(!hit){mismatches.push([i,'no sample']);continue}
          try{
             const hash=await test(hit.frame)
             if(!refs.has(i)||refs.get(i)!==hash)mismatches.push([i,refs.get(i),hash])
          }finally{hit.frame.close()}
       }
       const t=new AbortController()
       const pending=globalThis.readAvc(r.avc,1.3222,soft,t.signal)
       t.abort()
       const stopped=!(await pending)
       return {soft,images:refs.size,formats:[...formats],mismatches,stopped}
     }finally{globalThis.release(file,r)}
   },{soft,id})
   console.log('对比',JSON.stringify(result).slice(0,700))
   assert.equal(result.images,22)
   assert.equal(result.mismatches.length,0)
   assert(result.stopped)
 }
}
