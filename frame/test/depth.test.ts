
import {setup,base} from './util'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {project,mainTrack,makeClip,newKey,active,type Clip,type OutputSettings} from '../core/model'
import {greenKey,flat} from '../core/looks'
import {graph} from '../desktop/graph'
import {makeTemp,discardTemp,ff,cfg} from '../desktop/system'
import {probe,inputArgs} from '../desktop/media'
import {render} from '../desktop/render'
import {inspect} from '../desktop/inspect'
import {sampleSignal,releaseSignal} from '../desktop/signal'
import {position} from '../core/review'
import {plainRegions,defaultArea} from '../core/regions'
import {Job} from '../desktop/jobs'

async function test(){
 setup()
 const dir=await makeTemp(),w=1024,h=192,fps=24,len=6
 try{
 const file=path.join(dir,'阶梯 FFV1.mkv')
 await ff(['-f','lavfi','-i',`color=s=${w}x${h}:r=${fps},format=yuv444p10le,geq=lum='64+min(X,876)':cb=512:cr=512`,'-frames:v',String(len),'-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','ffv1',file])
 const a=await probe(file)
 assert.equal(a.pixelFormat,'yuv444p10le')
 const p=project('10 位呈现',w,h,fps),s=active(p),v=mainTrack(s,'video'),overlay=s.tracks[1],tx=mainTrack(s,'text')
 p.media=[a]
 const frame=(opt:Partial<Clip>={})=>makeClip(a,0,fps,{len,...opt})
 const exec=async(name:string,c:Clip,alpha=false,min=440)=>{
  v.clips=[c]
  const args=await graph({p,seq:s,w,h,video:true,audio:false,deep:true,alpha,subs:true},0,len,dir,name)
  const rows:string[]=[]
  const {stdout}=await ff(['-v','verbose',...args,'-fps_mode','passthrough','-c:v','rawvideo','-pix_fmt',alpha?'yuva444p10le':'yuv444p10le','-threads','1','-f','rawvideo','pipe:1'],{cwd:dir,max:64e6,errLine:row=>{if(row.includes('fmt:'))rows.push(row)}}).catch(async e=>{
    console.error(await fs.readFile(path.join(dir,name+'.ffgraph'),'utf8'))
    throw e
  })
  if(process.env.ZX_DEPTH_LOG)await fs.writeFile(path.join(base,'depth-'+name+'.txt'),[await fs.readFile(path.join(dir,name+'.ffgraph'),'utf8'),...rows].join('\n'))
  const size=(alpha?4:3)*w*h
  assert.equal(stdout.length,len*size*2)
  const pixels=new Uint16Array(stdout.buffer,stdout.byteOffset,stdout.length/2)
  const read=(x:number,at=3,y=96,ch=0)=>pixels[at*size+ch*w*h+w*y+x]
  const row=Array.from({length:877},(_,x)=>read(x))
  const unique=new Set(row).size
  const narrow=rows.filter(row=>/fmt:(?:yuva?\d+p|gbrap?|gray|rgb24|rgba) /.test(row)&&!/fmt:rgba .*->.*fmt:yuva?444p10le/.test(row))
  console.log(name,unique,'levels',read(0),read(512),read(876),alpha?[read(0,3,0,3),read(512,3,96,3),read(512,0,96,3),read(512,5,96,3)]:'','8位转换',narrow.length)
  assert(unique>=min,name+' 降低了色阶 '+unique)
  return {read,row,unique,narrow}
 }
 const plain=await exec('plain',frame())
 assert(plain.row.every((v,x)=>v===64+x))
 const trans=await exec('trans',frame(),true)
 assert.equal(trans.read(0,0,0,3),1023)
 const half=await exec('opacity',frame({opacity:.5}),true)
 assert(Math.abs(half.read(40,0,60,3)-512)<3)
 const m={shape:'rect' as const,x:.5,y:.5,w:.92,h:.8,feather:.01,inverse:false}
 const clip=frame({mask:m,opacity:.8})
 clip.keys=[{...newKey(clip,0),opacity:.25},{...newKey(clip,5),opacity:1}]
 const ramp=await exec('mask',clip,true)
 assert(Math.abs(ramp.read(512,0,96,3)-256)<=2)
 assert(ramp.read(512,5,96,3)>1020)
 assert(ramp.read(0,3,12,3)===0)
 await exec('polygon',frame({mask:{...m,shape:'poly',points:[[0,0],[1,0],[1,1],[0,1]]}}),true)
 await exec('grade',frame({grade:{...flat,exposure:-.25}}))
 await exec('rotate',frame({rotation:.5}))
 const deepPin=await exec('pin10',frame({pins:[{f:0,q:[.01,.06,.98,.05,.995,.96,.012,.98]}]}),true,810)
 assert.equal(deepPin.narrow.length,0,'四角图层退回到 8 位')
 assert(deepPin.read(0,3,0,3)===0&&deepPin.read(512,3,96,3)>1019)
 const pinMove=[{f:0,q:[0,0,1,0,1,1,0,1]},{f:5,q:[.125,0,1,0,1,1,.125,1]}]
 const translated=await exec('pin10path',frame({pins:pinMove}),true,705)
 for(let i=0;i<len;i++){
   assert(Math.abs(translated.read(512,i)-(64+Math.round((512.5-w*.025*i)/(1-.025*i)-.5)))<3)
   assert.equal(translated.read(16,i,96,3),i?0:1023)
 }
 const pinSweep=await exec('pin10blur',frame({pins:pinMove,shutter:{angle:170,samples:3,bias:0}}),true,520)
 assert(Math.abs(pinSweep.read(500,2)-translated.read(500,2))<=4)
 const depthSteady=await exec('steady10',frame({steady:{mode:'xy',amount:1,radius:.25,zoom:1.1,path:{hash:a.sample!,first:0,rate:fps,aspect:w/h,rows:Array.from({length:6},(_,i)=>[i%2?.012:0,0,0,0,1,0])}}}),true,805)
 assert.equal(depthSteady.narrow.length,0,'防抖图层退回到 8 位')
 assert(Math.abs(depthSteady.read(400,1)-depthSteady.read(400,2))>=8)
 await exec('blur',frame({blur:1.2}))
 await exec('wipe',frame({fadeIn:3,inFx:'wipe'}),true)
 await exec('fade',frame({fadeIn:3,inFx:'fade'}),true)
 tx.clips=[makeClip(undefined,0,24,{text:'高位深字幕',len,caption:true})]
 await exec('subs',frame())
 await exec('subsA',frame(),true)
 tx.clips=[]
 for(const kind of ['frost','vignette','sharpen','scan','glow','emboss','fringe','grain','lens','mirror','cover','negative'] as const){
    await exec(kind,frame({effects:[{kind,amount:.15}]}),false,kind==='grain'?250:365)
 }
 await exec('key',frame({keyer:{...greenKey,enabled:true}}),true)
 await exec('dynamic',frame({effects:[{kind:'cover',amount:.35,keys:[{f:0,v:0},{f:5,v:.84}]}]}))
 for(const alpha of [false,true]){
   overlay.clips=[frame({opacity:.2,blend:'screen'})]
   await exec('blend'+alpha,frame(),alpha)
   overlay.clips=[]
 }
 await exec('ramp2',frame({fadeIn:2,fadeOut:2,keys:[{...newKey(clip,0),scale:.97},{...newKey(clip,5),scale:1.02}]}))
 await exec('shutter',frame({shutter:{angle:120,samples:3,bias:0},keys:[{...newKey(clip,0),x:.49},{...newKey(clip,5),x:.51}]}),true)
 await exec('region',frame({effects:[{kind:'negative',amount:1,regions:{...plainRegions(),areas:[defaultArea(len)]}}]}))
 overlay.hidden=true
 overlay.clips=[frame({opacity:.72})]
 for(const mode of ['alpha','luma','lumaInv','alphaInv'] as const){
   v.matte={source:overlay.id,mode}
   const values=await exec('matte'+mode,frame(),true)
   const op=mode==='alpha'?.72:mode==='luma'?.72*512/876:mode==='lumaInv'?1-.72*512/876:.28
   assert(Math.abs(values.read(512,0,96,3)/1023-op)<.012,mode)
 }
 v.matte=undefined
 overlay.hidden=false
 overlay.clips=[frame({opacity:.5,brightness:.6})]
 const both=await exec('double',frame({opacity:.5}),true)
 assert(Math.abs(both.read(512,0,96,3)-767)<4)
 const expected=64+512*(1/3+.6*2/3)
 assert(Math.abs(both.read(512)-expected)<5,'双层颜色 '+both.read(512)+' / '+expected)
 overlay.clips=[]
 v.clips=[frame()]
 console.log('灰阶、调色与透明像素通过')
 const options:OutputSettings={format:'mp4',codec:'hevc',quality:'master',qc:true,subs:true,deep:true}
 const run=async(name:string,opt:Partial<OutputSettings>={},hw=true)=>{
    cfg.hardware=hw
    const result=await render(p,{...options,...opt,name},dir,new Job('render',name,()=>{}),undefined,1)
    const file=await probe(result.file)
    const {stdout}=await ff([...inputArgs(result.file),'-frames:v','1','-pix_fmt','gray16le','-threads','1','-f','rawvideo','pipe:1'])
    const row=Array.from({length:877},(_,x)=>stdout.readUInt16LE(2*(w*96+x)))
    const count=new Set(row).size
    console.log(name,result.report.encoder,file.pixelFormat,'写出重读',count,'级',result.report.checks.find(x=>/高位深复检|PNG 通道/.test(x)))
    assert(result.report.checks.some(x=>/高位深复检|PNG 通道/.test(x)))
    if(opt.alpha)assert(file.alpha)
    assert(count>(opt.format==='mp4'||!opt.format?255:650))
 }
 await run('HEVC10')
 await run('CPU10',{},false)
 await run('ProRes422',{format:'mov',codec:'prores'})
 await run('ProRes4444',{format:'mov',codec:'prores4444',alpha:true})
 await run('PNG16',{format:'png',codec:'auto'})
 await run('Alpha16',{format:'frames',codec:'auto',alpha:true})
 v.clips=[frame({len:3}),frame({start:3,len:3})]
 await run('分段HEVC')
 const projects={require:()=>p,p,version:async()=>p}
 const r=await inspect(projects as any,{at:0,short:2160,review:{original:a.id,previous:a.id,meter:5}})
 assert(r.token&&r.current&&r.old&&r.source&&!r.missing)
 const req={token:r.token,at:position(512,96,w,h),diameter:5}
 const read=sampleSignal(p,req)
 for(const row of read.rows){
   assert(row)
   assert.deepEqual(row.code,[576,512,512])
   assert.equal(row.min,574);assert.equal(row.max,578);assert.equal(row.n,25)
   assert.equal(row.line[64],576);assert.equal(row.line[74],586)
   assert.equal(row.deviation,Math.sqrt(2))
 }
 assert.equal(read.peakDiff,0)
 assert.equal(sampleSignal(p,{...req,at:[0,0]}).rows[0]?.n,9)
 assert.throws(()=>sampleSignal(p,{...req,at:[-1,2]}))
 assert.throws(()=>sampleSignal(p,{...req,token:'expired'}))
 releaseSignal(req.token)
 assert.throws(()=>sampleSignal(p,req))
 console.log('监视器三栏 10 位原始取样与 5 × 5 灰阶统计通过')

 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
