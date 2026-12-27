import {type Optic,valuesAt} from './optics'
import {needsPyramid,programKinds} from './optic-shader'

export const floatsPerPass=32
export type LightPass={id:number;flags:number;effect?:Optic}
export function passes(optics:Optic[],alpha=true){
 const result:LightPass[]=[]
 for(const effect of optics){
   if(effect.off||!effect.v[0]&&!effect.keys?.[0]?.length)continue
   result.push({id:2+programKinds.indexOf(effect.kind),flags:needsPyramid(effect.kind)?3:1,effect})
 }
 if(alpha&&result.length){
   result.unshift({id:0,flags:1})
   result.push({id:1,flags:1})
 }
 return result
}
function putColor(u:Float32Array,i:number,c?:string){
 const v=c?parseInt(c.slice(1),16):0xffffff
 u[i]=(v>>16)/255;u[i+1]=((v>>8)&255)/255;u[i+2]=(v&255)/255
}
// Pack uniforms once per drawn frame in both the renderer and the export worker.
// Dimensions are physical pixels. Creative controls use a 1080px short edge.
export function uniforms(pass:LightPass,w:number,h:number,f:number,fps:number,u=new Float32Array(floatsPerPass)){
 const x=pass.effect
 u.fill(0)
 u[25]=w;u[26]=h
 if(!x)return u
 const v=valuesAt(x,f),m=v.length-6
 const instant=x.fixed?x.at:x.at+f
 u[0]=instant/fps;u[1]=v[0]*.01;u[2]=v[1]*.01;u[3]=v[2]*.01
 for(let i=3;i<m;i++)u[i+1]=v[i]
 putColor(u,12,x.colors[0]);u[15]=1
 putColor(u,16,x.colors[1]);u[19]=instant
 u[20]=v[m+2]*.01;u[21]=v[m+3]*.01;u[22]=v[m+4]*Math.PI/180;u[23]=v[m+5]*.01
 u[24]=x.local||0;u[28]=v[m]*.01;u[29]=v[m+1]*.01
 return u
}
