import assert from 'node:assert/strict'
import {timeline} from './util'
import {type Transfer,transfer,visible,matches} from '../core/source-cut'
import {active,mainTrack,atKey,frameAt,end,makeClip,lengthOf,uid} from '../core/model'
import {apply,validate} from '../core/edit'
import {automate} from '../core/automation'
async function test(){
 const p=await timeline(),s=active(p)
 const video=mainTrack(s,'video'),a=mainTrack(s,'audio')
 const g=uid()
 video.clips[0].group=g
 a.clips.push(makeClip(p.media[3],0,s.fps,{len:75,group:g}))
 s.marks.push({id:uid(),frame:17,text:'定位',kind:'note'})
 s.in=24;s.out=36
 a.automation={db:[{f:0,v:-2,mode:'smooth'},{f:47,v:-14},{f:52,v:-11},{f:100,v:-17,enter:-14}]}
 const spec:Transfer={source:p.media[0].id,pick:{in:1.5,out:3.5},program:{},head:17,cursor:1.8,mode:'insert',route:'split',video:video.id,audio:a.id,conform:'in'}
 const doIt=(changes:Partial<Transfer>={})=>{
    const info=transfer(p,{...spec,...changes})
    const result=apply(p,info.ops,'本机','选剪',true,true)
    const seq=active(result.p)
    validate(result.p)
    return {seq,info,p:result.p,ids:result.ids,video:mainTrack(seq,'video').clips,audio:mainTrack(seq,'audio')}
 }
 const first=doIt()
 assert.equal(lengthOf(first.seq),220)
 assert.equal(first.video[1].offset,1.5);assert.equal(first.video[1].len,60)
 assert.equal(first.audio.clips[1].group,first.video[1].group)
 assert(first.video[1].group&&first.video[1].muted&&!first.audio.clips[1].muted)
 assert.equal(first.audio.clips[2].group,first.video[2].group)
 assert.notEqual(first.audio.clips[2].group,first.video[0].group)
 assert.equal(first.seq.marks[0].frame,77)
 assert.equal(first.seq.in,undefined)
 assert.equal(a.clips.length,1);assert.equal(s.marks[0].frame,17)
 for(let i=0;i<600;i++){
   const f=i/5
   const expected=automate(a.automation.db!,f)
   const v=automate(first.audio.automation!.db,f>=17?f+60:f)
   assert(Math.abs(v-expected)<1e-7)
 }
 const back=doIt({mode:'overwrite',program:{out:90},route:'picture'})
 assert.equal(back.video[1].start,30)
 assert.equal(back.video[1].muted,true)
 assert.equal(lengthOf(back.seq),160)
 assert.equal(back.audio.clips.length,1)
 assert.equal(back.video[2].start,90)
 assert.equal(back.video[2].offset,.5)
 assert.equal(back.seq.marks[0].frame,17)
 const fit=doIt({mode:'overwrite',program:{in:45,out:81},route:'link',conform:'fit'})
 assert.equal(fit.info.speed,60/36);assert.equal(fit.video[1].len,36)
 assert(Math.abs(frameAt(fit.video[1],63,30)-2.5)<1e-8)
 const align=doIt({mode:'replace',head:86,route:'link'})
 assert.equal(align.video[1].id,video.clips[1].id);assert.equal(align.video[1].offset,1.5)
 const sync=doIt({mode:'sync',head:86,route:'link'})
 assert(Math.abs(frameAt(sync.video[1],86,30)-1.8)<1e-7)
 assert.equal(visible(sync.p,86,video.id)!.clip.id,video.clips[1].id)
 assert(matches(sync.p,p.media[0],1.8).some(item=>item.frame===86))
 const three=doIt({mode:'overwrite',program:{in:8,out:29},pick:{out:1.2},route:'sound'})
 assert.equal(three.audio.clips[1].offset,.5)
 assert.equal(three.audio.clips[1].len,21)
 assert.throws(()=>doIt({mode:'sync',route:'link',cursor:.1}),/余量/)
 assert.throws(()=>doIt({mode:'overwrite',program:{out:12}}),/超出开头/)
 assert.throws(()=>doIt({mode:'insert',program:{in:17,out:18},conform:'fit'}),/适配速度/)
 assert.throws(()=>doIt({mode:'overwrite',program:{in:17,out:600},conform:'out'}),/余量/)
 const tag=[{start:0,end:2,name:'问答第一句'}]
 const named=apply(p,[{op:'selects',id:p.media[0].id,items:tag}],'测试','存选段',true,true).p
 assert.deepEqual(named.media[0].selects,tag)
 assert(!p.media[0].selects)
 assert.throws(()=>apply(p,[{op:'selects',id:p.media[0].id,items:[{name:'',start:0,end:600}]}],'本机','',true),/素材选段/)
 video.clips[1].locked=true
 assert.throws(()=>doIt({head:76}),/锁定/)
 assert.throws(()=>doIt({head:70,mode:'overwrite'}),/锁定/)
 assert.throws(()=>doIt({head:81,mode:'replace',route:'link'}),/锁定/)
 console.log('三点、四点、对帧替换、分轨同步、倒推、选段存档和锁定保护通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
