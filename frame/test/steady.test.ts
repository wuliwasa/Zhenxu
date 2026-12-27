import path from 'node:path'
import {promises as fs} from 'node:fs'
import {base,setup,sample} from './util'
import assert from 'node:assert/strict'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {frame,render} from '../desktop/render'
import {probe} from '../desktop/media'
import {Job} from '../desktop/jobs'
import {planEdit,parseGoal} from '../agent/cutter'
import {traceCamera,previous} from '../desktop/steady'
import {motionMap,corners,imageMatrix,validTrack,steadyDefault,validSteady} from '../core/steady'
import {apply,validate,sliceClip} from '../core/edit'
import {makeClip,mainTrack,project,active,uid} from '../core/model'
import {createCanvas} from '@napi-rs/canvas'
const w=640,h=360,n=96
const clipFile=path.join(base,'手持防抖验收.mp4')
const job=new Job('test','回归',()=>{})
async function pattern(dir:string){
 const stream=await fs.open(path.join(dir,'test.raw'),'w')
 const layer=createCanvas(896,576),ctx=layer.getContext('2d')
 let x=368293
 const rand=()=>((x=Math.imul(1664525,x)+1013904223|0)>>>0)/4294967296
 const dst=createCanvas(w,h),g=dst.getContext('2d')
 try{
 for(let i=0;i<n;i++){
   if(i===0||i===64){
     ctx.fillStyle=i?'#878787':'#494949';ctx.fillRect(0,0,896,576)
     for(let j=0;j<1500;j++){
       const k=40+Math.floor(rand()*150)
       ctx.fillStyle=`rgb(${k},${k},${k})`
       ctx.fillRect(rand()*896,rand()*576,6+rand()*25,6+rand()*30)
     }
     ctx.fillStyle='#fff';ctx.fillRect(434,274,28,28)
     ctx.fillStyle='#eee';ctx.fillRect(170,110,145,2)
   }
   const a=8*Math.sin(i*1.2),b=7*Math.sin(i*2.1)
   g.save()
   g.translate(300+(i<64?i*.55:0)+a,170+b);g.rotate(Math.sin(i*.72)*.019)
   const sc=1+Math.sin(i*.95)*.011;g.scale(sc,sc)
   g.drawImage(layer,-448,-288)
   g.restore()
   g.fillStyle='#398f8d';g.fillRect((i*6)%w,220,105,63)
   await stream.write(dst.data())
 }
 }finally{await stream.close()}
 await ff(['-f','rawvideo','-pixel_format','rgba','-framerate','30','-s',w+'x'+h,'-i',path.join(dir,'test.raw'),'-vcodec','libx264','-crf','14','-threads','4','-pix_fmt','yuv420p',clipFile])
}
const measure=(raw:Buffer,n:number)=>{
 const xy:number[][]=[],edges:number[]=[]
 for(let i=0;i<n;i++){
   let sx=0,sy=0,k=0,edge=255
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const v=raw[(i*h+y)*w+x]
     if(x<2||x>w-3||y<2||y>h-3)edge=Math.min(edge,v)
     if(x<180||x>430||y<80||y>260||v<245)continue
     sx+=x+.5;sy+=y+.5;k++
   }
   assert(k>450,'定位方块丢失 '+i+' 面积 '+k)
   edges.push(edge)
   xy.push([sx/k,sy/k])
 }
 const rms=(a:number,b:number)=>Math.sqrt(xy.slice(a+1,b).reduce((sum,p,i)=>sum+(p[0]-xy[a+i][0])**2+(p[1]-xy[a+i][1])**2,0)/(b-a-1))
 return {xy,edge:Math.min(...edges),pan:xy[58][0]-xy[4][0],rms:rms(4,59),second:rms(67,92)}
}
async function test(){
 setup()
 const tmp=await makeTemp()
 try{
   await pattern(tmp)
   const a=await probe(clipFile)
   const p=project('手持稳像',w,h,30),s=active(p)
   p.media=[a]
   const c=makeClip(a,0,30);mainTrack(s,'video').clips=[c]
   const raw=async(file:string)=>(await ff(['-i',file,'-threads','2','-pix_fmt','gray','-f','rawvideo','pipe:1'],{max:64*1024**2})).stdout
   const prev=measure(await raw(clipFile),n)
   const at=performance.now()
   const {key,path:q}=await traceCamera(a,c,30,false,job)
   assert(validTrack(q,a.sample))
   assert.deepEqual(await previous(a,key),q)
   console.log('分析 ms',Math.round(performance.now()-at),'首帧运动',q.rows.slice(0,3))
   c.steady={...steadyDefault,amount:1,path:q}
   validate(p)
   const {breaks,weaks,peak,reduced,maps}=motionMap(c.steady)
   console.log({breaks,weaks,peak,reduced})
   assert.deepEqual(breaks,[64]);assert(peak<=1.17&&peak>1.02)
   for(const m of maps)assert(corners(m).every(x=>x>=-1e-7&&x<=1.000001))
   assert(!validSteady({...c.steady,zoom:8},a))
   const next=sliceClip(c,31,87,30)
   for(let f=0;f<next.len;f++)for(let k=0;k<6;k++)assert(Math.abs(imageMatrix(next,f,30)[k]-imageMatrix(c,31+f,30)[k])<1e-7)
   const movie=await render(p,{format:'mov',codec:'prores',subs:false,quality:'high',qc:true,name:uid()},tmp,job)
   const after=measure(await raw(movie.file),n)
   console.log('稳定前后平均帧间距离',prev.rms,after.rms,'第二镜',prev.second,after.second,'平移量',prev.pan,after.pan,'最暗边缘',after.edge,'中段位置',after.xy.slice(12,17))
   assert(after.rms<.95&&after.second<1.45&&after.edge>10)
   assert(after.pan>24&&after.pan<44)
   await fs.writeFile(path.join(base,'防抖导出位置.json'),JSON.stringify(after.xy))
   for(const f of [7,21,65]){
     const file=path.join(tmp,'check.png')
     await fs.writeFile(file,await frame(p,f,0,undefined,s,true))
     const still=measureOne(await raw(file))
     assert(Math.hypot(still[0]-after.xy[f][0],still[1]-after.xy[f][1])<.22)
   }
   const short={...c.steady,zoom:1.03,mode:'fixed' as const},info=motionMap(short)
   assert(info.reduced>0&&info.peak<=1.03001)
   for(const m of info.maps)assert(corners(m).every(x=>x>=-1e-7&&x<=1.000001))
   const off=apply(p,[{op:'set',id:c.id,patch:{steady:undefined}}]).p
   assert(!mainTrack(active(off),'video').clips[0].steady)
   const spec=parseGoal({prompt:'第一个镜头防抖，强度100%，最多放大16%，保持原声',mode:'auto',selected:[c.id],ids:[]},s)
   assert.equal(spec.mode,'edit')
   const res=await planEdit(off,spec)
   console.log(res.notes)
   const d=mainTrack(res.s,'video').clips[0]
   assert(d.steady?.amount===1&&d.steady.zoom===1.16)
   assert.equal(d.scale,1)
   assert.equal(d.db,c.db)
   assert.deepEqual(d.steady.path,q)
   const rm=await planEdit(p,parseGoal({prompt:'选中片段取消防抖',mode:'auto',selected:[c.id],ids:[]},s))
   assert(!mainTrack(rm.s,'video').clips[0].steady)
   assert.equal(c.steady.amount,1)
   // Premeasured repeating motion isolates the perspective table from tracking.
   const series=path.join(tmp,'循环.mp4')
   await ff(['-stream_loop','5','-i',clipFile,'-c','copy',series])
   const a2=await probe(series),multi=project('长表',w,h,30),seq=active(multi)
   multi.media=[a2]
   const seg=makeClip(a2,0,30),path2={...q,hash:a2.sample||a2.hash,rows:Array.from({length:6},()=>q.rows.map((row,i)=>i?row:[0,0,0,0,1,1] as typeof row)).flat()}
   seg.len=564;seg.steady={...c.steady,path:path2}
   mainTrack(seq,'video').clips=[seg]
   const result=await render(multi,{format:'mov',codec:'prores',subs:false,quality:'high',qc:true,name:uid()},tmp,job)
   const frames=[0,89,173,250,324,409,476,477,478,479,480,481,482,483,518,562,563]
   const bytes=(await ff(['-i',result.file,'-vf',"select='"+frames.map(n=>'eq(n,'+n+')').join('+')+"'","-fps_mode","passthrough",'-threads','2','-pix_fmt','gray','-f','rawvideo','pipe:1'],{max:64*1024**2})).stdout
   assert.equal(bytes.length,w*h*frames.length)
   const errors=frames.map((f,i)=>{
     const ref=after.xy[f%96],xy=measureOne(bytes.subarray(w*h*i,w*h*(i+1)))
     return Math.hypot(xy[0]-ref[0],xy[1]-ref[1])
   })
   console.log('长镜头与 480 帧边界',errors)
   assert(errors.every(d=>d<.4))
 }finally{await discardTemp(tmp)}
}
function measureOne(raw:Buffer){
 let x0=0,y0=0,n=0
 for(let y=80;y<260;y++)for(let x=180;x<430;x++)if(raw[y*w+x]>=245){x0+=x+.5;y0+=y+.5;n++}
 return [x0/n,y0/n]
}
test().catch(e=>{console.error(e);process.exitCode=1})
