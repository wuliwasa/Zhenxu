
import path from 'node:path'
import assert from 'node:assert/strict'
import {setup,base} from './util'
import {type Key,type Clip,project,active,mainTrack,makeClip,newKey,atKey,track} from '../core/model'
import {validate,apply,sliceClip,rescale} from '../core/edit'
import {moveInView,presetPath,rigFrame,bakeRig} from '../core/rig'
import {idle,newMod,join,center,controlledKey,localXY,validBindings,position,modNames,motionPreset} from '../core/control'
import {probe,inputArgs} from '../desktop/media'
import {imageEngine} from '../desktop/pictures'
import {ff} from '../desktop/system'
import {frame,render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {planEdit,parseGoal} from '../agent/cutter'
async function main(){
 setup()
 const w=640,h=360,fps=30
 const file=path.join(base,'控制层色块.png')
 await imageEngine()({create:{width:150,height:150,channels:4,background:'#f52235ff'}}).png().toFile(file)
 const a=await probe(file),p=project('多层控制',w,h,fps),s=active(p)
 p.media=[a]
 const c=makeClip(a,0,fps,{len:72,x:.34,y:.49,scale:.14})
 c.keys=[{...newKey(c,0),ease:[.22,.96]},{...newKey(c,63),x:.41,y:.46}]
 const q=idle(72)
 q.poses=[{...center(),rotation:-10},{...center(36),rotation:83,y:-.014,x:.04,scale:.92},{...center(71),rotation:165,scale:1.12}]
 q.curved=true
 const q2=idle(21,'外层')
 q2.repeat='ping'
 q2.motion={...newMod('noise',fps),x:.013,y:.01}
 c.bindings=[join(c,q,0),join(c,q2,0)]
 const title=makeClip(undefined,0,fps,{len:72,text:'◆',x:.695,y:.48})
 title.style!.fill='#44fdee'
 title.style!.size=.082;title.style!.stroke=0;title.style!.box=0
 title.bindings=[join(title,q,0),join(title,q2,0)]
 mainTrack(s,'video').clips.push(c);mainTrack(s,'text').clips.push(title)
 validate(p)
 const edit=await planEdit(p,parseGoal({mode:'auto',prompt:'当前图层一起用控制层，围绕画面中心顺时针旋转 32 度，轻微呼吸，周期 1.2 秒。',ids:[]},s))
 const changed=edit.s.tracks.flatMap(t=>t.clips)
 assert(changed.length===2&&changed.every(x=>x.bindings?.length===3&&x.bindings[2].control.motion?.period===36&&x.bindings[2].control.poses.at(-1)?.rotation===32))
 console.log(edit.notes)
 const right=sliceClip(c,23,70,fps)
 const slow=structuredClone(right);rescale(slow,2)
 const error=(a:Key,b:Key)=>Math.max(...(['x','y','scale','rotation','opacity'] as const).map(k=>Math.abs(a[k]-b[k])))
 const withCamera={...c,rig:{distance:.23,path:presetPath(72,6),enlarge:1,rate:1,offset:0,soft:0}}
 const bake=bakeRig(s,withCamera,a)
 let max=0
 for(let i=0;i<47;i++){
   const raw=controlledKey(s,c,23+i)
   assert(error(raw,controlledKey(s,right,i))<1e-6)
   assert(error(raw,controlledKey(s,slow,i*2))<1e-6)
   const pos=localXY(s,c,23+i,raw.x,raw.y)
   const local=atKey(c,23+i)
   assert(Math.hypot(pos.x-local.x,pos.y-local.y)<1e-7)
   const point=rigFrame(s,withCamera,a,i).k
   max=Math.max(max,Math.abs(atKey(bake,i).x-point.x)*w)
   const adjusted=moveInView(s,withCamera,a,i,point.x+.03,point.y-.05)
   const moved=rigFrame(s,{...withCamera,...atKey(c,i),...adjusted,keys:[]},a,i).k
   assert(Math.hypot(moved.x-point.x-.03,moved.y-point.y+.05)<1e-5)
 }
 console.log('切开与变速、嵌套控制层、相机逆变换通过，投影偏差',max)
 assert(max<.5)
 for(const mode of Object.keys(modNames) as Array<keyof typeof modNames>)for(let i=0;i<8;i++){
   const controller={...motionPreset(idle(110),i,fps),motion:newMod(mode,fps)}
   assert(validBindings([join(c,controller,0)]))
   assert(Number.isFinite(position(controller,71).scale))
 }
 assert(!validBindings([join(c,q,0),join(c,q,0)]))
 assert(!validBindings([join(c,{...q,px:NaN},0)]))
 const result=await render(p,{format:'mov',codec:'prores4444',quality:'master',subs:true,alpha:true,qc:true},base,new Job('test','控制层',()=>{}))
 const {stdout}=await ff([...inputArgs(result.file),'-an','-pix_fmt','rgba','-f','rawvideo','pipe:1'],{max:120*1024**2})
 const pos=(f:number,fg:boolean)=>{
   let count=0,x=0,y=0
   for(let i=0;i<w*h;i++){
     const off=(f*w*h+i)*4
     if(stdout[off+3]<120||stdout[off+(fg?0:1)]<165||stdout[off+(fg?1:0)]>142)continue
     x+=i%w;y+=Math.floor(i/w);count++
   }
   if(!count)throw Error('图层缺失 '+f+' '+fg)
   const k=controlledKey(s,fg?c:title,f)
   return Math.hypot(x/count+.5-k.x*w,y/count+.5-k.y*h)
 }
 const maxError=(fg:boolean)=>Math.max(...Array.from({length:72},(_,f)=>pos(f,fg)))
 const image=maxError(true),text=maxError(false)
 console.log('整片最大质心误差',image,text)
 assert(image<2.6&&text<7)
}
main().catch(e=>{console.error(e);process.exitCode=1})
