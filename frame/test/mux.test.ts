
import assert from 'node:assert/strict'
import {timeline,root} from './util'
import {active,makeClip,mainTrack,uid,type OutputSettings} from '../core/model'
import {render} from '../desktop/render'
import {ff} from '../desktop/system'
import {Job} from '../desktop/jobs'
import {probe} from '../desktop/media'
async function test(){
 const p=await timeline(),s=active(p)
 s.fps=30000/1001
 const tr=s.tracks[3],bed=s.tracks[4]
 tr.name='录音 甲';bed.name='环境声'
 tr.clips=[makeClip(p.media[3],5,s.fps,{len:75,offset:1.2,db:-3})]
 bed.clips=[makeClip(p.media[3],17,s.fps,{len:92,offset:2.2,db:-9})]
 const job=new Job('export','多流',()=>{})
 const options:OutputSettings={quality:'high',qc:true,format:'mov',codec:'prores',subs:true,mux:true,range:[13,115],name:'多音轨验收 '+uid(),normalize:-16}
 const report=await render(p,options,root,job)
 const a=await probe(report.file)
 console.log('交付',report.report.checks,a.streams)
 assert.deepEqual(a.streams!.map(x=>x.name),['总混','主画面','录音 甲','环境声'])
 const wav=await render(p,{...options,codec:'auto',format:'wav',stemId:tr.id,mux:false,normalize:undefined},root,job)
 const bytes=async(file:string,index:number)=>(await ff(['-i',file,'-map','0:a:'+index,'-f','s24le','-c:a','pcm_s24le','pipe:1'],{max:16*1024*1024})).stdout
 const stem=await bytes(report.file,2),ref=await bytes(wav.file,0)
 assert(stem.length>0&&stem.equals(ref));console.log('独立PCM与WAV分轨内容完全一致',stem.length)
 bed.muted=true
 const check=await render(p,{...options,codec:'cpu',format:'mp4',audioRate:160},root,job)
 const b=await probe(check.file)
 assert.equal(b.streams!.length,3)
 assert(b.streams?.every(x=>x.codec==='aac'&&x.rate===48000))
 console.log('MP4 三条AAC',b.streams?.map(x=>x.name))
}
test().catch(e=>{console.error(e);process.exitCode=1})
