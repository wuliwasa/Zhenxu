import * as T from 'three'
import assert from 'node:assert/strict'
import {atPose,type CameraKey} from '../core/world'
import {matchProject,matchPlane,type MatchSettings} from '../core/registration'
import {camera3d} from '../core/world-kit'
import {validPins} from '../core/pin'
const rad=Math.PI/180
function physical(k:CameraKey,o:MatchSettings){
 const c=new T.PerspectiveCamera(2*Math.atan(12/k.lens)/rad,o.w/o.h,.75,180000)
 const v=new T.Vector3(0,0,k.distance).applyEuler(new T.Euler(-k.pitch*rad,k.yaw*rad,0,'YXZ'))
 const target=new T.Vector3(k.x,k.y,k.z)
 c.position.copy(target).add(v);c.lookAt(target);c.rotateZ(k.roll*rad);c.updateMatrixWorld()
 const pt=(u:number,v:number,z=0)=>{
   const p=new T.Vector3((u-.5)*o.aspect*o.height,(.5-v)*o.height,z*o.height).project(c)
   return [.5+p.x/2,.5-p.y/2]
 }
 return {q:[...pt(0,0),...pt(1,0),...pt(1,1),...pt(0,1)],raised:pt(.36,.61,.41)}
}
const config:MatchSettings={w:1920,h:1080,lens:40,aspect:1.6,height:600,len:1,soft:0}
let n=0,max=0,raised=0
for(const [w,h] of [[1920,1080],[1080,1920],[2048,2048]])for(const lens of [14,30,85])for(const aspect of [.55,1,1.8])for(const yaw of [-51,0,38])for(const pitch of [-33,0,50])for(const roll of [-174,0,12,93]){
 const o={...config,w,h,lens,aspect}
 const k=camera3d(0,{yaw,pitch,roll,lens,distance:800+lens*75*Math.max(h/w,1),x:70,y:-49,z:29})
 const target=physical(k,o),pins=[{f:0,q:target.q}]
 if(!validPins(pins,1))continue
 const result=matchPlane(pins,o),restored=physical(result.camera[0],o)
 max=Math.max(max,result.max)
 raised=Math.max(raised,...restored.raised.map((v,i)=>Math.abs(v-target.raised[i])*Math.max(w,h)))
 assert(target.q.every((v,i)=>Math.abs(v-matchProject(k,o).q[i])<1e-9))
 n++
}
console.log('相机独立投影',n,'最差落点',max,'抬高平面后',raised)
assert(n>840&&max<.001&&raised<.001)
const len=900
const o={...config,len}
const track=Array.from({length:len},(_,f)=>{
 const t=f/len
 return {f,q:physical(camera3d(f,{yaw:-29+54*t,pitch:12+9*Math.sin(6.28*t),roll:158+50*t,distance:2310+350*t,x:35*t,y:30}),o).q}
})
const t=performance.now(),curve=matchPlane(track,o)
assert(curve.max<.23&&curve.camera.length<250)
assert(atPose(curve.camera,len-1).roll>200)
const noisy=track.map(k=>({f:k.f,q:k.q.map((v,i)=>v+Math.cos(k.f*2+i*1.7)*.0007)}))
const raw=matchPlane(noisy,o),soft=matchPlane(noisy,{...o,soft:4})
assert(soft.camera.length<raw.camera.length)
const jerk=(keys:CameraKey[])=>track.reduce((v,k,i)=>v+Math.abs(atPose(keys,i+1).yaw+atPose(keys,i-1).yaw-2*atPose(keys,i).yaw),0)
console.log('三组 900 帧',Math.round(performance.now()-t),'ms 关键帧',curve.camera.length,raw.camera.length,soft.camera.length,'误差',curve.max,raw.max,soft.max,'抖动',jerk(raw.camera),jerk(soft.camera))
assert(jerk(soft.camera)<jerk(raw.camera)*.4)
assert.throws(()=>matchPlane(track,{...o,aspect:0}))
assert.throws(()=>matchPlane([{f:0,q:[0,0,1,1,0,1,1,0]}],o))
assert(matchPlane(track,{...o,aspect:2.5}).max>10)

import {decodeScene} from '../agent/world-command'
import {numeric} from '../agent/intents'
import {guessLens,matchWorld} from '../core/registration-kit'
import {checkWorld} from '../core/world'
const instruction='平面相机跟踪，参考帧1，四角百分比 12，12，82，12，82，72，12，72，矩形宽高比16:9，焦距40，添加三维标题「测试」，不导出'
const cmd=decodeScene(instruction)!
assert.equal(cmd.registration!.lens,40)
assert.equal(cmd.registration!.anchor,0)
assert.equal(cmd.registration!.aspect,16/9)
assert.deepEqual(cmd.registration!.quad,[.12,.12,.82,.12,.82,.72,.12,.72])
assert.equal(numeric('百分比，五分钟，四分轨，九十秒'),'百分比,5分钟,4分轨,90秒')
assert.throws(()=>decodeScene(instruction.replace('82，12，','')))
assert.throws(()=>decodeScene(instruction.replace('16:9','0:9')))
assert.throws(()=>decodeScene(instruction.replace('焦距40','焦距-10')))
assert.equal(decodeScene('添加三维标题「平面相机跟踪」')!.registration,undefined)
assert.equal(decodeScene('添加三维标题「画面」，不要平面相机跟踪')!.registration,undefined)
assert.equal(decodeScene('平面相机跟踪，添加圆环，平面比例4:3，焦距自动')!.registration!.shape,'torus')
assert.equal(guessLens(track,1920,1080,config.aspect)!.value,40)
assert.equal(guessLens([{f:0,q:[.2,.2,.8,.2,.8,.8,.2,.8]}],1920,1080,16/9),undefined)
for(const shape of ['brick','torus','sphere','text','plane','empty'] as const){
 const doc=matchWorld({id:'0',settings:o,pins:track,word:'跟随',shape,f:1},curve,30)
 checkWorld(doc)
 assert.deepEqual(doc.camera,curve.camera)
 assert(doc.transparent&&doc.frames===900)
}
console.log('四角百分比、动作否定、标题保护、退化平面、自动估焦与六种三维物体通过')
