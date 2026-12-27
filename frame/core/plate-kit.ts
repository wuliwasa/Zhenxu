import type {World,Thing,NodeKey,CameraKey} from './world'
import {key3d} from './world'
import {pose3d,camera3d,startWorld,newThing} from './world-kit'
import {plateReady,type Plate} from './plates'
import {assert,clamp,type Asset} from './model'

export const galleries=['影像浮屏','弧幕环绕','三维相册','多屏画廊','影像球体','立方映像','明暗浮雕','纵深穿梭','平行视差'] as const
export function makePlate(a:Asset,d:World,at=0):Thing{
 assert(plateReady(a),'请先选择可用的照片、透明图层或视频')
 const q=newThing('plane',d.frames,1)
 q.name=a.name.slice(0,60)||'影像'
 const size=Math.min(900/a.h,(960*d.w/d.h)/a.w)
 q.w=clamp(a.w*size,1,18000);q.h=clamp(a.h*size,1,18000);q.d=clamp(Math.min(q.w,q.h),1,18000)
 q.material={front:'#ffffff',edge:'#ffffff',glow:0,clear:0,metal:0,rough:.76,wire:false}
 q.cast=false;q.receive=false
 q.plate={source:a.id,start:a.kind==='video'?clamp(at,0,Math.max(0,a.duration-.00001)):0,speed:1,play:'hold',shape:'sheet',fit:'contain',bend:0,relief:0,lit:false,double:true,alpha:0,anchorX:.5,anchorY:.5,flip:false,quality:1920}
 return q
}
export function swapPlate(n:Thing,a:Asset){
 assert(plateReady(a)&&n.plate&&!n.locked,'请选择未锁定的画屏和可用素材')
 return {...n,name:a.name.slice(0,60)||'影像',plate:{...n.plate,source:a.id,start:0}}
}
export function reshape(q:Thing,shape:Plate['shape']){
 const p=q.plate!
 let w=q.w,h=q.h,d=q.d
 if(shape!=='sheet'){
    const n=clamp(Math.min(w,h,d),1,18000)
    w=h=d=n
 }
 return {w,h,d,plate:{...p,shape,fit:shape==='sheet'?'contain':shape==='sphere'?'stretch':'crop'} as Plate}
}
export const gridMode=(index:number)=>[2,3,7,8].includes(index)
export function gallery(d:World,input:Asset[],index:number){
 assert(Number.isInteger(index)&&index>=0&&index<galleries.length&&input.length>0,'请为三维影像指定素材与排版')
 const rows=input.slice(0,gridMode(index)?8:1)
 const {frames:n}=d
 const last=n-1,span=1080*d.w/d.h
 const scene:World={...d,name:galleries[index],nodes:[],camera:[camera3d()],transparent:true}
 const move=(item:Thing,a:Partial<NodeKey>,b:Partial<NodeKey>)=>{item.keys=n<2?[pose3d(0,a)]:[pose3d(0,a),pose3d(last,b)]}
 const travel=(a:Partial<CameraKey>,b:Partial<CameraKey>)=>{scene.camera=n<2?[camera3d(0,a)]:[camera3d(0,a),camera3d(last,b)]}
 const cols=clamp(Math.round(Math.sqrt(rows.length*d.w/d.h*.86)),1,rows.length)
 const totalRows=Math.ceil(rows.length/cols)
 const gap=Math.min(48,span*.026),len=rows.length
 if(index===1)travel({yaw:-14,pitch:-3,distance:1950},{yaw:13,pitch:4,distance:1790})
 if(index===3)travel({yaw:7,pitch:4,distance:2190},{yaw:-4,pitch:-2,distance:1920})
 if(index===6)travel({yaw:-22,pitch:10},{yaw:18,pitch:-9})
 if(index===8)travel({x:-span*.028,y:-20,yaw:6,distance:1900},{x:span*.028,y:20,yaw:-6,distance:1580})
 if(index===7)travel({z:180},{z:-Math.max(0,len-1)*850,distance:1610})
 for(const [i,a] of rows.entries()){
    const q=makePlate(a,scene)
    const p=q.plate!
    if(len>=3)p.quality=len>=6?720:1280
    const sign=i%2?1:-1
    switch(index){
     case 0:
       move(q,{ry:-15,rx:4,rz:1.7,z:-140},{ry:7,rx:-4,rz:-1,z:30})
       break
     case 1:
       p.bend=75
       move(q,{y:18},{y:-16})
       break
     case 2:{
       const stage=i/len,part=1/len
       const t=(x:number)=>Math.round((stage+x*part)*n)
       const enter=t(0),leave=clamp(t(1)-1,enter,last),ramp=Math.floor((leave-enter)*.24)
       assert(enter<=last,'帧数太少，无法逐张展示所选素材')
       q.first=enter;q.last=leave
       const k=pose3d(enter,{x:sign*span*.06,ry:-sign*24,rx:3,scale:.78,z:-180})
       q.keys=[k]
       if(ramp)q.keys=key3d(q.keys,pose3d(enter+ramp,{ry:-sign*8,scale:.95}))
       if(leave>enter)q.keys=key3d(q.keys,pose3d(leave,{ry:sign*4,scale:1.05,z:24}))
       break
     }
     case 3:{
       const row=Math.floor(i/cols),col=i%cols
       const x=(col-(Math.min(cols,rows.length-row*cols)-1)*.5)*span/cols
       const y=((totalRows-1)*.5-row)*1080/totalRows
       q.h=Math.max(5,1080/totalRows-gap);q.w=Math.max(5,span/cols-gap)
       p.fit='crop'
       const turn=-x/span*21
       move(q,{x,y,z:i%3*-26,ry:turn,scale:.91},{x,y,z:(i%3-1)*24,ry:turn,scale:1})
       break
     }
     case 4:case 5:{
       Object.assign(q,reshape(q,index===4?'sphere':'box'))
       q.w=q.h=q.d=Math.min(span,1080)*(index===4?.72:.50)
       q.plate!.lit=true;q.cast=true;q.receive=true
       q.material.rough=.48;q.material.glow=.13
       move(q,{rx:-7,ry:-20,rz:4},{rx:12,ry:index===4?270:145,rz:-8})
       break
     }
     case 6:
       p.relief=180;p.lit=true;q.cast=true;q.receive=true
       q.material.glow=.15
       break
     case 7:{
       const x=sign*span*.12,z=-i*850
       q.w*=.68;q.h*=.68
       move(q,{x,y:0,z,ry:-sign*13},{x,y:-24,z,ry:-sign*9})
       if(i<len-1){
          const off=Math.round((i+1.16)*last/Math.max(1,len-1))
          const fade=clamp(off,1,last)
          if(off<=last&&fade>1){
             q.keys=key3d(q.keys,pose3d(Math.max(1,fade-Math.max(2,Math.round(.18*last/len))),{x,y:-16,z,ry:-sign*14}))
             q.keys=key3d(q.keys,pose3d(fade,{x:sign*span*.77,y:-18,z,ry:-sign*21,opacity:0}))
             q.last=fade
          }
       }
       break
     }
     case 8:{
       p.fit='crop';q.w=span*1.36;q.h=1468.8
       const z=len===1?0:-360+i*660/(len-1)
       const scale=1-z/1800
       q.keys=[pose3d(0,{z,scale})]
       break
     }
    }
    scene.nodes.push(q)
 }
 return scene
}
