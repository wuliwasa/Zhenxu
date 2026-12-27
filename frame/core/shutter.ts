
import {curved} from './curve-math'
import {moving} from './control'
import {type Clip,clamp} from './model'
export type Shutter={angle:number;samples:3|5|9|15;bias:-1|0|1;off?:boolean}
export const shutter0:Shutter={angle:180,samples:5,bias:0}
export function validShutter(z:Shutter){
 return z&&Number.isInteger(z.angle)&&z.angle>=1&&z.angle<=360&&[3,5,9,15].includes(z.samples)&&[-1,0,1].includes(z.bias)&&(z.off==null||typeof z.off==='boolean')
}
export function motionOn(c:Clip){
 if(!c.shutter||c.shutter.off||c.len<2)return false
 if(moving(c)||c.rig&&!c.rig.off&&c.rig.path.poses.length>1||c.pins&&c.pins.length>1)return true
 if(c.fadeIn&&['slide','zoom'].includes(c.inFx)||c.fadeOut&&['slide','zoom'].includes(c.outFx))return true
 const k=c.keys[0]
 if(curved(c.keys,'x')||curved(c.keys,'y')||curved(c.keys,'scale')||curved(c.keys,'rotation'))return true
 return c.keys.length>1&&c.keys.some(x=>x.x!==k.x||x.y!==k.y||x.scale!==k.scale||x.rotation!==k.rotation)
}
export function exposure(z:Shutter,n=z.samples as number){
 const step=z.angle/360/n
 return {step,begin:((z.bias-1)*n+1)*step/2}
}
export function posesAt(c:Clip,d:number,limit=15){
 if(!motionOn(c))return [d]
 const n=Math.min(limit,c.shutter!.samples),{begin,step}=exposure(c.shutter!,n)
 return Array.from({length:n},(_,i)=>clamp(d+begin+i*step,0,c.len-1))
}
