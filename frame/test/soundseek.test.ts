import assert from 'node:assert/strict'
import path from 'node:path'
import {sample} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {readSignal} from '../desktop/spectral'
import {audioPage} from '../desktop/preview-pcm'
import {graph} from '../desktop/graph'
import {pageSize} from '../core/preview'
import {extractChannels} from '../desktop/channels'
import {Projects} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {active,mainTrack,mediaBy} from '../core/model'

const hz=48000
const error=(a:Float32Array,b:Float32Array)=>{
 assert.equal(a.length,b.length)
 let peak=0,diff=0,level=0
 for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);peak=Math.max(peak,d);diff+=d*d;level+=b[i]*b[i]}
 return {peak,relative:Math.sqrt(diff/Math.max(level,1e-15))}
}
async function test(){
 const files=await sample(),dir=await makeTemp()
 try{
   const vid=path.join(dir,'画面.mp4')
   await ff([...inputArgs(files[0].path),'-an','-vf','scale=320:180','-c:v','libx264','-preset','ultrafast','-g','25','-bf','2','-threads','2',vid])
   for(const [ext,rate,codec] of [['mkv','48000','aac'],['mkv','44100','aac'],['mkv','44100','libmp3lame'],['wav','44100','pcm_s24le'],['wav','32000','pcm_s24le'],['wav','96000','pcm_s24le'],['mp3','44100','libmp3lame'],['mov','48000','aac'],['mp4','44100','aac'],['mkv','48000','pcm_s16le'],['mkv','48000','libopus'],['mkv','44100','flac']]){
      const name=rate+'-'+codec,file=path.join(dir,name+'.'+ext)
      const v=!['wav','mp3'].includes(ext)
      await ff([...(v?[...inputArgs(vid),'-itsoffset','0.317']:[]),...inputArgs(files[3].path),...(v?['-map','0:v:0','-map','1:a:0','-c:v','copy']:['-vn']),'-af','pan=stereo|c0=c0|c1=0.5*c0','-c:a',codec,'-ar',rate,file])
      const asset=await probe(file)
      const a=(await readSignal(asset,2,{a:0,b:12*hz})).pcm
      let worst=0,rel=0
      for(const at of [2.27,5.3,9.114,11]){
        const pos=Math.round(hz*at),b=(await readSignal(asset,2,{a:pos,b:pos+hz})).pcm
        const e=error(b,a.subarray(pos*2,(pos+hz)*2))
        worst=Math.max(worst,e.peak);rel=Math.max(rel,e.relative)
      }
      console.log(ext,rate,codec,asset.streams?.[0].offset,'跳转最大误差',worst,rel)
      assert(worst<.000003&&rel<.00001)
      if(ext!=='mkv')continue
      let pages=0
      for(let i=0;i<3;i++){
        const page=await audioPage(asset,i)
        for(let k=0;k<pageSize;k++){
          for(let j=0;j<2;j++)pages=Math.max(pages,Math.abs(a[(i*pageSize+k)*2+j]-page[j*pageSize+k]))
        }
      }
      console.log('整段与实时试听',pages);assert(pages<.000003)
      const repo=new Projects(()=>{})
      await repo.create({name,w:320,h:180,fps:25,dir})
      await repo.edit([{op:'import',media:[asset]},{op:'add',asset:asset.id,start:0,offset:2.71,len:200}],'音频校验',1)
      const p=repo.require(),seq=active(p),clip=mainTrack(seq,'video').clips[0]
      for(const [start,stop] of [[0,93],[93,200]]){
         const args=await graph({p,seq,w:320,h:180,subs:false,video:true,audio:true,dry:true},start,stop,dir,'check')
         const out=path.join(dir,'交付.mov')
         await ff([...args,'-c:v','libx264','-preset','ultrafast','-threads','2','-c:a','pcm_f32le',out],{cwd:dir})
         const movie=await probe(out)
         const first=hz*clip.offset+start*1920,len=(stop-start)*1920
         const signal=await readSignal(movie,2,{a:0,b:len})
         const e=error(signal.pcm,a.subarray(first*2,(first+len)*2))
         console.log('导出与原声',start,stop,e.peak,e.relative)
         assert(e.peak<.000003&&e.relative<.00001)
         assert(Math.abs(movie.duration-len/hz)<.002)
      }
      const result=await extractChannels(repo,p,{id:clip.id,asset:asset.id,choices:[{stream:0,channel:0}],bin:true},new Job('channels','定位',()=>{}))
      const left=mediaBy(repo.require(),result.assets[0])!
      const mono=await readSignal(left,1,{a:0,b:8*hz})
      let m=0
      for(let k=0;k<mono.pcm.length;k+=2)m=Math.max(m,Math.abs(mono.pcm[k]-a[k+Math.round(2*hz*clip.offset)]))
      console.log('拆分左声道',m);assert(m<.000003)
   }
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
