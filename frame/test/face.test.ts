import {setup,base} from './util'
import assert from 'node:assert/strict'
import path from 'node:path'
import {active,mainTrack,makeClip,project,type JobSpec} from '../core/model'
import {validate} from '../core/edit'
import {areaPoint,validRegions} from '../core/regions'
import {faceIntent,unscopedEffects} from '../core/face-intent'
import {parseGoal,planEdit} from '../agent/cutter'
import {instructions} from '../agent/intents'
import {audit} from '../core/quality'
import {ff,exists} from '../desktop/system'
import {probe,inputArgs} from '../desktop/media'
import {facePaths} from '../desktop/facepaths'
import {Job} from '../desktop/jobs'
async function test(){
 setup()
 for(const [v,k] of [['对选中片段的人脸模糊','frost'],['给所有人的脸打码','mosaic'],['人脸用黑块遮住','cover'],['脸部像素化','mosaic']]){
    assert.equal(faceIntent(v)?.kind,k)
    assert(!faceIntent(unscopedEffects(v)))
 }
 assert(!faceIntent(instructions('不要给人脸打码')))
 assert(faceIntent('右侧人脸打码')?.specific)
 assert(!faceIntent('给背景添加模糊，让脸更清晰'))
 const qa=path.join(base,'人物构图测试.mp4'),file=path.join(base,'../check-portraits/astronaut.png')
 if(!await exists(file))return
 if(!await exists(qa))await ff(['-f','lavfi','-i','color=#303948:s=960x540:d=3:r=30','-loop','1','-framerate','30',...inputArgs(file),'-filter_complex','[1:v]scale=320:320[photo];[0:v][photo]overlay=x=12+6.8*n:y=220:shortest=1[out]','-map','[out]','-an','-frames:v','90','-c:v','libx264','-crf','12',qa])
 const p=project('手动与自动人脸区域',960,540,30),s=active(p),t=mainTrack(s,'video')
 const m=await probe(qa),photo=await probe(file)
 p.media=[m,photo]
 const c=makeClip(m,0,30,{flipX:true,crop:{l:.15,t:0,r:0,b:0},effects:[{kind:'sharpen',amount:.4}]})
 t.clips=[c,makeClip(photo,90,30)]
 const spec:JobSpec={mode:'auto',prompt:'给选中片段中所有人脸打码，强度 76%',ids:[],selected:[c.id]}
 assert.equal(parseGoal(spec,s).mode,'edit')
 const rs=await planEdit(p,spec),changed=mainTrack(rs.s,'video').clips
 console.log(rs.notes)
 assert.equal(c.effects?.length,1)
 assert.equal(changed[0].effects?.length,2)
 assert.equal(changed[1].effects?.length??0,0)
 const e=changed[0].effects![1],r=e.regions!
 assert(validRegions(r,c.len)&&r.areas.length)
 assert.equal(e.kind,'mosaic')
 console.log('强度',e.amount,r.areas.map(a=>[a.lo,a.hi,a.keys.length]))
 assert.equal(e.amount,.76)
 let err=0
 for(let f=0;f<90;f++){
   const visible=r.areas.filter(x=>x.lo<=f&&x.hi>f).map(a=>areaPoint(a,f))
   const actual=(12+6.8*(f+1)+224*320/512)/960
   err=Math.max(err,Math.min(...visible.map(q=>Math.abs(actual-q[1]))))
 }
 console.log('横向最大偏差',err*m.w,'像素')
 assert(err<.022)
 assert(audit(p,rs.s).issues.some(q=>q.name.includes('人脸区域')))
 changed[0].offset+=.1
 assert(audit(p,rs.s).issues.some(q=>q.name.includes('原片时段')))
 changed[0].offset-=.1
 p.sequences.push(rs.s);p.active=rs.s.id
 validate(p)
 const remove=await planEdit(p,{...spec,selected:[changed[0].id],prompt:'移除选中片段的人脸打码'})
 const next=mainTrack(remove.s,'video').clips
 assert.equal(next.length,2)
 assert.equal(next[0].effects?.length,1)
 assert.equal(next[0].effects?.[0].kind,'sharpen')
 const fresh=await planEdit(p,{...spec,selected:[changed[1].id],prompt:'模糊选中片段里的所有人脸'})
 const img=mainTrack(fresh.s,'video').clips[1]
 assert.equal(img.effects?.[0].kind,'frost')
 assert.equal(img.effects?.length,1)
 assert.equal(img.blur,0)
 assert.equal(img.effects?.[0].regions?.areas[0].hi,img.len)
 await assert.rejects(()=>planEdit(p,{...spec,selected:[changed[0].id],prompt:'将左边的人脸打码'}),/其中一人/)
 const quick=await facePaths(s,c,m,new Job('test','face',()=>{}),6)
 assert.equal(quick.frames,19) // 首尾都采样
 console.log('快速模式',quick.message)
}
test().catch(e=>{console.error(e);process.exitCode=1})
