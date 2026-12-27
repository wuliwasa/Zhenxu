import path from 'node:path'
import {promises as fs} from 'node:fs'
import assert from 'node:assert/strict'
import {analyze} from '../agent/analyze'
import {parseGoal,planEdit} from '../agent/cutter'
import {base,sample} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {detectScenes,savedScenes} from '../desktop/scenes'
import {probe} from '../desktop/media'
import {Job} from '../desktop/jobs'
import {render} from '../desktop/render'
import {createCanvas} from '@napi-rs/canvas'
import {makeClip,project,active,mainTrack,atKey,end,uid,lengthOf} from '../core/model'
import {scenePoints,defaultPolicy,scenePolicy,sceneOperations} from '../core/scenes'
import {apply,validate} from '../core/edit'
const w=384,h=216,HZ=30
const job=new Job('test','检测镜头',()=>{})
const file=path.join(base,'镜头拆分测试.mp4')
async function sampleReel(tmp:string,speech:string){
 const fh=await fs.open(path.join(tmp,'src.rgba'),'w')
 const dest=createCanvas(w,h),d=dest.getContext('2d')
 let seed=7564773
 const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
 const plates=['#1e5558','#772b4b','#3a2a88','#bc562c','#0b4b48','#b98c37'].map((color,i)=>{
    const p=createCanvas(720,280),g=p.getContext('2d')
    g.fillStyle=color;g.fillRect(0,0,p.width,p.height)
    for(let j=0;j<220;j++){
       g.fillStyle=j%3===0?'#212427a0':'#dddddd60'
       g.fillRect(Math.floor(rnd()*700),Math.floor(rnd()*280),2+Math.floor(rnd()*37),7+Math.floor(rnd()*50))
    }
    g.fillStyle='#eee';g.font='bold 74px Arial';g.fillText('0'+(i+1),110,117)
    return p
 })
 const draw=(i:number,opacity=1,x=0)=>{
   d.globalAlpha=opacity;d.drawImage(plates[i],-x,0)
 }
 try{
   for(let i=0;i<240;i++){
     d.globalAlpha=1;d.fillStyle='black';d.fillRect(0,0,w,h)
     if(i<40)draw(0,1,i*1.4)
     else if(i<82)draw(1,1,i<49?0:i<60?(i-49)*16:176)
     else if(i<98){draw(1,1,176);draw(2,(i-81)/16)}
     else if(i<110)draw(2)
     else if(i<135)draw(3)
     else if(i>=143&&i<170)draw(4)
     else if(i>=170&&i<182)draw(4,1-(i-169)/12)
     else if(i>=182&&i<194)draw(5,(i-181)/12)
     else if(i>=194)draw(5)
     if(i===12||i===120||i===121){d.globalAlpha=1;d.fillStyle='white';d.fillRect(0,0,w,h)}
     if(i<40){d.fillStyle='#fea533';d.fillRect(20+i*6,162,49,28)}
     await fh.write(dest.data())
   }
 }finally{await fh.close()}
 const video=['-f','rawvideo','-pix_fmt','rgba','-s',w+'x'+h,'-framerate','30','-i',path.join(tmp,'src.rgba')]
 const opts=['-threads','4','-c:v','libx264','-crf','16','-pix_fmt','yuv420p']
 await ff([...video,'-i',speech,...opts,'-c:a','aac','-t','8',file])
 const v=path.join(tmp,'手机可变.mp4')
 await ff([...video,'-vf',"select='if(lt(n,100),not(mod(n,2)),1)'",'-fps_mode','vfr',...opts,v])
 return v
}
async function test(){
 const assets=await sample()
 const tmp=await makeTemp()
 try{
   const variable=await sampleReel(tmp,assets[3].path)
   const a=await probe(file),v=await probe(variable)
   const at=performance.now(),index=await detectScenes(a,job)
   console.log('扫描',Math.round(performance.now()-at),'ms',index.frames,index.rows)
   assert.equal(index.frames,240)
   assert.deepEqual(await savedScenes(a),index)
   const cached=await analyze(a,job.signal,()=>{throw Error('应复用已有逐帧数据')})
   assert(cached.precise)
   console.log('自动剪辑候选镜头',cached.shots.map(x=>[x.start*30,x.end*30,x.point*30]))
   assert(!cached.shots.some(x=>[40,110,135,143,181].some(n=>x.start*30+.001<n&&x.end*30-.001>n)))
   assert(!cached.shots.some(x=>x.point*30>135&&x.point*30<143||x.point*30>=82&&x.point*30<97))
   const p=project('分镜测试',w,h,HZ),s=active(p),t=mainTrack(s,'video')
   p.media=[a];const c=makeClip(a,0,s.fps);t.clips.push(c)
   const points=scenePoints(index,c,HZ,{...defaultPolicy,minimum:.18})
   console.log('切点',points.map(x=>[x.kind,x.f,x.score]))
   const phone=await detectScenes(v,job)
   console.log('VFR',v.vfr,phone.frames,phone.rows.map(q=>[q.sec,q.kind,q.n]))
   const known=await detectScenes(assets[5],job)
   console.log('单帧黑闪与红蓝硬切',known.rows)
   assert.deepEqual(points.filter(x=>x.kind==='cut').map(x=>x.f),[40,110,135,143])
   assert(points.some(x=>x.kind==='mix'&&Math.abs(x.f-89)<3))
   assert(points.some(x=>x.kind==='fade'&&Math.abs(x.f-181)<3))
   assert.deepEqual(scenePoints(known,makeClip(assets[5],0,24),24,defaultPolicy).map(q=>q.f),[30,61,110])
   assert(v.vfr)
   assert.deepEqual(scenePoints(phone,makeClip(v,0,HZ),HZ,{...defaultPolicy,minimum:.18}).filter(x=>x.kind==='cut').map(q=>q.f),[40,110,135,143])
   const opt=scenePolicy('只要硬切，最短5帧，灵敏度50',HZ)
   assert.equal(opt.minimum,5/30);assert(!opt.gradual)
   const hits=scenePoints(index,c,HZ,opt)
   const splits=apply(p,sceneOperations(c,a,s,hits,'split',true),'本机','检测',true,true).p
   validate(splits)
   const q=active(splits),rows=mainTrack(q,'video').clips
   assert.equal(rows.length,5)
   const request=(prompt:string)=>parseGoal({prompt,mode:'auto',selected:[c.id],ids:[]},s)
   const spec=request('选中片段按场景拆分，只要硬切，最短5帧，保持原声')
   assert.equal(spec.mode,'edit')
   const byAgent=await planEdit(p,spec)
   console.log('Agent',byAgent.notes)
   assert.deepEqual(mainTrack(byAgent.s,'video').clips.map(z=>z.start),[0,40,110,135,143])
   assert.equal(byAgent.s.tracks.find(t=>t.type==='audio'&&t.clips.length)?.clips[0].len,c.len)
   const marks=await planEdit(p,request('选中片段检测镜头，只打标记，最短5帧，不要切开'))
   assert.equal(mainTrack(marks.s,'video').clips.length,1)
   assert.deepEqual(marks.s.marks.map(m=>m.frame),[40,89,110,135,143,181])
   assert(rows.every((x,i)=>x.muted&&x.start===(i?end(rows[i-1]):0)&&Math.abs(x.offset-x.start/HZ)<.0001))
   assert.equal(lengthOf(q),c.len)
   assert(q.tracks.find(z=>z.type==='audio'&&z.clips[0]?.len===240&&!z.clips[0].muted))
   assert.equal(t.clips.length,1);assert(!c.muted)
   const withMarks=apply(p,sceneOperations(c,a,s,hits,'mark',false),'本机','标记',true,true)
   assert.deepEqual(active(withMarks.p).marks.map(m=>m.frame),[40,110,135,143])
   const chosen=apply(p,sceneOperations(c,a,s,hits,'select',false),'本机','选段',true,true).p
   assert.equal(chosen.media[0].selects?.length,5)
   assert.equal(a.selects,undefined)
   const swift={...c,start:33,speed:2,offset:2,len:75}
   assert.deepEqual(scenePoints(index,swift,HZ,{...opt,minimum:.05}).map(t=>t.f),[58,71,75])
   const raw=async(file:string)=>(await ff(['-i',file,'-pix_fmt','gray','-f','rawvideo','-threads','2','pipe:1'],{max:40*1024**2})).stdout
   const audio=async(file:string)=>(await ff(['-i',file,'-vn','-f','f32le','pipe:1'],{max:8*1024**2})).stdout
   const play=async(proj:typeof p)=>(await render(proj,{format:'mov',codec:'prores',subs:false,quality:'high',qc:true,name:uid()},tmp,job)).file
   const ref=await play(p),out=await play(splits)
   const r=await raw(ref),z=await raw(out)
   assert.equal(r.length,z.length)
   let bad=0
   for(let f=0;f<c.len;f++)if(!r.subarray(w*h*f,w*h*(f+1)).equals(z.subarray(w*h*f,w*h*(f+1))))bad++
   const rs=await audio(ref),zs=await audio(out)
   console.log('拆片后图像差异帧',bad,'音轨完全一致',rs.equals(zs))
   assert.equal(bad,0);assert(rs.equals(zs))
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
