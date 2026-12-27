import path from 'node:path'
import assert from 'node:assert/strict'
import {base,setup} from './util'
import {scanPSD,importPSD} from '../desktop/psd'
import {imageEngine} from '../desktop/pictures'
import {Projects} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {active,uid,mediaBy} from '../core/model'
import {validate} from '../core/edit'
import {frame} from '../desktop/render'
async function main(){
 setup()
 const file=path.join(base,'分层样张.psd'),d=await scanPSD(file)
 assert.equal(d.layers.length,4)
 assert(d.layers[1].mask&&d.layers[3].hidden&&d.merged)
 const repo=new Projects(()=>{})
 await repo.create({name:'分层 '+uid(),fps:30,w:720,h:480})
 const result=await importPSD(repo,repo.require(),{token:d.token,mode:'layers',ids:[0,1,2,3],reference:true,groups:true,seconds:3},new Job('psd','导入',()=>{}))
 const p=repo.require(),s=active(p)
 validate(p)
 assert.equal(s.tracks.filter(t=>t.type==='video').length,5)
 const t=s.tracks.filter(t=>t.type==='video')
 assert(t[0].hidden&&t[1].hidden&&!t[3].hidden)
 assert.equal(t[2].clips[0].group,t[3].clips[0].group)
 const out=await frame(p,2,360,undefined,s,true)
 const sharp=imageEngine()
 const pixels=await sharp(out).removeAlpha().raw().toBuffer()
 const reference=await sharp(mediaBy(p,t[0].clips[0].asset)!.path).removeAlpha().raw().toBuffer()
 assert.equal(pixels.length,640*360*3)
 const sample=(b:Buffer,x:number,y:number)=>[...b.subarray((x+y*640)*3,(x+y*640)*3+3)]
 for(const x of [48,106,187,395,550]){
   const actual=sample(pixels,x,170),ref=sample(reference,x,170)
   console.log(x,actual,ref)
   assert(actual.every((v,i)=>Math.abs(v-ref[i])<=6))
 }
 const unchanged=p.revision,again=await scanPSD(file)
 const job=new Job('psd','中止',()=>{});job.cancel()
 await assert.rejects(()=>importPSD(repo,p,{token:again.token,mode:'image',ids:[],reference:false,groups:false,seconds:4},job),/取消/)
 assert.equal(repo.require().revision,unchanged)
 await repo.close()
}
main().catch(e=>{console.error(e);process.exitCode=1})
