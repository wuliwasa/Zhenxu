
import path from 'node:path'
import {promises as f} from 'node:fs'
import {sample,root} from './util'
import {cfg,ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,extractJPEG,probe,mediaFile,proxy} from '../desktop/media'
import {active,mainTrack,makeClip,project,track,uid} from '../core/model'
import {frame,render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {applyLook,looks} from '../core/looks'
import assert from 'node:assert/strict'
const tests:number[]=[]
async function run(){
 const all=await sample(),dir=await makeTemp()
 const inspect=async(file:string)=>{
   const {stdout}=await ff([...inputArgs(file),'-an','-frames:v','1','-vf','scale=1280:720:flags=neighbor,format=rgb24','-c:v','rawvideo','-threads','1','-f','rawvideo','pipe:1'],{max:6e6})
   // Average 6 separate 40x24 patches. Single chroma edge pixels are not invariant to 4:2:0 resampling.
   return Array.from({length:6},(_,i)=>{
    const cx=Math.round(1280*(i+.5)/6),rgb=[0,0,0]
    for(let x=cx-20;x<cx+20;x++)for(let y=258;y<282;y++)for(let c=0;c<3;c++)rgb[c]+=stdout[(y*1280+x)*3+c]
    return rgb.map(x=>Math.round(x/960))
   })
 }
 const test=(key:string,x:number[][],y:number[][],threshold=8)=>{
   const diff=Math.max(...x.flat().map((v,i)=>Math.abs(v-y.flat()[i])))
   console.log(key,'最大差',diff,x.map(z=>z.join()).join(' / '))
   tests.push(diff-threshold)
 }
 try{
   const gen=async(file:string,vf:string,flags:string[])=>{
      const target=path.join(dir,file)
      await ff([...inputArgs(all[0].path),'-an','-frames:v','5','-vf',vf,'-c:v','libx264','-qp','0','-threads','2',...flags,target])
      return await probe(target)
   }
   const tagged=await gen('tagged601.mp4','format=yuv420p',['-colorspace','smpte170m','-color_primaries','smpte170m','-color_trc','bt709'])
   const taggedHD=await gen('tagged709.mp4','scale=in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',['-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709'])
   for(const trc of ['smpte2084','arib-std-b67']){
     const a=await gen('hdr-'+trc+'.mp4','format=yuv420p,setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc='+trc,['-colorspace','bt2020nc','-color_primaries','bt2020','-color_trc',trc])
     assert(a.hdr)
     const img=await extractJPEG(a,0,640,360,undefined,a.path,true)
     assert(img.length>100)
     await proxy(a,()=>{})
     const m=await probe(mediaFile(a,'proxy'))
     assert.equal(m.colorSpace,'bt709')
     const p=project('HDR测试',640,360,25)
     p.media=[a];mainTrack(active(p),'video').clips.push(makeClip(a,0,25,{len:5}))
     const r=await render(p,{format:'mp4',quality:'review',codec:'cpu',subs:true,qc:true},dir,new Job('export','',()=>{}))
     const d=await probe(r.file);assert.equal(d.colorSpace,'bt709');assert.equal(d.transfer,'bt709')
     console.log('SDR tone mapping',trc,img.length,d.transfer,d.duration)
   }
   for(const a of [all[0],tagged,taggedHD,all[2]]){
     const p=project('色彩'+uid(),1280,720,25)
     p.media=[a]
     const s=active(p),c=makeClip(a,0,25,{len:5})
     mainTrack(s,'video').clips.push(c)
     const name=a.name
     const png=async(data:Buffer)=>{
       const dest=path.join(dir,'shot'+uid()+'.png');await f.writeFile(dest,data);return inspect(dest)
     }
     const original=await png(await extractJPEG(a,0,1280,720,undefined,a.path,true))
     const still=await png(await frame(p,0,720,undefined,s,true))
     const ref=a===all[0]?await png(await (async()=>{
       const {stdout}=await ff([...inputArgs(a.path),'-an','-frames:v','1','-vf','scale=in_color_matrix=bt709,format=rgb24','-vcodec','png','-f','image2pipe','pipe:1']);return stdout})()):await inspect(a.path)
     console.log('目标',name,ref.map(x=>x.join()).join(' / '))
     test(name+' 原片截图',original,ref)
     test(name+' 合成截图',still,ref)
     const dest=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true},dir,new Job('export','',()=>{}))
     test(name+' 导出',await inspect(dest.file),ref)
     Object.assign(c,applyLook(looks[0]))
     test(name+' 中性RGB 3D LUT',await png(await frame(p,0,720,undefined,s,true)),ref)
   }
 }finally{await discardTemp(dir)}
 assert.ok(Math.max(...tests)<=0,'色彩误差超过 8 阶')
}
run().catch(e=>{console.error(e);process.exitCode=1})
