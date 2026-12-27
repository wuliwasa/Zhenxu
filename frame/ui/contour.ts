
import {type Roto,svgPath,contour} from '../core/roto'
/** A single reusable alpha texture for independent shape layers. The GL pass applies it
 * in pre-perspective source coordinates after color and other spatial effects. */
export class Outline {
 dst=document.createElement('canvas')
 temp=document.createElement('canvas')
 private prior?:Roto[]
 private tick=-1
 render(layers:Roto[],w:number,h:number,f:number){
   const tick=layers.every(l=>l.off||l.keys.length===1)?-1:f
   if(this.prior===layers&&this.tick===tick&&this.dst.width===w&&this.dst.height===h)return this.dst
   this.prior=layers;this.tick=tick
   for(const canvas of [this.dst,this.temp]){
     if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
   }
   const dst=this.dst.getContext('2d')!,tmp=this.temp.getContext('2d')!
   dst.clearRect(0,0,w,h)
   dst.fillStyle=tmp.fillStyle='#fff'
   let first=true
   for(const r of layers){
     if(r.off)continue
     const path=new Path2D(svgPath(contour(r.keys,f),w,h))
     tmp.clearRect(0,0,w,h);tmp.save()
     if(r.inverse){
       tmp.fillRect(0,0,w,h);tmp.globalCompositeOperation='destination-out'
     }
     if(r.feather>0)tmp.filter='blur('+(r.feather*Math.min(w,h))+'px)'
     tmp.fill(path)
     tmp.restore()
     dst.save()
     if(first&&['cut','in'].includes(r.mode))dst.fillRect(0,0,w,h)
     dst.globalCompositeOperation=r.mode==='cut'?'destination-out':r.mode==='in'?'destination-in':r.mode==='xor'?'xor':'source-over'
     dst.globalAlpha=r.opacity
     dst.drawImage(this.temp,0,0)
     dst.restore()
     first=false
   }
   return this.dst
 }
}
