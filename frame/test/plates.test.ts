import assert from 'node:assert/strict'
import path from 'node:path'
import {ff} from '../desktop/system'
import {setup,sample,base} from './util'
import {probe} from '../desktop/media'
import {fromReel,plateReel} from '../core/plate-clips'
import {active,makeClip,project,uid} from '../core/model'
import {galleries,gallery,makePlate,reshape} from '../core/plate-kit'
import {curvePoint,uvRect,plateQueries,plateSources,plateAt,validateQueries,plateEligible} from '../core/plates'
import {startWorld} from '../core/world-kit'
import {checkWorld} from '../core/world'
import {PlateReader,previewPlates,endPlates} from '../desktop/plate-reader'
import {FilmSurface,grayAt} from '../ui/plate-mesh'
import {decodeScene,composeScene} from '../agent/world-command'
import {checkScreenGrants,plateInputs} from '../agent/plate-command'
import {orderPreview} from '../agent/director'

const near=(x:number,y:number,tol=.0001)=>assert(Math.abs(x-y)<tol,x+' 与 '+y)
async function fixture(){
  setup()
  const w=120,h=80,size=w*h*4,bytes=Buffer.alloc(size*60)
  for(let n=0;n<60;n++)for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const at=n*size+(w*j+i)*4
    bytes[at]=n*4;bytes[at+1]=j<40?211:44;bytes[at+2]=i<60?36:225;bytes[at+3]=i<22?0:255
  }
  const file=path.join(base,'三维画屏帧号.mov')
  await ff(['-f','rawvideo','-pixel_format','rgba','-video_size',w+'x'+h,'-framerate','30','-i','pipe:0','-an','-c:v','png','-f','mov',file],{input:bytes})
  return await probe(file)
}
async function main(){
 const a=await fixture()
 const refs=await sample()
 assert(a.alpha&&a.duration===2)
 const d=startWorld(720,480,30,95)
 const p=project('三维影像',720,480,30)
 p.media=[a,...refs]
 const inputs=plateInputs(p.media,[a.id,refs[2].id,refs[0].id],'按顺序组接')
 assert(!plateEligible(refs[3]))
 assert.equal(plateInputs(p.media,inputs.map(k=>k.id),'放入第2份素材')[0].id,refs[2].id)
 assert.equal(inputs.length,3)
 for(const [i,label] of galleries.entries())for(const [w,h] of [[1920,1080],[540,960],[1080,1080]]){
    const generated=gallery({...d,w,h},inputs,i)
    checkWorld(generated)
    assert.equal(generated.name,label)
    const req=decodeScene('新建'+label+'，持续 3.5 秒，透明背景，复检并导出')!
    assert.equal(req.gallery,i)
    const scene=composeScene(req,w,h,30,105,undefined,inputs)
    checkWorld(scene)
    assert.equal(scene.name,label)
    assert.equal(scene.nodes[0].plate!.source,a.id)
 }
 const shot=decodeScene('新建三维曲面屏，用第1份素材，画屏弧度 55，画屏起点 0.3 秒，画屏速度 1.5，持续 2 秒，透明背景，循环播放')!
 assert.equal(shot.duration,2)
 const scene=composeScene(shot,720,480,30,60,undefined,inputs)
 assert.equal(scene.nodes.length,1)
 assert.throws(()=>checkScreenGrants(scene,[],true),/原始影像/)
 assert.deepEqual(checkScreenGrants(scene,[a.id],true),[a.id])
 const panel=scene.nodes[0],q=panel.plate!
 assert.equal(q.play,'repeat');near(q.bend,55);near(q.speed,1.5);near(q.start,.3)
 const plan=orderPreview(p,{prompt:'做多屏画廊，持续 1 秒，透明背景',ids:inputs.map(q=>q.id),mode:'auto',useAI:false,faceCheck:false,captions:false,export:false})
 assert.equal(plan.modeLabel,'三维影像')
 const change=decodeScene('修改选中三维合成，第1块画屏换成第2份素材，改成球面，开启场景照明')!
 const updated=composeScene(change,720,480,30,60,scene,plateInputs(p.media,inputs.map(q=>q.id),change.words))
 assert.equal(updated.nodes[0].plate!.source,refs[2].id)
 assert.equal(updated.nodes[0].plate!.shape,'sphere')
 assert(updated.nodes[0].plate!.lit)
 assert.equal(panel.plate!.source,a.id)
 assert.throws(()=>checkWorld({...scene,nodes:[{...panel,plate:{...q,speed:0}}]}),/影像/)
 assert.throws(()=>checkWorld({...scene,nodes:Array.from({length:9},()=>({...panel,id:uid()}))}),/8 层/)
 assert.equal(plateSources(scene).length,1)
 near(plateAt(a,q,35,30)!, .35)
 near(plateAt(a,{...q,play:'still'},76,30)!, .3)
 assert.equal(plateAt(a,{...q,play:'hide'},50,30),null)
 near(plateAt(a,{...q,play:'hold'},50,30)!,2)
 let uv=uvRect({...q,fit:'contain'},1600,900,800,800)
 near(uv.w,800);near(uv.h,450)
 uv=uvRect({...q,fit:'crop'},1600,900,800,800)
 near(uv.u,9/16);near(uv.x,7/32)
 near(curvePoint(180,Math.PI*100,Math.PI*50).z,100)
 near(curvePoint(180,Math.PI*100,Math.PI*50).x,100)
 const original=active(p)
 const v=original.tracks.find(t=>t.type==='video')!
 const c1=makeClip(a,50,30,{speed:1.25,offset:.135,len:17}),c2=makeClip(a,67,30,{offset:.9,freeze:true,len:8})
 const v2=makeClip(refs[2],56,30,{len:20})
 v.clips=[c1,c2]
 const src=plateReel(p,original,new Set([c1.id,c2.id]))
 assert.equal(src.layout,2)
 assert.equal(src.at,50);assert.equal(src.len,25)
 for(let i=0;i<9;i++){
    const built=fromReel(startWorld(d.w,d.h,d.fps,src.len),src,i)
    checkWorld(built)
    assert.equal(built.nodes.length,2)
    assert.equal(built.nodes[0].first,0)
    assert.equal(built.nodes[1].last,24)
    assert.equal(built.nodes[1].first,17)
    near(plateAt(a,built.nodes[0].plate!,3,30)!, .26)
    near(plateAt(a,built.nodes[1].plate!,5,30)!, .9)
 }
 original.tracks.push({...v,id:uid(),clips:[v2]})
 const stacked=plateReel(p,original,new Set([c1.id,c2.id,v2.id]))
 assert.equal(stacked.layout,3)
 assert.equal(stacked.len,26)
 const goal={prompt:'按选中片段时间建三维画屏，镜头推近，复检',selected:[c1.id,c2.id,v2.id],ids:inputs.map(q=>q.id),mode:'auto' as const,useAI:false,faceCheck:false,captions:false,export:false}
 assert(decodeScene(goal.prompt)!.reel)
 assert(decodeScene('把选中片段做成三维画屏')!.reel)
 assert(orderPreview(p,goal).summary.includes('多屏画廊'))
 assert.throws(()=>orderPreview(p,{...goal,ids:[a.id],externalRequest:true}),/授权/)
 assert.throws(()=>orderPreview(p,{...goal,prompt:goal.prompt+'，持续 2 秒'}),/总时长/)
 assert.throws(()=>plateReel(p,original,new Set()),/选中/)
 const controller=new AbortController()
 const read=new PlateReader(p,controller.signal)
 const checks:number[]=[]
 const prime={...d,nodes:[makePlate(a,d)]}
 const lookup=async(index:number)=>{
    const rows=plateQueries(prime,index,read.assets)
    const reply=await read.samples(rows)
    const pix=reply.data[0],x=pix.bytes
    const v=x[4*30]
    assert.equal(v,Math.min(59,index)*4)
    assert.equal(x[0+3],0);assert.equal(x[4*30+3],255)
    assert.equal(x[4*30+1],211);assert.equal(x.at(-3),44)
    checks.push(index)
    return pix
 }
 try{
    const first=await lookup(0)
    assert(grayAt(first,.1,.9)===0)
    const mesh=new FilmSurface(prime.nodes[0])
    mesh.update(true,first)
    assert(mesh.mesh.visible);near(mesh.mesh.geometry.boundingBox!.max.x,prime.nodes[0].w/2)
    mesh.update(false);assert(!mesh.mesh.visible)
    for(const k of [1,2,3,4,8,9,31,32,33,34,49,7,8,9,10,36,55,56,57,58,59,60,61,92,21])await lookup(k)
    const items=plateQueries(prime,5,read.assets)
    assert.throws(()=>validateQueries([...items,...items],read.assets),/参数/)
    assert.throws(()=>validateQueries([{...items[0],source:'X'}],read.assets),/离线/)
    assert.throws(()=>validateQueries([{...items[0],edge:5000}],read.assets),/参数/)
    assert.throws(()=>validateQueries([{...items[0],rate:NaN}],read.assets),/参数/)
    assert.throws(()=>validateQueries([{...items[0],at:222}],read.assets),/时间/)
    const session=uid(),details={project:p.id,session,rows:items}
    const firstPreview=await previewPlates(p,details)
    assert.equal(firstPreview?.data[0].bytes[4*30],20)
    await previewPlates(p,{session,project:p.id})
    await assert.rejects(previewPlates(p,{...details,project:'gone'}),/工程/)
    const frame=async(f:number)=>read.frame(scene,f)
    for(const n of [0,1,2,10,11,12,21,22,23,32,33,34,35,36,37,44,45,46,59]){
       const img=(await frame(n)).data[0]
       const expected=Math.floor(plateAt(a,q,n,30)!*30+.00001)
       assert.equal(img.bytes[4*30],expected*4,'变速画屏帧 '+n)
    }
    for(const n of [0,1,2,4,6]){
       const t=gallery(d,[refs[n]],0)
       const x=await read.frame(t,0)
       assert(x.data[0].bytes.length>1024)
    }
    controller.abort()
    await assert.rejects(read.samples(items))
    console.log('画屏 · 27 组横竖方屏布局、透明与方向、延时和循环、顺序与跳转',checks.length,'处，图片、4K、VFR、外部授权与中断通过')
 }finally{read.close();endPlates()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
