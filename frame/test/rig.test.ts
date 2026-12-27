import {setup,base} from './util'
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {project,makeClip,active,mainTrack,uid,atKey,dimensions,newKey} from '../core/model'
import {quadAt,flat,validPins,homography,projectPoint,type Pin} from '../core/pin'
import {sliceClip,validate,rescale,apply} from '../core/edit'
import {type LayerRig,bakeRig,center,poseAt,validRig,rigFrame,moveInView,presetPath,moves} from '../core/rig'
import {planEdit,parseGoal} from '../agent/cutter'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
async function test(){
 setup()
 const p=project('分层运镜',640,360,30),s=active(p)
 const tmp=await makeTemp()
 const qa=path.join(base,'运镜样本')
 await f.mkdir(qa,{recursive:true})
 try{
   const video=s.tracks.filter(t=>t.type==='video')
   const files=[path.join(qa,'前景.png'),path.join(qa,'远景.png')]
   for(const [i,file] of files.entries())await ff(['-f','lavfi','-i','color='+(i?'#007bff':'#ff4420')+':s=128x128','-frames:v','1','-threads','1',file])
   const a=await probe(files[0]),b=await probe(files[1]);p.media.push(a,b)
   const path0=presetPath(78,2)
   const rig:LayerRig={path:path0,rate:1,offset:0,distance:-.32,enlarge:1,soft:0}
   const c=makeClip(a,0,30,{len:78,y:.28,scale:.26,rig})
   const h=makeClip(b,0,30,{len:78,y:.72,scale:.26,rig:{...rig,distance:1.22}})
   video[0].clips=[c];video[1].clips=[h];validate(p)
   const one=await planEdit(p,parseGoal({mode:'auto',ids:[],prompt:'前后景用分层运镜绕主体右移，远景虚焦 5，滚转 3 度。'},s))
   const two=one.s.tracks.flatMap(t=>t.clips)
   assert(two.every(x=>x.rig?.path.link===two[0].rig?.path.link));assert.equal(two[1].rig?.soft,5)
   assert.equal(two[0].rig!.path.poses.at(-1)!.roll,3)
   const plain=await planEdit(p,parseGoal({mode:'auto',ids:[],prompt:'移除分层运镜'},s))
   assert(plain.s.tracks.flatMap(t=>t.clips).every(c=>!c.rig))
   console.log('联动镜头指令',one.notes,plain.notes)
   const out=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true},tmp,new Job('export','测试',()=>{}))
   const rgb=async(file:string)=>(await ff([...inputArgs(file),'-pix_fmt','rgb24','-an','-threads','1','-f','rawvideo','pipe:1'],{max:108*1024**2})).stdout
   const rendered=await rgb(out.file)
   const points=(bytes:Buffer,i:number)=>{
      const n=[0,0],x=[0,0],y=[0,0]
      let start=i*640*360*3
      for(let py=0;py<360;py++)for(let px=0;px<640;px++){
         const k=start+(py*640+px)*3
         const z=bytes[k]>160?0:bytes[k+2]>172?1:-1
         if(z<0)continue
         n[z]++;x[z]+=px;y[z]+=py
      }
      return n.map((v,i)=>[x[i]/v+.5,y[i]/v+.5,v])
   }
   let dx=0,dy=0
   const track=[[],[]] as number[][]
   for(let f=0;f<78;f++){
      const result=points(rendered,f)
      for(const [i,clip] of [c,h].entries()){
        const {k}=rigFrame(s,clip,p.media[i],f)
        dx=Math.max(dx,Math.abs(result[i][0]-640*k.x));dy=Math.max(dy,Math.abs(result[i][1]-360*k.y))
        track[i].push(result[i][0])
      }
   }
   const distance=track.map(k=>k[0]-k.at(-1)!)
   console.log('前后景像素位移',distance,'最大渲染偏差',dx,dy)
   assert(distance[0]>distance[1]*2.8&&distance[1]>40)
   assert(dx<2.5&&dy<2.5)
   const poses=[{...center(),pitch:4,yaw:-4,roll:0,z:.1},{...center(40),roll:15,x:.042,y:-.045,pitch:-5,yaw:3,z:.24},{...center(77),roll:7,x:.1,yaw:-4,z:.14}]
   c.rig={...rig,path:{...path0,poses}}
   c.pins=[{f:0,q:[.12,.09,.9,0,.89,.94,.07,.87]},{f:77,q:flat()}]
   c.keys=[newKey(c,0),{...newKey(c,77),scale:.32,rotation:20}]
   h.hidden=true
   const cut=sliceClip(c,15,68,s.fps),slow=structuredClone(cut);rescale(slow,2)
   const baked=bakeRig(s,c,a)
   assert(baked.pins&&validPins(baked.pins,c.len))
   const compare=(a:number[],b:number[])=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
   let error=0
   for(let f=0;f<cut.len;f++){
      const frame=rigFrame(s,c,a,f+15),y=rigFrame(s,cut,a,f),z=rigFrame(s,slow,a,f*2)
      const dx=frame.k.x+.14,dy=frame.k.y-.027,drag=moveInView(s,c,a,f+15,dx,dy)
      const moved=rigFrame(s,{...c,...atKey(c,f+15),...drag,keys:[]},a,f+15)
      assert(Math.abs(moved.k.x-dx)+Math.abs(moved.k.y-dy)<1e-5)
      assert(compare(frame.q!,y.q!)<.00001)
      assert(compare(frame.q!,z.q!)<.00001)
      const k=atKey(baked,f+15),q=quadAt(baked.pins,f+15)
      error=Math.max(error,compare(q,frame.q!)*k.scale*360,Math.abs(k.x-frame.k.x)*640,Math.abs(k.scale-frame.k.scale)*360)
   }
   console.log('透视摄像机',baked.keys.length,'关键帧，几何误差',error);assert(error<.83)
   for(const [index] of moves.entries())assert(validRig({...rig,path:presetPath(150,index)}))
   const bake=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true,name:'空间运镜'},tmp,new Job('export','透视',()=>{}))
   const raws=await rgb(bake.file)
   const png=path.join(tmp,'目标.png')
   let e=0
   for(const i of [0,1,16,38,40,55,66,77]){
     await f.writeFile(png,await frame(p,i,0,undefined,s,true))
     const still=points(await rgb(png),0)[0],video=points(raws,i)[0]
     e=Math.max(e,compare(still.slice(0,2),video.slice(0,2)))
   }
   console.log('单帧与整片最大质心偏差',e)
   assert(e<3)
   assert.throws(()=>apply(p,[{op:'set',id:c.id,patch:{rig:{...rig,distance:-2}}}]))
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
