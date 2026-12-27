
import {timeline,base} from './util'
import {apply} from '../core/edit'
import {mainTrack,active,lengthOf,makeClip,newKey,OutputSettings,Sequence,Project,uid,findClip} from '../core/model'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import {promises as f} from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const outDir=path.join(base,'输出验收')
const opts:OutputSettings={format:'mp4',codec:'auto',quality:'high',qc:true,subs:true,sidecar:true}
async function go(p:Project,tag:string,config:Partial<OutputSettings>={},limit=18){
 const job=new Job('render',tag,()=>{})
 console.time(tag)
 const r=await render(p,{...opts,...config,name:tag},outDir,job,undefined,limit)
 console.timeEnd(tag);console.log(r.file,r.report.encoder,r.report.frames,r.report.issues.map(x=>x.name+' at '+x.f))
 return r
}
async function test(){
 const p=await timeline(),s=active(p),a=p.media,t=mainTrack(s,'video')
 const r=await go(p,'基本混剪')
 assert.equal(r.report.frames,160)
 await f.writeFile(path.join(base,'验收帧.png'),await frame(p,43,360,undefined,s,true))
 const c=t.clips[0]
 c.keys=[newKey(c,0),{...newKey(c,c.len-1),x:.78,scale:1.4,rotation:19,opacity:.9,db:-1}]
 c.mask.shape='ellipse';c.saturation=.2;c.contrast=1.1;c.brightness=1.01;c.hue=10
 c.fadeIn=8;c.fadeOut=10;c.inFx='wipe';c.outFx='slide'
 const o=s.tracks[1].clips
 o.push(makeClip(a[2],50,30,{scale:.45,len:68,rotation:-11,x:.33,y:.7,fadeIn:12,fadeOut:12}))
 s.tracks[3].clips.push(makeClip(a[3],20,30,{len:125,db:-6,denoise:true,voice:true}))
 await go(p,'多轨特效',{codec:'cpu'})
 await go(p,'分段拼接',{},2)
 await go(p,'局部输出',{range:[22,125],format:'mov'})
 await go(p,'混音输出',{format:'wav'})
 s.tracks[1].clips=[];s.tracks[3].clips=[];s.tracks[0].clips=[]
 t.clips=[makeClip(a[5],0,30)]
 const known=await go(p,'黑场检查')
 assert(known.report.issues.some(x=>x.name.includes('黑')))
 t.clips=[makeClip(a[6],0,30),makeClip(a[4],240,30,{offset:.1,len:70,speed:2})]
 await go(p,'VFR和HEVC')
 const fps=30000/1001
 s.fps=fps;t.clips=Array.from({length:50},(_,i)=>makeClip(a[0],i*7,fps,{len:7,offset:(i%8)*.5}))
 await go(p,'短镜头拼接',{},8)
 await go(p,'WebM',{format:'webm',range:[0,40]})
}
test().catch(e=>{console.error(e);process.exitCode=1})
