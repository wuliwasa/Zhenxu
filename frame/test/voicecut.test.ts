import assert from 'node:assert/strict'
import path from 'node:path'
import {probe} from '../desktop/media'
import {room,roomFolder} from './switchroom'
import {analyzeVoices} from '../desktop/voice-analysis'
import {programCut,program,voiceSheetValid,defaultsForCameras,cameras,recordings,geometry} from '../core/voice-cut'
import {adjustTakes,rollRange,shotAt} from '../core/take-edit'
import {voicePlan} from '../core/voice-plan'
import {cameraAt} from '../core/align'
import {validate,apply} from '../core/edit'
import {active,frameAt,end,lengthOf} from '../core/model'
import {ff} from '../desktop/system'
import {render} from '../desktop/render'
import {Job} from '../desktop/jobs'
const job=()=>new Job('test','发言导播',()=>{})
async function test(){
 const {p,s,a,cuts}=await room()
 validate(p)
 const config=defaultsForCameras(p,s,'split',3)
 config.lead=0;config.min=.88
 console.time('双声道')
 const r=await analyzeVoices(p,s,config,job())
 console.timeEnd('双声道')
 console.log('分录',r.cuts,r.notes,r.active,r.evidence)
 assert.deepEqual(r.cuts.map(x=>x.angle),[1,2,1,2])
 for(const [i,k] of cuts.entries())assert(Math.abs(r.cuts[i+1].from-k*s.fps)<=1)
 const rolled=adjustTakes(s,config,r.cuts,1,{kind:'roll',frame:82})
 assert.equal(rolled[0].to,82)
 assert.equal(shotAt(rolled,81),0);assert.equal(shotAt(rolled,82),1)
 const split=adjustTakes(s,config,rolled,1,{kind:'split',frame:123})
 const pinned=adjustTakes(s,config,split,2,{kind:'take',angle:3})
 const joined=adjustTakes(s,config,pinned,2,{kind:'merge'})
 assert.equal(pinned.length,5)
 assert.equal(pinned[2].angle,3)
 assert.equal(joined[1].angle,2)
 assert.equal(joined[1].to,r.cuts[1].to)
 assert.equal(r.cuts[1].from,79)
 assert.equal(rollRange(s,r.cuts,1)!.from,1)
 const d=programCut(s,config,r.cuts,'双人对话')
 const v={...p,active:d.id,sequences:[...p.sequences,d]}
 validate(v)
 assert.equal(lengthOf(d),lengthOf(s))
 assert.equal(program(s)!.clips.length,1)
 assert.equal(recordings(d)[0].clips[0].asset,a[3].id)
 assert.deepEqual(recordings(d).map(t=>t.muted),[false,true,true,true])
 for(const k of r.cuts){
    const clip=program(d)!.clips.find(c=>c.start===k.from)!
    assert.equal(cameraAt(d,k.from),k.angle)
    assert(Math.abs(frameAt(clip,k.from,d.fps)-k.from/s.fps)<1e-7)
 }
 const bad=path.join(roomFolder,'机位二-掉信号.mkv')
 await ff(['-i',a[1].path,'-vf',"drawbox=color=black:t=fill:enable='between(t,3.0,4.9)'",'-c:v','libx264','-threads','2','-c:a','copy',bad])
 const blackout=await probe(bad)
 const broken=structuredClone(p)
 const store=active(broken)
 broken.media.push(blackout)
 cameras(store)[1].clips[0].asset=blackout.id
 const rescue=await analyzeVoices(broken,store,config,job())
 console.log('掉信号',rescue.cuts,rescue.notes)
 assert(rescue.cuts.some(k=>k.angle===3&&k.reason==='rescue'&&k.from===79&&k.to===156))
 assert(rescue.repair>0)
 const report=await analyzeVoices(broken,store,{...config,rescue:false},job())
 assert.deepEqual(report.cuts,r.cuts)
 assert(report.notes.some(v=>v.includes('未替换')))
 const mics=defaultsForCameras(p,s,'mics',3)
 mics.lead=0
 const m=await analyzeVoices(p,s,mics,job())
 console.log('独立近讲',m.cuts,m.notes,m.evidence)
 assert.deepEqual(m.cuts.map(q=>q.angle),[1,2,1,2])
 assert.deepEqual(m.cuts.map(q=>q.from),r.cuts.map(q=>q.from))
 const same=defaultsForCameras(p,s,'auto',3)
 for(const x of same.mics)x.lane=0
 const u=await analyzeVoices(p,s,same,job())
 console.log('相同参考',u.notes,u.evidence)
 assert(!u.complete&&u.notes.some(x=>x.includes('走势几乎相同')))
 assert.equal(u.cuts.length,1)
 assert.equal(u.cuts[0].angle,1)
 const saved=apply(p,[{op:'take',frame:91,camera:3,to:146}]).p
 const interval=active(saved)
 const locked=program(interval)!.clips.find(c=>c.start===91)!
 locked.locked=true
 const revised={...mics,range:[42,247] as [number,number]}
 const data=await analyzeVoices(saved,interval,revised,job())
 console.log('带锁定',data.cuts)
 assert(data.cuts.some(x=>x.reason==='fixed'&&x.angle===3&&x.from===91&&x.to===146))
 assert.throws(()=>voiceSheetValid(interval,revised,data.cuts.map(x=>({...x,reason:'mic' as const}))))
 const iLocked=data.cuts.findIndex(r=>r.reason==='fixed')
 for(const a of [{kind:'roll',frame:97},{kind:'take',angle:1},{kind:'merge'},{kind:'split',frame:99}] as const)assert.equal(adjustTakes(interval,revised,data.cuts,iLocked,a),data.cuts)
 assert(!rollRange(interval,data.cuts,iLocked+1))
 const range=programCut(interval,revised,data.cuts,'范围')
 assert.equal(cameraAt(range,29),1)
 assert.equal(cameraAt(range,91),3)
 assert.equal(cameraAt(range,260),1)
 assert(program(range)?.clips.find(c=>c.start===91)?.locked)
 const payload={format:'mov' as const,codec:'prores' as const,quality:'high' as const,qc:true,subs:true}
 const one=await render(p,payload,roomFolder,job())
 const two=await render(v,payload,roomFolder,job())
 const pcm=(file:string)=>ff(['-i',file,'-map','0:a:0','-ar','48000','-f','s24le','pipe:1']).then(v=>v.stdout)
 const x=await pcm(one.file),y=await pcm(two.file)
 assert.equal(x.length,11*48000*2*3)
 assert(x.equals(y))
 const bytes=(await ff(['-i',two.file,'-an','-vf','scale=1:1:flags=area','-pix_fmt','rgb24','-f','rawvideo','-fps_mode','passthrough','pipe:1'])).stdout
 assert.equal(bytes.length,990)
 for(const c of r.cuts)for(let i=c.from;i<c.to;i++){
    const idx=i*3
    assert.equal(bytes[idx]>bytes[idx+2]?1:2,c.angle,'节目输出第 '+i+' 帧')
 }
 const g=geometry(s,config)
 const fake=[1,2].map(angle=>({angle,trim:0,sound:new Uint8Array(688)}))
 for(let i=0;i<344;i++)for(const a of fake){
   const t=i*.032
   const active=t<2||t>5.5
   a.sound[i*2]=active?(t>6.8&&t<9.2?217:(t<5.5?1:2)===a.angle?209:172):0
   a.sound[i*2+1]=active?241:0
 }
 const check=voicePlan({geo:g,list:fake,cfg:config})
 console.log('多人和长停顿',check.cuts)
 assert(check.cuts.some(x=>x.angle===3&&x.reason==='rest'))
 assert(check.cuts.some(x=>x.angle===3&&x.reason==='both'))
 const actor=fake.map(x=>({...x,sound:fake[0].sound,lip:new Uint8Array(2*69)}))
 for(let i=0;i<69;i++)for(const row of actor){
   row.lip![2*i]=(i<25?1:2)===row.angle?180:5
   row.lip![2*i+1]=244
 }
 const vision=voicePlan({geo:g,list:actor,cfg:{...config,mode:'face'}})
 assert(vision.cuts.some(x=>x.angle===2&&x.reason==='mouth'))
 console.log('导播节目 330 帧逐帧验证，主声 '+x.length+' 字节一致，锁定范围与多路分录通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
