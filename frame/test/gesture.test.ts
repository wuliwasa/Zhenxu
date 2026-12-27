import {timeline} from './util'
import {active,mainTrack,atKey,audition} from '../core/model'
import {planEdit,parseGoal} from '../agent/cutter'
import {gestureHint} from '../agent/gesture'
import {validate} from '../core/edit'
import {unpack} from '../core/spline'
import assert from 'node:assert/strict'
async function test(){
 const p=await timeline(),s=active(p)
 const t=mainTrack(s,'video')
 const clip=async(prompt:string)=>{
   const spec=parseGoal({mode:'auto',prompt,selected:[t.clips[0].id],ids:[]},s)
   assert.equal(spec.mode,'edit')
   const q=await planEdit(p,spec)
   validate(audition(p,q.s))
   console.log(prompt,q.notes)
   return mainTrack(q.s,'video').clips
 }
 const rows=await clip('第一个镜头走抛物线，向右移动40%，开始半秒后再放大到120%，音量在结尾两秒减到-8dB。')
 const c=rows[0],l=unpack(c)
 assert.deepEqual(l.scale.map(p=>p.f),[15,74])
 assert.deepEqual(l.x.map(p=>p.f),[0,74])
 assert.deepEqual(l.db.map(p=>p.f),[15,74])
 const a=atKey(c,0),b=atKey(c,37),d=atKey(c,74)

 assert(Math.abs(b.y-.32)<1e-6&&Math.abs(b.x-.7)<1e-6&&Math.abs(a.y-.5)<1e-6)
 assert.equal(d.x,.9)
 assert.equal(d.scale,1.2)
 assert.equal(d.db,-8)
 assert.equal(rows[1].keys.length,0)
 const u=(await clip('选中画面开头1秒缓入缓出，缩放从80%逐渐变到140%，旋转从15度到35度，透明度从0%到100%，音量逐渐降低12分贝，保持原声'))[0]
 const v=atKey(u,0),w=atKey(u,74)
 assert.equal(v.scale,.8);assert.equal(unpack(u).scale.at(-1)!.f,30)
 assert.equal(w.scale,1.4)
 assert.equal(v.rotation,15);assert.equal(w.rotation,35)
 assert.equal(v.opacity,0);assert.equal(w.opacity,1)
 assert(!unpack(u).db.length);assert.equal(w.db,t.clips[0].db)
 const x=await clip('第一镜向左移动64像素，第二镜在前15帧内匀速上移，向上平移36像素，第三镜线性顺时针转动90度')
 assert.equal(atKey(x[0],74).x,.4)
 assert.equal(atKey(x[1],59).y,.4);assert.equal(unpack(x[1]).y.at(-1)!.f,15)
 assert.equal(atKey(x[2],24).rotation,90)
 const vol=await clip('选中片段音量在前15帧匀速降低6分贝，最后10帧放大到130%')
 const a2=unpack(vol[0])
 assert.equal(a2.db[0].arc,undefined)
 assert.equal(a2.db[1].v,-6)
 assert.equal(a2.db[1].f,15)
 assert.equal(a2.scale[0].f,65)
 assert(!gestureHint('选中片段放大到120%'))
 assert(!gestureHint('第一镜音量降低4分贝'))
 await assert.rejects(clip('选中片段等待18秒后再放大到150%'),/动画时间/)
}
test().catch(e=>{console.error(e);process.exitCode=1})
