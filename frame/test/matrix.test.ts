import assert from 'node:assert/strict'
import {makeTemp,discardTemp,ff} from '../desktop/system'
import {sample} from './util'
import {active,mainTrack,makeClip,project} from '../core/model'
import {frame} from '../desktop/render'
import {extractJPEG,inputArgs} from '../desktop/media'
import {applyLook,looks,type Blend} from '../core/looks'
import {meshPlan} from '../core/deform'
import {meshPin} from '../core/mesh'
import {bakeMesh} from '../desktop/deform'
import {Job} from '../desktop/jobs'
import path from 'node:path'
const w=1280,h=720
async function samples(png:Buffer){
 const {stdout:b}=await ff(['-f','image2pipe','-i','pipe:0','-vf','format=rgb24','-threads','1','-frames:v','1','-f','rawvideo','pipe:1'],{input:png,max:4e6})
 assert.equal(b.length,w*h*3)
 return [90,300,562,740,955,1170].map(x=>[0,1,2].map(i=>b[3*(273*w+x)+i])).flat()
}
async function run(){
 const a=(await sample())[0],dir=await makeTemp()
 const p=project('色彩测试',w,h,25)
 p.media=[a]
 const s=active(p),c=makeClip(a,0,25,{len:4})
 mainTrack(s,'video').clips.push(c)
 const control=await samples(await extractJPEG(a,0,w,h,undefined,a.path,true))
 console.log('709',control.join(','))
 const bad:string[]=[]
 async function check(tag:string,alpha=false,deep=false){
   const rgb=await samples(await frame(p,0,h,undefined,s,true,alpha,true,deep))
   const maximum=Math.max(...rgb.map((v,i)=>Math.abs(control[i]-v)))
   console.log(tag,alpha?'透明':'不透明',deep?'10':'8',maximum,rgb.join(','))
   if(maximum>6)bad.push(tag+' '+alpha+' '+deep)
 }
 for(const deep of [false,true])for(const alpha of [false,true]){
   for(const mode of ['normal','screen','lighten','difference'] as Blend[]){
     c.blend=mode
     await check(mode,alpha,deep)
   }
 }
 c.blend='normal'
 Object.assign(c,applyLook(looks[0]))
 for(const deep of [false,true])await check('中性 LUT',false,deep)
 const {options}=meshPlan(p,c,25)
 options.mesh.pins=[meshPin(.5,.5,'中心')]
 const asset=await bakeMesh(path.join(dir,'index.zxproj'),a,options,new Job('mesh','测试',()=>{}),async()=>{})
 p.media.push(asset);c.asset=asset.id
 for(const deep of [false,true])await check('网格 + 中性 LUT',false,deep)
 assert(!bad.length,'差异超出容许值 '+bad.join('、'))
 await discardTemp(dir)
}
run().catch(e=>{console.error(e);process.exitCode=1})
