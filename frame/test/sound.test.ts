
import {sample,base} from './util'
import {makeClip,project,active,lengthOf} from '../core/model'
import {mix0} from '../core/sound'
import {Job} from '../desktop/jobs'
import {render} from '../desktop/render'
import {ff} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import path from 'node:path'
import assert from 'node:assert/strict'
const outDir=path.join(base,'输出验收')
async function raw(file:string){
 const {stdout}=await ff([...inputArgs(file),'-vn','-ar','48000','-ac','2','-c:a','pcm_f32le','-f','f32le','pipe:1'])
 return new Float32Array(stdout.buffer,stdout.byteOffset,stdout.byteLength/4)
}
function peak(arr:Float32Array,ci=0,a=0,b=10){
 let max=0
 for(let i=a*48000*2+ci;i<Math.min(b*48000*2,arr.length);i+=2)max=Math.max(max,Math.abs(arr[i]))
 return max
}
async function test(){
 const p=project('音轨',640,360,30),s=active(p);p.media=await sample()
 const [,o,v,a,b]=s.tracks
 const go=(name:string,opts:any={})=>render(p,{format:'wav',codec:'auto',quality:'high',qc:true,subs:true,name,...opts},outDir,new Job('export','检查',()=>{}))
 v.clips.push(makeClip(p.media[0],0,s.fps,{muted:true,len:300}))
 a.clips.push(makeClip(p.media[3],60,s.fps,{offset:.5,len:105,voice:true,db:-3,audioIn:4,audioOut:9}))
 b.clips.push(makeClip(p.media[3],0,s.fps,{len:300,db:-5}))
 a.mix={...mix0,role:'voice',pan:-1,highpass:80,lows:-2,mids:2,highs:1,compression:3}
 b.mix={...mix0,role:'music',pan:1,duck:12}
 const stems=await go('分轨测试',{stems:true})
 assert.equal(stems.files!.length,2)
 const [left,right]=await Promise.all(stems.files!.map(raw))
 for(const x of [left,right])assert.equal(x.length,960000)
 console.log('立体声峰值',peak(left),peak(left,1),peak(right),peak(right,1))
 assert.ok(peak(left)>.1&&peak(left,1)<.000001)
 assert.ok(peak(right,1)>.1&&peak(right)<.000001)
 const dry=await go('避让前',{stemId:b.id,qc:false})
 b.mix.duck=0
 const loud=await go('无避让',{stemId:b.id,qc:false})
 const before=await raw(dry.file),plain=await raw(loud.file)
 const rel=(a:number,b:number)=>20*Math.log10(peak(before,1,a,b)/peak(plain,1,a,b))
 assert.ok(Math.abs(rel(3,5)+12)<.01&&Math.abs(rel(7,9))<.01)
 console.log('对白区、非对白区自动避让增益',rel(3,5),rel(7,9))
 b.mix.duck=12
 for(const format of ['mp4','wav','webm']){
  const r=await go('规范化 '+format,{format,normalize:-16})
  const check=r.report.checks.find(x=>x.includes('综合响度'))!
  console.log(format,check)
  assert.ok(Math.abs(Number(check.match(/([-\d.]+) LUFS/)?.[1])+16)<1)
  if(format!=='wav')assert.equal(r.report.frames,300)
 }
}
test().catch(e=>{console.error(e);process.exitCode=1})
