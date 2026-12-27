import {dimensions,fades,type Sequence,type Clip,type Asset} from './model'
import {rigFrame} from './rig'
import {imageMatrix,uncenter} from './steady'
import {homography,projectPoint,flat,inverseForGL} from './pin'
export type XY=[number,number]
// Bidirectional projection for on-canvas handles. The coordinate system of a
// lens effect is the source, before stabilization, crop and the corner pin.
export function opticMap(s:Sequence,c:Clip,a:Asset,f:number,width:number,height:number){
 const {w,h}=s,{k,q}=rigFrame(s,c,a,f)
 const dim=dimensions(c,a,w,h),fade=fades(c,f)
 const sizeX=dim.w*k.scale*fade.zoom,sizeY=dim.h*k.scale*fade.zoom
 const cx=w*(k.x+fade.slide),cy=h*k.y
 const angle=k.rotation*Math.PI/180,co=Math.cos(angle),sn=Math.sin(angle)
 const tr=homography(q||flat()),b=inverseForGL(q||flat())
 const back=[b[0],b[3],b[6],b[1],b[4],b[7],b[2],b[5],b[8]]
 const [xx,xy,ox,yx,yy,oy]=uncenter(imageMatrix(c,f,s.fps))
 const det=xx*yy-xy*yx
 const {l,t,r,b:bot}=c.crop
 const show=(x:number,y:number):XY=>{
    x=x/100-ox;y=y/100-oy
    const u=((x*yy-y*xy)/det-l)/(1-l-r),v=((y*xx-x*yx)/det-t)/(1-t-bot)
    const pos=projectPoint(tr,c.flipX?1-u:u,c.flipY?1-v:v)
    const dx=(pos[0]-.5)*sizeX,dy=(pos[1]-.5)*sizeY
    return [(cx+co*dx-sn*dy)*width/w,(cy+sn*dx+co*dy)*height/h]
 }
 const grab=(x:number,y:number):XY=>{
    const dx=x*w/width-cx,dy=y*h/height-cy
    const [u,v]=projectPoint(back,.5+(dx*co+dy*sn)/sizeX,.5+(dy*co-dx*sn)/sizeY)
    const a=l+(c.flipX?1-u:u)*(1-l-r),b=t+(c.flipY?1-v:v)*(1-t-bot)
    return [100*(a*xx+b*xy+ox),100*(a*yx+b*yy+oy)]
 }
 return {show,grab}
}
