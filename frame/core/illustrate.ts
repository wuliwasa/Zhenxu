import {type Program,stageSize} from './stage'
import {drawParticles} from './particles'
import {drawVector} from './vector-draw'

export function illustrate(g:CanvasRenderingContext2D,d:Program,f:number,width:number,height:number){
 const {w,h}=stageSize(d)
 g.save()
 g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,width,height)
 g.scale(width/w,height/h)
 for(let i=d.layers.length-1;i>=0;i--){
   const row=d.layers[i]
   const age=f-row.first
   if(row.hidden||age<0||age>=row.len)continue
   g.save()
   g.globalCompositeOperation=row.mix
   if(row.type==='emitter')drawParticles(g,row,w,h,age,d.fps)
   else drawVector(g,row,w,h,age)
   g.restore()
 }
 g.restore()
}
