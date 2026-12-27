import {type Ease,clamp,easing,sliceEase} from './model'
/** Source box corners TL TR BR BL, expressed inside the local pre-rotation bounds. */
export type Quad=number[]
export type Pin={f:number;q:Quad;ease?:Ease}
export const flat=()=>[0,0,1,0,1,1,0,1]
export const mixQuad=(a:Quad,b:Quad,t:number)=>a.map((x,i)=>x+(b[i]-x)*t)
export function quadAt(pins:Pin[]|undefined,f:number):Quad{
 if(!pins?.length)return flat()
 if(f<=pins[0].f)return pins[0].q
 let lo=0,hi=pins.length
 while(hi>lo){const mid=(hi+lo)>>>1;if(pins[mid].f<=f)lo=mid+1;else hi=mid}
 const l=pins[lo-1],r=pins[lo]
 return r?mixQuad(l.q,r.q,easing(l.ease,(f-l.f)/(r.f-l.f))):l.q
}
export function changePin(pins:Pin[],f:number,q:Quad,ease?:Ease){
 return [...pins.filter(k=>k.f!==f),{f,q,ease}].sort((a,b)=>a.f-b.f)
}
export function scalePins(pins:Pin[],ratio:number,len:number){
 const map=new Map<number,Pin>()
 for(const pin of pins){
   const f=clamp(Math.round(pin.f*ratio),0,len-1)
   map.set(f,{...pin,f})
 }
 return Array.from(map.values())
}
export function slicePins(pins:Pin[],delta:number,len:number){
 const last=delta+len-1,ret:Pin[]=[]
 const times=[...new Set([delta,...pins.map(k=>k.f).filter(x=>x>delta&&x<last),last])]
 for(const [i,f] of times.entries()){
   const q=quadAt(pins,f),r=pins.findIndex(k=>k.f>f)
   const pin:Pin={f:f-delta,q}
   if(r>0&&i+1<times.length){
     const a=pins[r-1],b=pins[r]
     if(a.ease)pin.ease=sliceEase(a.ease,(f-a.f)/(b.f-a.f),(times[i+1]-a.f)/(b.f-a.f))
   }
   if(i===times.length-1&&ret.length===1&&ret[0].q.every((x,k)=>x===q[k]))continue
   ret.push(pin)
 }
 return ret
}
const orient=(q:Quad,a:number,b=(a+2)%8,c=(a+4)%8)=>(q[b]-q[a])*(q[c+1]-q[a+1])-(q[b+1]-q[a+1])*(q[c]-q[a])
/** The signed area of a triangle following three straight paths is a quadratic.
 * Evaluate the internal extremum as well, so two valid keyframes never fold in between. */
function convex(a:Quad,b:Quad){
 const mid=mixQuad(a,b,.5)
 for(const i of [0,2,4,6]){
   const l=orient(a,i),r=orient(b,i)
   if(l<.00025||r<.00025)return false
   const u=2*(l+r-2*orient(mid,i)),v=r-l-u
   if(u>0&&v<0&&-v<2*u&&l-v*v/(4*u)<.00025)return false
 }
 return true
}
export function validPins(pins:Pin[],len:number){
 if(!Array.isArray(pins)||!pins.length||pins.length>1000)return false
 return pins.every((k,i)=>{
   if(!k||!Number.isSafeInteger(k.f)||k.f<0||k.f>=len||i&&k.f<=pins[i-1].f)return false
   if(!Array.isArray(k.q)||k.q.length!==8||!k.q.every(x=>Number.isFinite(x)&&x>=0&&x<=1))return false
   const e=k.ease
   if(e!=null&&e!=='hold'&&(!Array.isArray(e)||e.length!==2||!e.every(x=>Number.isFinite(x)&&x>=0&&x<=1)))return false
   return convex(i&&pins[i-1].ease!=='hold'?pins[i-1].q:k.q,k.q)
 })
}
/** Homogeneous transform from a normalized rectangle to the four destination corners. */
export function homography(q:Quad):number[]{
 const [x,y,a,b,c,d,e,f]=q
 const dx=a-c,dy=b-d,ex=e-c,ey=f-d
 const u=x-a+c-e,v=y-b+d-f
 const det=dx*ey-dy*ex
 if(Math.abs(det)<1e-10)throw Error('透视角点过于接近')
 const g=(u*ey-v*ex)/det,h=(dx*v-dy*u)/det
 return [a-x+g*a,e-x+h*e,x,b-y+g*b,f-y+h*f,y,g,h,1]
}
/** Adjugate matrix in column-major order for the shader. Scale cancels on perspective division. */
export function inverseForGL(q:Quad){
 const [a,b,c,d,e,f,g,h]=homography(q)
 return [e-f*h,f*g-d,d*h-e*g,c*h-b,a-c*g,b*g-a*h,b*f-e*c,c*d-a*f,a*e-b*d]
}
export function projectPoint(m:number[],u:number,v:number){
 const w=m[6]*u+m[7]*v+m[8]
 return [(m[0]*u+m[1]*v+m[2])/w,(m[3]*u+m[4]*v+m[5])/w]
}
/** Rotate a centered plane around the X and Y axes and project with a pinhole camera. */
export function projection(aspect:number,pitch:number,yaw:number,distance=2.8):Quad{
 const r=pitch*Math.PI/180,y=yaw*Math.PI/180,dist=distance*Math.max(1,aspect)
 const q=[[-1,-1],[1,-1],[1,1],[-1,1]].flatMap(([i,j])=>{
  const x=i*aspect/2,v=j/2,z=v*Math.sin(r)
  const depth=dist+z*Math.cos(y)-x*Math.sin(y)
  return [(x*Math.cos(y)+z*Math.sin(y))*dist/(aspect*depth),v*Math.cos(r)*dist/depth]
 })
 const scale=Math.max(.5,...q.map(Math.abs))*2
 return q.map(v=>clamp(.5+v/scale,0,1))
}
