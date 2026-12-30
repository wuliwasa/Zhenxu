import assert from 'node:assert/strict'
import {active,project,makeClip,newKey,track,uid,type Asset,type Clip} from '../core/model'
import {cutReview} from '../core/cut-review'

const p=project('匿名审片',1920,1080,30),s=active(p)
const video=():Asset=>({
 id:uid(),hash:uid(),name:'不要返回名称',path:'不要返回地址',kind:'video',w:1920,h:1080,duration:5000,fps:30,
 size:42,stamp:1,codec:'h264',audio:true,rate:48000,acodec:'aac'
})
const a=video(),b=video(),c=video()
p.media.push(a,b,c)
const [text,over,base,sound]=s.tracks
const shot=(source:Asset,start:number,len:number,offset=0,patch:Partial<Clip>={})=>
 makeClip(source,start,s.fps,{len,offset,...patch})
const check=()=>cutReview(p,s).flags
const flag=(code:string)=>check().find(q=>q.code===code)
const none=()=>assert.deepEqual(check(),[])

base.clips=[shot(a,0,90),shot(a,90,60,1,{scale:1.5})]
const original=structuredClone(p)
const replay=flag('replay')
assert(replay?.blocking)
assert.deepEqual([replay.frame,replay.stop],[90,150])
assert(!JSON.stringify(replay).includes('不要返回'))
assert(!JSON.stringify(replay).includes(a.id))
assert.deepEqual(p,original)
base.locked=true;none();base.locked=false
base.clips[1].locked=true;none();base.clips[1].locked=false
base.clips[0].locked=true;assert.equal(flag('replay')?.blocking,false);base.clips[0].locked=false

// Splitting a digital punch-in into several short pieces cannot hide a rewind.
base.clips=[shot(a,0,60),shot(b,60,21),...Array.from({length:5},(_,i)=>shot(a,81+6*i,6,1+.2*i,{scale:1.1+i*.1}))]
assert(flag('replay')?.blocking)
assert.equal(flag('replay')?.frame,81)
base.clips=[shot(a,0,60,2,{speed:2}),shot(b,60,24),shot(a,84,60,5,{speed:.8})]
assert.equal(flag('replay')?.blocking,true)
assert.equal(flag('replay')?.stop,122)
base.clips=[shot(a,0,60,2),shot(b,60,72),shot(a,132,60,2)]
none()
base.clips=[shot(a,0,60,4),shot(a,60,60,1)]
assert(flag('jump-back')&&!flag('replay'))
base.clips=[shot(a,0,60),shot(a,45,60,1.5,{fadeIn:15})]
none()
base.clips=[shot(a,0,60),shot(a,60,60,0,{freeze:true})]
none()
base.clips=[shot(a,0,60),shot(b,60,60)]
a.sample=b.sample=uid()
assert.equal(flag('replay')?.blocking,false)
delete a.sample;delete b.sample
none()

base.clips=[shot(a,0,60),shot(c,60,2),shot(b,62,59)]
assert.equal(flag('flash')?.frame,60)
base.clips[1].repair='flash';none()
base.clips.splice(1,1)
assert.equal(flag('gap')?.blocking,true)
text.clips=[makeClip(undefined,60,s.fps,{len:2,caption:true})]
assert(flag('gap'))
text.clips[0].caption=false;none()
text.clips=[]
over.clips=[shot(b,60,2)]
none()
over.hidden=true;assert(flag('gap'));over.hidden=false
over.clips=[]
base.clips[1].fadeIn=5
assert.equal(flag('gap')?.blocking,false)
base.clips=[shot(a,0,60),shot(a,60,2,2),shot(a,62,59,62/30)]
none()
base.clips=[shot(a,3,57)]
assert.equal(flag('gap')?.frame,0)
base.clips=[shot(a,0,60)]
sound.clips=[shot(c,0,70,0,{type:'audio',audioOnly:true})]
assert.equal(flag('gap')?.frame,60)
sound.clips=[]
over.clips=[shot(b,12,2)]
assert.equal(flag('flash')?.frame,12)
over.clips[0].fadeOut=2;none()

base.clips=[shot(a,0,120)]
over.clips=[shot(b,15,60,0,{x:.94})]
const panel=flag('split')
assert(panel&&!panel.blocking&&panel.frame===44)
over.clips[0].locked=true;none();over.clips[0].locked=false
over.clips[0].keys=[{...newKey(over.clips[0],0),x:.5},newKey(over.clips[0],30),{...newKey(over.clips[0],59),x:.5}]
none()
over.clips=[shot(c,15,60,0,{scale:.55})]
assert(flag('occlusion')&&!flag('split'))
over.clips[0].x=.15;none()
over.clips[0].x=.5
base.matte={source:over.id,mode:'alpha'};none();delete base.matte
over.clips=[shot(c,0,120)]
base.clips.push(shot(a,120,90))
assert(!flag('replay')?.blocking)

over.clips=[]
base.clips=[shot(a,0,120,1,{muted:true})]
sound.clips=[shot(a,0,120,1,{type:'audio',audioOnly:true})]
none()
sound.clips[0].offset=1.2
assert.equal(flag('sync')?.frame,0)
sound.clips[0].offset=1;sound.clips[0].speed=.85
assert.equal(flag('sync')?.frame,119)
sound.muted=true;none();sound.muted=false
sound.clips=[shot(b,0,120,0,{type:'audio',audioOnly:true})]
none()
sound.clips=[shot(a,105,15,1,{type:'audio',audioOnly:true})]
none()
sound.clips=[]
// Large, reversed arrays exercise sorting without changing the original.
s.tracks.push(track('video','空画面'))
base.clips=Array.from({length:20000},(_,i)=>shot(i%2?a:b,i*6,6,i*.2)).reverse()
none()
assert.equal(base.clips[0].start,19999*6)
console.log('精剪画面检查通过 · 同源回放、短插镜、变焦变速、闪切闪空、叠画与分离原声')
