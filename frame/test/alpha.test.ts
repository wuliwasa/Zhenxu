
import path from 'node:path'
import {promises as f} from 'node:fs'
import assert from 'node:assert/strict'
import {sample,base} from './util'
import {type OutputSettings,active,makeClip,project,mainTrack,track} from '../core/model'
import {Job} from '../desktop/jobs'
import {ff} from '../desktop/system'
import {probe,inputArgs} from '../desktop/media'
import {render} from '../desktop/render'
async function alpha(file:string){
 const data=await probe(file)
 const {stdout}=await ff([...inputArgs(file),'-frames:v','1','-an','-vf','format=rgba,alphaextract','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'])
 const on=stdout.filter(n=>n>=245).length,off=stdout.filter(n=>n<=10).length,mid=stdout.filter(n=>n>108&&n<150).length
 console.log(data.codec,data.pixelFormat,on,off,mid,stdout[320*180+90],stdout[320*180+550])
 assert.equal(stdout.length,640*360);return {on,off,mid}
}
async function main(){
 const p=project('通道',640,360,30),s=active(p)
 p.media=await sample()
 const v=mainTrack(s,'video'),u=s.tracks[1]
 const tx=makeClip(undefined,0,30,{text:'透明背景',len:30,y:.78})
 s.tracks[0].clips=[tx]
 const l=makeClip(p.media[2],0,30,{len:30,scale:.46,x:.25,y:.36})
 v.clips.push(l)
 const r=makeClip(p.media[2],0,30,{len:30,scale:.46,x:.75,y:.36,opacity:.5})
 u.clips.push(r)
 const out=path.join(base,'透明合成输出')
 const test=async(opts:Partial<OutputSettings>)=>render(p,{format:'mov',quality:'master',codec:'prores4444',subs:true,qc:false,alpha:true,...opts},out,new Job('test','透明',()=>{}))
 for(const blend of ['normal','screen','multiply'] as const){
   r.blend=blend;const a=await test({format:'png',codec:'auto'})
   const {on,off,mid}=await alpha(a.file)
   assert(on>49000&&off>127000&&mid>47500)
 }
 r.blend='normal'
 mainTrack(s,'audio').clips.push(makeClip(p.media[3],0,30,{len:30}))
 const result=await test({qc:true})
 assert.equal(result.report.frames,30)
 const mat=await alpha(result.file)
 assert(mat.mid>47500&&mat.on>49000)
 const export422=await test({codec:'prores',alpha:false})
 console.log('422 HQ',(await probe(export422.file)).pixelFormat)
 const seq=await test({format:'frames',codec:'auto',range:[6,17]})
 assert.equal((await f.readdir(path.dirname(seq.file))).length,11);assert(Math.abs((await alpha(seq.file)).mid-mat.mid)<25)
 s.tracks[0].clips=[tx];v.clips=[];u.clips=[]
 const txt=await test({format:'png',codec:'auto'})
 const text=await alpha(txt.file);assert(text.on>100)
 console.log('ProRes 与透明帧验证完成')
}
main().catch(e=>{console.error(e);process.exitCode=1})
