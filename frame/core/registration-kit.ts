import {clamp,assert} from './model'
import {type Pin,homography} from './pin'
import {type MatchSettings,type MatchStats} from './registration'
import {type World,worldSize,checkWorld} from './world'
import {newThing,startWorld} from './world-kit'

export type ObjectChoice='text'|'brick'|'torus'|'sphere'|'empty'|'plane'
export interface MatchDraft{
 id:string
 pins:Pin[]
 settings:MatchSettings
 shape:ObjectChoice
 word:string
 f:number
}
export type MatchLaunch={doc:World;draft:MatchDraft;at:number}
/** Two independent constraints per view, in units of image height.
 * Suppress degeneracy for frontal and weak perspective views. */
export function guessLens(pins:Pin[],w:number,h:number,aspect:number){
 const candidates:number[]=[]
 for(const {q} of pins){
    const [a,b,,d,e,,g,j]=homography(q.map((v,i)=>(v-.5)*(i%2?1:w/h)))
    const A=a/aspect,D=d/aspect,G=g/aspect
    const l=G*j,r=(G*G-j*j)*.5,den=l*l+r*r
    if(den<2e-6)continue
    const u=-(A*b+D*e),v=(b*b+e*e-A*A-D*D)*.5
    const z=(u*l+v*r)/den
    if(!(z>0))continue
    const mm=Math.sqrt(z)*24
    const fit=Math.hypot(u-l*z,v-r*z)/Math.max(.000001,Math.hypot(u,v))
    if(fit<.26&&mm>=8&&mm<=320)candidates.push(mm)
 }
 if(!candidates.length)return
 const sorted=candidates.sort((a,b)=>a-b)
 const at=(f:number)=>sorted[Math.round(f*(sorted.length-1))]
 if(at(.8)>at(.2)*1.5)return
 return {value:Math.round(at(.5)*10)/10,n:candidates.length}
}
export function matchWorld(draft:MatchDraft,solved:MatchStats,fps:number){
 const {settings:o,shape}=draft,{w,h}=worldSize(o.w,o.h)
 const d=startWorld(w,h,fps,o.len)
 d.name='平面跟随'
 d.camera=solved.camera
 const width=o.aspect*o.height,unit=Math.min(width,o.height)
 const n=newThing(shape,o.len,shape==='plane'?5:shape==='brick'?2:0)
 if(shape==='text'){
   const text=draft.word.trim()||'帧序'
   assert(text.length<=80&&!/[\r\n]/.test(text),'请输入一行不超过 80 个字符的立体字。')
   const t=n.text!,len=Math.max(1,Array.from(text).reduce((sum,x)=>sum+(x.charCodeAt(0)<128?.63:1),0))
   t.size=clamp(Math.min(width*.78/len,o.height*.48),4,3000)
   t.text=text;t.bevel=Math.min(12,t.size*.015)
   n.name=text.slice(0,44);n.d=t.size*.18;n.keys[0].z=n.d*.5
 }else if(shape==='brick'||shape==='sphere'){
   n.w=n.h=n.d=.55*unit;n.round=n.h*.12;n.keys[0].z=n.d/2
 }else if(shape==='torus'){
   n.w=n.h=.68*unit;n.d=.055*unit;n.keys[0].z=n.d
 }else if(shape==='plane'){
   n.w=width;n.h=o.height;n.name='对位板'
 }else n.name='跟随原点'
 d.nodes=[n]
 checkWorld(d)
 return d
}
