
import {viewport3D} from './world-load'
import type {Viewport} from './three-engine'
import {checkWorld,type World,type WorldResult} from '../core/world'
function capture(canvas:HTMLCanvasElement){
 return new Promise<Blob>((ok,fail)=>canvas.toBlob(v=>v?ok(v):fail(Error('三维帧编码失败')),'image/png'))
}
window.addEventListener('message',e=>{
 if(e.source!==window||e.data!=='world'||!e.ports[0])return
 const pipe=e.ports[0]
 const canvas=document.createElement('canvas')
 const result:WorldResult={checks:[],triangles:0,samples:1,ms:0}
 let world:World,solid:World|undefined,view:Viewport,count=0,started=0,pending=false
 const audited=new Set<number>()
 pipe.onmessage=async({data})=>{
   try{
     if(pending)throw Error('写入进度与渲染进度不同步')
     pending=true
     if(data.world){
        started=performance.now()
        world=data.world;checkWorld(world,true)
        const core=await viewport3D()
        view=new core.Viewport(canvas)
        await view.configure(world,data.models)
        if(world.nodes.some(n=>n.field&&!n.off)&&world.nodes.some(n=>!n.field&&!n.off&&n.kind!=='empty')){
          solid={...world,nodes:world.nodes.map(q=>q.field?{...q,off:true}:q)}
          result.solidChecks=[]
        }
        for(const time of [0,.125,.25,.375,.5,.625,.75,.875,1])audited.add(Math.round((world.frames-1)*time))
     }
     if(data.frame!==count||count>=world.frames)throw Error('收到不连续的三维帧请求')
     if(data.surfaces)view.plates(data.surfaces)
     if(audited.has(count)){
        result.checks.push(view.audit(world,count))
        if(solid)result.solidChecks!.push(view.audit(solid,count))
     }
     const stats=view.draw(world,count,world.w,world.h,true)
     result.triangles=Math.max(stats.triangles,result.triangles)
     result.samples=Math.max(stats.samples,result.samples)
     const blob=await capture(canvas)
     const payload=await blob.arrayBuffer()
     result.ms=Math.round(performance.now()-started)
     const frame=count++
     pipe.postMessage({frame,payload,result:count===world.frames?result:undefined})
     if(count===world.frames)view.dispose()
   }catch(e){
     pipe.postMessage({error:(e as Error)?.message||'三维渲染失败'})
   }finally{pending=false}
 }
},{once:true})
