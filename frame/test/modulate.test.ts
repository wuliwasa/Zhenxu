import {planEdit,parseGoal} from '../agent/cutter'
import {project,mainTrack,active,makeClip,type Clip,atKey} from '../core/model'
import {mix0} from '../core/sound'
import {normal,initial,expression,levels,formulas,validProgram,type Program,energy,toDb} from '../core/modulate'
import {position,join,idle,controlledKey,validBindings} from '../core/control'
import {traceLevels} from '../desktop/modulate'
import {bakeRig} from '../core/rig'
import {validate,sliceClip} from '../core/edit'
import {imageEngine} from '../desktop/pictures'
import {base,sample} from './util'
import {Job} from '../desktop/jobs'
import {ff} from '../desktop/system'
import {probe,inputArgs} from '../desktop/media'
import {render} from '../desktop/render'
import path from 'node:path'
import assert from 'node:assert/strict'
async function run(){
 const job=new Job('trace','测试',()=>{})
 const p=project('逐帧能量',320,180,30),s=active(p),fps=s.fps
 p.media=await sample()
 const audio=mainTrack(s,'audio'),video=mainTrack(s,'video')
 audio.clips.push(makeClip(p.media[3],15,fps,{len:225,offset:.45}))
 audio.mix={...mix0,pan:-1}
 const file=path.join(base,'声音控制.png')
 await imageEngine()({create:{width:64,height:64,channels:4,background:'#f5f5f5ff'}}).png().toFile(file)
 const a=await probe(file);p.media.push(a)
 const c=makeClip(a,0,30,{len:270,x:.28,scale:.18})
 video.clips.push(c)
 const q=idle(270,'跟随声音',.28,.5)
 const prog:Program={rate:30,lines:{scale:'value * (1 + .28 * amp)',x:'value + .41*amp',y:'0.06*sin(t*tau)'}}
 const spec={from:0,to:270,...initial,track:audio.id}
 const trace=await traceLevels(p,s,{...spec,channel:'left'},job)
 await assert.rejects(traceLevels(p,s,{...spec,channel:'right'},job),/静音/)
 await assert.rejects(traceLevels(p,s,{...spec,track:'missing'},job),/声音轨道/)
 const f=await traceLevels(p,s,{...spec,band:'low',low:35,high:180},job)
 assert.notEqual(f.data,trace.data);assert.equal(trace.data.length,540)
 assert.equal(trace.data.slice(0,30),'00'.repeat(15));assert.equal(trace.data.slice(-60),'00'.repeat(30))
 prog.signal=trace;prog.response={...normal}
 assert(validProgram(prog))
 q.program=prog;c.bindings=[join(c,q,0)]
 for(const f of formulas)assert(validProgram({...prog,lines:{[f.axis]:f.formula}}))
 for(const bad of ['square(5)','values','12e50000','5/','-','1.2+f[0]','globalThis','Math.sin(t)','constructor(0)','x=3','amp(0)','x y','f0','__proto__','value /* x */','"17"','('.repeat(80)+'1'+')'.repeat(80),'cos(1,2)']){
    assert.throws(()=>expression(bad),bad)
    assert(!validBindings([join(c,{...q,program:{...prog,lines:{x:bad}}},0)]))
 }
 const scalar=(line:string,i=30)=>position({...q,program:{...prog,lines:{x:line}}},i).x
 assert.equal(scalar('2^-2'),.25);assert.equal(scalar('2^3^2/512'),1);assert.equal(scalar('-2^2/4'),-1)
 assert.equal(scalar('time * fps - frame'),0)
 assert.equal(scalar('choose(frame >= 30, 2, 1)'),2)
 assert.equal(scalar('sin(tau/4) + sqrt(4) - abs(-2)'),1)
 assert.equal(scalar('value / 0'),0)
 assert.equal(scalar('wiggle(9, 0.08, 11)',47),scalar('wiggle(9, 0.08, 11)',47))
 const env=levels(prog)!
 assert(energy(env,0)===0&&Math.max(...env)>.35&&env[269]<.002)
 assert(Math.abs(scalar('sample(-4)',55)-env[51])<1e-6)
 const part=sliceClip(c,53,141,30)
 const baked=bakeRig(s,c,a)
 for(let i=0;i<88;i++){
    const x=controlledKey(s,c,i+53).x
    assert(Math.abs(x-controlledKey(s,part,i).x)<1e-8)
    assert(Math.abs(x-atKey(baked,i+53).x)<1e-7)
 }
 validate(p)
 const goal=parseGoal({mode:'auto',prompt:'让选中画面跟着第1条音轨的低频放大18%，回落230毫秒，保持原声',selected:[c.id],ids:[]},s)
 assert.equal(goal.mode,'edit')
 const guided=await planEdit(p,goal)
 console.log('声音指令',guided.notes)
 const model=mainTrack(guided.s,'video').clips[0].bindings?.at(-1)!.control.program
 assert(model?.signal?.band==='low'&&model.lines.scale?.includes('0.18')&&model.response?.release===230)
 assert.deepEqual(model.signal.data,f.data)
 const math=await planEdit(p,parseGoal({mode:'auto',prompt:'选中片段旋转表达式“value + 8*sin(t*tau)”',selected:[c.id],ids:[]},s))
 assert.equal(mainTrack(math.s,'video').clips[0].bindings!.at(-1)!.control.program?.lines.rotation,'value + 8*sin(t*tau)')
 assert.equal(c.bindings.length,1)
 console.log('分析声道正确，270 帧包络',Math.max(...env),env[0],env[269])
 const out=await render(p,{format:'mov',codec:'prores4444',quality:'master',alpha:true,qc:true,subs:true},base,new Job('export','实时',()=>{}))
 const {stdout}=await ff([...inputArgs(out.file),'-an','-vf','alphaextract','-pix_fmt','gray','-f','rawvideo','pipe:1'],{max:20e6})
 assert.equal(stdout.length,270*320*180)
 let worst=0,area=0
 for(let i=0;i<270;i++){
    const frame=stdout.subarray(i*57600,(i+1)*57600)
    let sx=0,sy=0,n=0
    for(let t=0;t<frame.length;t++)if(frame[t]>=128){n++;sx+=t%320+.5;sy+=Math.floor(t/320)+.5}
    const k=controlledKey(s,c,i)
    assert(n>0)
    worst=Math.max(worst,Math.hypot(sx/n-k.x*320,sy/n-k.y*180))
    area=Math.max(area,Math.abs(Math.sqrt(n)-180*k.scale))
 }
 console.log('270 帧导出最大中心和宽度偏差',worst,area)
 assert(worst<1.1&&area<1.4)
}
run().catch(e=>{console.error(e);process.exitCode=1})
