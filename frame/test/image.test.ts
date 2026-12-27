import assert from 'node:assert/strict'
import {setup,base} from './util'
import {uid,active,lengthOf} from '../core/model'
import {Projects} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {ff,exists} from '../desktop/system'
import {inputArgs,mediaFile} from '../desktop/media'
import {scanFrames,describeFrames,importFrames} from '../desktop/image-sequence'
import {promises as f} from 'node:fs'
import path from 'node:path'
async function main(){
 setup()
 const repo=new Projects(()=>{})
 await repo.create({name:'序列 '+uid(),w:640,h:360,fps:30})
 const dir=path.join(base,"图像序列 '测试 "+uid());await f.mkdir(dir,{recursive:true})
 const file=(n:string)=>path.join(dir,`镜头A 帧${n}b.png`)
 await ff(['-f','lavfi','-i','testsrc=size=256x144:rate=30:duration=0.4','-vf',"format=rgba,drawbox=c=0x123456@0.2:t=fill:w=70:h=90:replace=1",'-threads','1','-start_number','1001',file('%04d')])
 await f.rename(file('1005'),path.join(dir,'missing.png'))
 const first=file('1001')
 const x=await scanFrames(first),info=describeFrames(x)
 assert.deepEqual(info.gaps,[[1005,1005]])
 console.log(info)
 await f.writeFile(path.join(base,'last-sequence.txt'),first)
 const apply=(policy:'strict'|'hold'|'skip')=>importFrames(repo,repo.require(),x,{token:x.token,fps:30000/1001,start:1001,stop:1012,policy,place:true},new Job('image','图片',()=>{}))
 await assert.rejects(()=>apply('strict'),/缺帧/)
 for(const policy of ['hold','skip'] as const){
   const count=policy==='hold'?12:11
   const result=await apply(policy),a=repo.require().media.at(-1)!
   console.log(result.message,a.w,a.h,a.alpha,a.fps,a.duration)
   assert(a.alpha&&await exists(mediaFile(a,'proxy')))
   assert.equal(Math.round(a.duration*a.fps),count)
   const {stdout}=await ff([...inputArgs(a.path),'-pix_fmt','rgba','-f','rawvideo','pipe:1'])
   const frameSize=a.w*a.h*4
   assert.equal(stdout.length,count*frameSize)
   for(let i=0;i<count;i++){
     const number=i+1001+(policy==='skip'&&i>=4?1:0)
     const {stdout:rgb}=await ff([...inputArgs(file(String(number===1005?1004:number))),'-pix_fmt','rgba','-f','rawvideo','pipe:1'])
     assert(rgb.equals(stdout.subarray(i*frameSize,(i+1)*frameSize)),String(number))
   }
 }
 assert.equal(lengthOf(active(repo.require())),23)
 await ff(['-f','lavfi','-i','color=red:s=96x80','-frames:v','1','-pix_fmt','rgba','-threads','1',file('1005')])
 const second=await scanFrames(first)
 await assert.rejects(()=>importFrames(repo,repo.require(),second,{token:second.token,fps:24,start:1001,stop:1012,policy:'strict',place:true},new Job('image','图片',()=>{})),/尺寸|不符|filter/i)
 await f.rename(file('1005'),path.join(dir,'mismatch.png'))
 console.log('帧数、透明通道、缺帧策略、错误尺寸与所有 RGBA 像素校验通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
