
import assert from 'node:assert/strict'
import {sample,root} from './util'
import {uid,active,makeClip,mainTrack,project} from '../core/model'
import {type Rack,type AudioKind,StereoRack,insert,soundPresets,validRack,rackSpecs,preRoll} from '../core/rack'
import {planEdit} from '../agent/cutter'
import {parseGoal} from '../agent/intents'
import {apply,validate} from '../core/edit'
import {render} from '../desktop/render'
import {ff} from '../desktop/system'
import {Job} from '../desktop/jobs'
async function test(){
 const p=project('音效实测',640,360,25)
 p.media=await sample()
 const a=p.media[3],s=active(p),t=mainTrack(s,'audio')
 t.clips=[makeClip(a,0,25,{len:82,offset:1})]
 mainTrack(s,'video').clips=[makeClip(p.media[2],0,25,{len:130})]
 const get=async(file:string)=>{const bytes=(await ff(['-i',file,'-vn','-f','f32le','-c:a','pcm_f32le','pipe:1'],{max:32*1024*1024})).stdout;return new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length))}
 const source=await get(a.path)
 const l=source.slice(0,120000),r=source.slice(21000,141000)
 const effects=(Object.keys(rackSpecs) as AudioKind[]).map(kind=>insert(kind))
 assert(validRack({effects}))
 for(const fx of effects){
   assert(!validRack({effects:[{...fx,v:[Infinity]}]}))
   const x=l.slice(),y=r.slice(),b=l.slice(),c=r.slice(),cfg={effects:[fx]}
   new StereoRack(cfg).run(x,y)
   const part=new StereoRack(cfg)
   for(let i=0;i<b.length;i+=128)part.run(b.subarray(i,i+128),c.subarray(i,i+128))
   assert(b.every((n,i)=>Number.isFinite(n)&&Math.abs(n-x[i])<.000001))
   assert(c.every((n,i)=>Number.isFinite(n)&&Math.abs(n-y[i])<.000001))
   const total=b.reduce((n,x,i)=>n+Math.abs(x-l[i])+Math.abs(c[i]-r[i]),0)
   assert(total>0,fx.kind)
   console.log(fx.kind,'修改样本差',total.toFixed(3))
 }
 const goal=parseGoal({mode:'auto',prompt:'第一条音轨抑制 50 Hz 工频，开噪声门 -44 dB，去齿音，加一点混响 18%。',ids:[]},s)
 assert.equal(goal.mode,'edit')
 const edited=await planEdit(p,goal)
 const newTrack=edited.s.tracks[3]
 console.log('助手设置音频处理',newTrack.rack)
 assert.equal(newTrack.db,t.db)
 assert.deepEqual(newTrack.rack?.effects.map(f=>f.kind),['hum','gate','deess','hall'])
 assert.equal(newTrack.rack!.effects[1].v[0],-44)
 assert.equal(newTrack.rack!.effects[3].v[4],18)
 const opts={name:'插入效果 '+uid(),format:'wav' as const,codec:'auto' as const,quality:'high' as const,qc:true,subs:false}
 const job=new Job('export','效果验收',()=>{})
 const before=await get((await render(p,opts,root,job)).file)
 t.rack={effects:[insert('delay',[250,30,100,100])]}
 const delay=await get((await render(p,opts,root,job)).file)
 const pos=2*48000*.25
 assert.equal(before.length,delay.length)
 assert(delay.slice(0,pos).every(v=>Math.abs(v)<1e-6))
 const error=before.slice(0,pos).reduce((n,v,i)=>Math.max(n,Math.abs(v-delay[i+pos])),0)
 console.log('延迟 250ms 源信号误差',error);assert(error<.00001)
 t.rack={effects:[insert('gate'),insert('deess'),insert('hall',[18,59,1.8,40,32]),insert('delay',[223,40,10,22])]}
 const wet=await get((await render(p,opts,root,job)).file)
 const lo=84,hi=98
 const part=await get((await render(p,{...opts,range:[lo,hi]},root,job)).file)
 assert.equal(part.length,2*48000*(hi-lo)/25)
 const diff=part.reduce((n,v,i)=>Math.max(n,Math.abs(v-wet[i+lo*2*48000/25])),0)
 console.log('原片结束后的选区延续效果',diff,'尾音峰值',part.reduce((n,v)=>Math.max(Math.abs(v),n),0))
 assert(part.some(v=>Math.abs(v)>.00001)&&diff<.00001)
 t.rack.off=true
 const bypass=await get((await render(p,opts,root,job)).file)
 assert(bypass.every((v,i)=>v===before[i]));console.log('旁通与原片采样一致')
}
test().catch(e=>{console.error(e);process.exitCode=1})
