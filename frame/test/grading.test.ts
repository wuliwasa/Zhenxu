
import path from 'node:path'
import assert from 'node:assert/strict'
import {sample,base} from './util'
import {imageEngine} from '../desktop/pictures'
import {probe} from '../desktop/media'
import {Job} from '../desktop/jobs'
import {makeClip,project,active,mainTrack,clamp} from '../core/model'
import {buildGrade,flat,sample as colorAt,parseCube,validGrade,previewKey} from '../core/looks'
import {matchColors,profile,cubeText,balance} from '../core/profile'
import {type RGB,baseBands,baseWheels,newBand} from '../core/grading'
import {matchShots,measurement} from '../desktop/match'
import {matchSequence,requestsMatch} from '../agent/grading'
import {visualPatch} from '../agent/style'
import {parseGoal,planEdit} from '../agent/cutter'
import {validate} from '../core/edit'
import {frame} from '../desktop/render'
async function main(){
 await sample()
 const sharp=imageEngine()
 const p=project('色彩匹配',640,360,30),s=active(p)
 const t=mainTrack(s,'video')
 for(const i of [0,1]){
   const buffer=Buffer.alloc(640*360*3)
   for(let y=0;y<360;y++)for(let x=0;x<640;x++){
     const r=x/640*.64+.19+Math.sin(y/180*Math.PI)*.086,g=x/640*.62+.2,b=x/640*.7+.13+Math.cos(y/180*Math.PI)*.08
     const values=i?[.81*r,.68*g,.61*b]:[r,g,b]
     values.forEach((v,k)=>buffer[(y*640+x)*3+k]=Math.round(255*v))
   }
   const file=path.join(base,'色卡参考'+i+'.png')
   await sharp(buffer,{raw:{width:640,height:360,channels:3}}).png().toFile(file)
   const a=await probe(file);p.media.push(a)
   t.clips.push(makeClip(a,i*60,30,{len:60}))
 }
 const [ref,c]=t.clips,job=new Job('match','',()=>{})
 const before=await measurement(p,s,c),target=await measurement(p,s,ref)
 const counter=(a:typeof before)=>Math.hypot(a.mean-target.mean,a.u-target.u,a.v-target.v)
 const err=counter(before)
 const req={source:ref.id,targets:[c.id,ref.id],amount:1,protect:false}
 const res=await matchShots(p,s,req,job)
 assert.equal(res.changes.length,1)
 Object.assign(c,res.changes[0].patch)
 const after=await measurement(p,s,c)
 console.log('匹配前后 · 亮度 R-Y B-Y 差',err,counter(after))
 assert(counter(after)<err*.22)
 validate(p)
 const rx=async(n:number)=>(await sharp(await frame(p,n,360,undefined,s,true)).removeAlpha().raw().toBuffer())
 const origin=await rx(0),graded=await rx(60)
 const delta=(a:Buffer,b:Buffer)=>a.reduce((s,x,i)=>s+Math.abs(x-b[i]),0)/a.length
 assert(delta(origin,graded)<13)
 console.log('原片和匹配后合成平均色阶偏差',delta(origin,graded))
 const {changes}=await matchShots(p,s,{...req,auto:true,source:undefined},job)
 assert.equal(changes.length,2)
 const bands=baseBands(),wheels=baseWheels()
 bands[0].rotate=120
 c.grade={...flat,secondary:{bands}}
 const red=()=>colorAt(buildGrade(c,p),33,1,0,0,[])
 console.log('纯红旋转 +120°',red());assert.deepEqual(red(),[0,1,0])
 const mask=buildGrade({...c,[previewKey]:0},p)
 assert.deepEqual(colorAt(mask,33,1,0,0,[]),[1,1,1])
 assert.deepEqual(colorAt(mask,33,0,0,1,[]),[0,0,0])
 bands[0].invert=true
 assert.deepEqual(red(),[1,0,0])
 bands[0].off=true;bands.push(newBand(25));bands[8].lift=.16
 wheels[1]=[.22,.26,.17]
 c.grade.secondary!.wheels=wheels
 const v=buildGrade(c,p)
 assert.equal(v.length,33**3*3)
 const cyan=colorAt(v,33,.5,.5,.5,[])
 assert(cyan[0]>.58&&cyan[0]>cyan[2])
 const file=parseCube('组合调色',cubeText(c,p,33))
 p.luts={'fx':file}
 const reloaded=buildGrade({...c,grade:{...flat,lut:'fx'}},p)
 assert(v.every((x,i)=>Math.abs(x-reloaded[i])<.00001))
 assert(!validGrade({...c.grade,secondary:{wheels:[[1,1,2]]}}))
 assert(!validGrade({...c.grade,secondary:{bands:[...bands,newBand(600)]}}))
 const ms=performance.now()
 for(let i=0;i<40;i++)buildGrade(c,p)
 console.log('33³ 每次生成耗时',(performance.now()-ms)/40,'ms')
 delete c.grade
 const raw='以第二个镜头为参考，统一其他镜头的色彩，强度90%'
 const spec=parseGoal({prompt:raw,mode:'auto',frame:0} as any,s)
 assert(requestsMatch(raw)&&!requestsMatch('不要匹配颜色')&&spec.mode==='edit')
 const edit=await planEdit(p,spec)
 const notes:string[]=[]
 await matchSequence(p,edit.s,spec,job,notes)
 console.log('助手',notes)
 const [A,B]=mainTrack(edit.s,'video').clips
 assert.equal(A.grade!.secondary!.match!.amount,.9)
 assert.equal(B.grade,undefined)
 const patch=visualPatch(c,'阴影偏青 22%，高光偏橙 15%，蓝色饱和度降低30%，肤色明度提高10%',30)
 assert.equal(patch.grade?.secondary?.bands?.[5].saturation,-.3)
 assert.equal(patch.grade?.secondary?.bands?.[1].lift,.1)
 assert(Math.abs(Math.hypot(...patch.grade!.secondary!.wheels![0])-.22)<1e-6)
 assert(validGrade(patch.grade!))
 console.log('色轮、取色遮罩、限定器反选、导出调色表回读和助手指令通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
