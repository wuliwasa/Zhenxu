import {insertAdjustment} from '../core/layers'
import {projection} from '../core/pin'
import {timeline,base} from './util'
import {active,mainTrack,uid,makeClip,project,lengthOf,mediaBy} from '../core/model'
import {exportOtio,serializeOTIO,cutSheet} from '../desktop/interchange'
import {parseOTIO,conform} from '../core/interchange'
import {Job} from '../desktop/jobs'
import {validate} from '../core/edit'
import {promises as f} from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
async function test(){
 const p=await timeline(),s=active(p)
 s.marks.push({frame:14,text:'明暗部',id:uid(),kind:'warn',region:[.3,.3,.1,.1],review:{pin:[.32,.36],brightness:2.35}})
 const baseTrack=mainTrack(s,'video')
 baseTrack.clips[0].name='=SUM(1,2)';baseTrack.clips[0].brightness=1.26
 baseTrack.clips[0].speed=1.5
 baseTrack.clips[0].pins=[{f:0,q:projection(16/9,18,-20)},{f:50,q:projection(16/9,-20,18)}]
 baseTrack.automation={db:[{f:12,v:0},{f:44,v:-3}]}
 const extra=s.tracks.find(t=>t.type==='video')!
 extra.clips.push(makeClip(p.media[4],47,30,{len:20,offset:.35,freeze:true,muted:true}))
 const a=mainTrack(s,'audio')
 a.clips.push(makeClip(p.media[3],9,30,{len:21,offset:3.52}),makeClip(p.media[3],16,30,{len:105,offset:.132}))
 validate(p)
 assert(cutSheet(p).includes("'=SUM"))
 const out=await exportOtio(p,base,true,new Job('exchange','剪点',()=>{}))
 const text=await f.readFile(out.file,'utf8')
 await f.writeFile(path.join(base,'otio-test.otio'),text,'utf8')
 const ot=JSON.parse(text),layout=parseOTIO(ot,p),d=layout.description
 assert(d.refs.length===5&&d.refs.every(x=>x.matched))
 const links=Object.fromEntries(d.refs.map(x=>[x.key,x.matched!]))
 const imported=conform(p,layout,links,true,false)
 validate({...p,sequences:[...p.sequences,imported],active:imported.id})
 assert.equal(imported.marks[0].frame,s.marks[0].frame);assert.deepEqual(imported.marks[0].region,s.marks[0].region);assert.deepEqual(imported.marks[0].review,s.marks[0].review)
 const v=mainTrack(imported,'video')
 assert.equal(v.clips[0].speed,1.5)
 assert.equal(v.clips[0].brightness,1.26);assert(v.clips[0].muted)
 assert.equal(imported.tracks.filter(t=>t.type==='audio'&&!t.muted).flatMap(t=>t.clips).filter(c=>c.asset===p.media[0].id&&!c.muted).length,1)
 assert.equal(lengthOf(imported),160)
 assert.equal(imported.tracks[0].clips[0].text,'帧序   本地剪辑 123')
 assert.deepEqual(v.clips[0].pins,baseTrack.clips[0].pins)
 assert(imported.tracks.filter(t=>t.type==='audio').some(t=>t.automation?.db?.[1].v===-3))
 const layerProject=structuredClone(p),ls=active(layerProject)
 const adj=insertAdjustment(ls,7,112)
 adj.effects=[{kind:'fringe',amount:.52}]
 ls.tracks.find(t=>t.clips.includes(adj))!.matte={mode:'lumaInv',source:mainTrack(ls,'text').id}
 const meta=parseOTIO(serializeOTIO(layerProject,true).otio,layerProject)
 const loaded=conform(layerProject,meta,Object.fromEntries(meta.description.refs.map(x=>[x.key,x.matched!])),true,false)
 validate({...layerProject,sequences:[loaded],active:loaded.id})
 const parent=loaded.tracks.find(t=>t.clips.some(c=>c.adjustment))
 assert(parent?.matte?.mode==='lumaInv'&&loaded.tracks.find(t=>t.id===parent.matte?.source)?.type==='text')
 const second={...p.media[0],id:uid(),path:'D:\\other\\01 访问.mp4'}
 const p2={...p,media:[...p.media,second]}
 const bare=parseOTIO(serializeOTIO(p,false).otio,p2)
 assert(!bare.description.refs[0].matched)
 assert.throws(()=>conform(p,layout,{}),/请重新关联/)
 ot.tracks.children[0].children[0].media_references.DEFAULT_MEDIA.target_url='https://example.invalid/bad.exe'
 assert(!parseOTIO(ot,p).description.refs[0].matched)
 console.log('OTIO',out.message,'帧数',lengthOf(s))
 const simple=JSON.stringify(serializeOTIO(p,false).otio)
 assert(!simple.includes('file:///'));assert(!simple.includes('codex'))
}
test().catch(e=>{console.error(e);process.exitCode=1})
