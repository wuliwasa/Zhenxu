import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {active,makeClip,mainTrack,project} from '../core/model'
import {apply,validate} from '../core/edit'
import {titleCards,captionLooks,cardClip} from '../core/title-templates'
import {sample,base} from './util'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff} from '../desktop/system'
import {layoutText} from '../core/caption'

async function main(){
 const dir=path.join(base,'文字模板验收')
 await fs.mkdir(dir,{recursive:true})
 const p=project('字卡合成',960,540,24),s=active(p)
 p.media=await sample()
 const step=24
 const bg=p.media.find(a=>a.kind==='image')!
 assert(bg)
 const source=mainTrack(s,'video')
 source.clips=[makeClip(bg,0,s.fps,{len:step*titleCards.length})]
 const tr=mainTrack(s,'text')
 const ops:any[]=[]
 for(const [i,card] of titleCards.entries()){
   ops.push({op:'card',kind:card.id,text:card.sample,detail:card.detail,start:i*step,seconds:1})
   const q=cardClip(s,{kind:card.id,text:card.sample,detail:'夏国指挥中心特别行动小队新任副指挥官',start:0})
   for(const [w,h] of [[1080,1920],[1920,1080],[640,360]]){
     const b=layoutText(q,w,h)
     assert(b.w<w*.8&&b.h<=h*.55)
   }
   if(i<captionLooks.length){
     const c=makeClip(undefined,i*step,s.fps,{len:step,text:'再给我一点时间',caption:true})
     tr.clips.push(c)
     ops.push({op:'captionStyle',kind:captionLooks[i].id,ids:[c.id]})
   }
 }
 const before=JSON.stringify(p)
 const q=apply(p,ops,'外部','编辑',true,true).p
 validate(q)
 assert.equal(JSON.stringify(p),before)
 assert.equal(active(q).tracks.flatMap(t=>t.clips).filter(c=>c.kinetic?.plate).length,titleCards.length)
 assert.throws(()=>apply(p,[{op:'card',kind:'bad',start:0,text:'许宁'}]))
 assert.throws(()=>apply(p,[{op:'card',kind:'dispatch',start:0,text:'许宁',script:'x'}]))
 tr.locked=true
 assert.throws(()=>apply(p,[ops[1]]))
 const result=await render(q,{format:'mp4',codec:'auto',quality:'high',qc:true,subs:true,sidecar:true,silent:true},dir,new Job('qa','文字验收',()=>{}))
 assert.equal(result.report.frames,step*titleCards.length)
 assert(result.subtitle&&path.basename(result.subtitle).startsWith('独立字幕 - '))
 const srt=await fs.readFile(result.subtitle,'utf8')
 assert(!srt.includes('陆沉')&&srt.includes('再给我一点时间'))
 const out=path.join(dir,'导出字卡一览.png')
 await ff(['-y','-i',result.file,'-vf',"select='eq(mod(n,24),14)',scale=480:270,tile=4x5",'-frames:v','1',out])
 const a=await frame(q,14,540,undefined,active(q),true,false,false)
 const b=await frame(q,14,540,undefined,active(q),true,false,true)
 assert(!a.equals(b))
 await fs.writeFile(path.join(dir,'无对白.png'),a)
 await fs.writeFile(path.join(dir,'有对白.png'),b)
 console.log(result.file,result.report.frames,result.report.issues.map(x=>x.name).slice(0,6),out)
}
main().catch(e=>{console.error(e);process.exitCode=1})
