
import {sample,base} from './util'
import {makeClip,project,active,lengthOf,mainTrack,clamp} from '../core/model'
import {looks,applyLook,greenKey,type EffectKind,type Blend,fxNames,blendNames,parseCube,buildGrade,flat} from '../core/looks'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import {promises as f} from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const outDir=path.join(base,'特效验收')
async function test(){
 const p=project('合成',640,360,30),s=active(p);p.media=await sample()
 await f.mkdir(outDir,{recursive:true})
 const main=makeClip(p.media[0],0,30,{len:90}),top=makeClip(p.media[2],0,30,{len:90,scale:.5})
 s.tracks[2].clips.push(main)
 const data=await frame(p,30,360,undefined,s,true)
 await f.writeFile(path.join(outDir,'plain.png'),data)
 const failures:string[]=[]
 const check=async(name:string)=>{
   try{
     const pic=await frame(p,30,360,undefined,s,true)
     assert.ok(pic.length>128&&!data.equals(pic))
     await f.writeFile(path.join(outDir,name+'.png'),pic)
     console.log('通过',name,pic.length)
   }catch(e:any){console.log('错误',name,e.message.slice(-480));failures.push(name)}
 }
 for(const kind of Object.keys(fxNames) as EffectKind[]){
   main.effects=[{kind,amount:.7}]
   await check(kind)
 }
 main.effects=[]
 Object.assign(main,applyLook(looks[3]))
 await check('grade')
 const inv=['TITLE "inv"','LUT_3D_SIZE 2','1 1 1','0 1 1','1 0 1','0 0 1','1 1 0','0 1 0','1 0 0','0 0 0'].join('\n')
 p.luts={test:parseCube('test',inv)}
 main.grade={...flat,lut:'test'}
 const table=buildGrade(main,p)
 assert.deepEqual([...table.slice(0,3)],[1,1,1])
 assert.deepEqual([...table.slice(-3)],[0,0,0])
 await check('import-cube')
 delete main.grade
 main.keyer=greenKey;s.bg='#6707df'
 await check('keying')
 delete main.keyer
 s.tracks[1].clips.push(top)
 for(const blend of Object.keys(blendNames) as Blend[]){
   top.blend=blend
   await check('merge-'+blend)
 }
 top.mask={shape:'ellipse',inverse:false,x:.5,y:.5,w:.87,h:.8,feather:.3}
 main.effects=[{kind:'glow',amount:.4},{kind:'vignette',amount:.4}]
 Object.assign(top,applyLook(looks[5]))
 top.opacity=.8
 top.blend='screen'
 top.keyer=greenKey
 await check('combo')
 const r=await render(p,{format:'mp4',quality:'high',codec:'cpu',subs:true,qc:true},outDir,new Job('export','特效',()=>{}))
 assert.equal(r.report.frames,90)
 console.log(r.file)
 assert.deepEqual(failures,[])
}
test().catch(e=>{console.error(e);process.exitCode=1})
