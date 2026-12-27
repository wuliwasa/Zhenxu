import {clamp,type Asset} from './model'
export type Point=[number,number]
export type Region=[number,number,number,number]
export type Review={program?:boolean;noCaptions?:boolean;meter?:number;pin?:Point;brightness?:number;original?:string;previous?:string;shiftA?:number;shiftB?:number;baseline?:number}
export type Inspection={token?:string;readout?:import('./signal').Readout;at:number;source?:string;old?:string;current?:string;oldFrame:number;oldFps?:number;oldPts?:boolean;asset?:string;name?:string;referenceName?:string;oldCode?:string;sourceCode?:string;sourceTime:number;sourceFrame:number;pts?:boolean;rev:number;matched:boolean;offline?:boolean;delta?:number;vfr?:boolean;clip?:string;missing?:string}
export const full:Region=[0,0,1,1]
export function within(r:Region,p:Point){return p[0]>=r[0]&&p[0]<=r[0]+r[2]&&p[1]>=r[1]&&p[1]<=r[1]+r[3]}
export function validRegion(r:any):r is Region{return Array.isArray(r)&&r.length===4&&r.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&r[2]>0&&r[3]>0&&r[0]+r[2]<=1.000001&&r[1]+r[3]<=1.000001}
export function validReview(r:any,b:Region=full):r is Review{
 return !!r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).every(k=>['program','noCaptions','meter','pin','brightness','original','previous','shiftA','shiftB','baseline'].includes(k))&&
  (r.program==null||typeof r.program==='boolean')&&(r.noCaptions==null||typeof r.noCaptions==='boolean')&&
  (r.meter==null||[1,3,5,11,25].includes(r.meter))&&
  (r.pin==null||Array.isArray(r.pin)&&r.pin.length===2&&r.pin.every((x:number)=>Number.isFinite(x)&&x>=0&&x<=1)&&within(b,r.pin))&&
  (r.brightness==null||Number.isFinite(r.brightness)&&r.brightness>=.25&&r.brightness<=8)&&
  [r.shiftA,r.shiftB].every(v=>v==null||Number.isSafeInteger(v)&&Math.abs(v)<=12000000)&&
  [r.original,r.previous].every(v=>v==null||typeof v==='string'&&/^[a-zA-Z0-9_-]{1,70}$/.test(v))&&
  (r.baseline==null||Number.isSafeInteger(r.baseline)&&r.baseline>=0)
}
export const moved=(r:Region,dx=0,dy=0):Region=>[clamp(r[0]+dx,0,1-r[2]),clamp(r[1]+dy,0,1-r[3]),r[2],r[3]]
export const region=(z:number,x:number,y:number):Region=>moved([x-.5/z,y-.5/z,1/z,1/z])
export function pixel(x:number,size:number){return clamp(Math.floor(size*x),0,size-1)}
export function samplePoint(r:Region,p?:Point):Point{return p&&within(r,p)?p:[r[0]+r[2]/2,r[1]+r[3]/2]}
export function movedTo(r:Region,p:Point){return within(r,p)?r:moved([p[0]-r[2]/2,p[1]-r[3]/2,r[2],r[3]])}
export function pixelAt(p:Point,w:number,h:number):Point{return [pixel(p[0],w),pixel(p[1],h)]}
export function position(x:number,y:number,w:number,h:number):Point{return [(clamp(Math.round(x),0,w-1)+.5)/w,(clamp(Math.round(y),0,h-1)+.5)/h]}
export function luma(rgb:ArrayLike<number>){return Math.round(rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722)}
export function timecode(raw:string|undefined,fps:number,offset:number){
 if(!raw||!Number.isFinite(fps)||fps<1||fps>120||!Number.isInteger(offset))return
 const match=/^(\d\d):([0-5]\d):([0-5]\d)([:;])(\d\d\d?)$/.exec(raw)
 if(!match)return
 const [,h,m,s,sep,f]=match,rate=Math.round(fps)
 if(+h>=24||+f>=rate)return
 const drop=sep===';'?[30,60,120].includes(rate)&&Math.abs(fps-rate*1000/1001)<.001?rate/15:-1:0
 if(drop<0||drop&&(+m%10)&&!+s&&+f<drop)return
 const minutes=+h*60+(+m),ten=rate*600-9*drop,day=ten*144
 const n=(((minutes*60+(+s))*rate+(+f)-drop*(minutes-Math.floor(minutes/10))+offset)%day+day)%day
 const count=n+drop*(9*Math.floor(n/ten)+Math.max(0,Math.floor(((n%ten)-drop)/(rate*60-drop))))
 const sec=Math.floor(count/rate),pad=(n:number)=>String(n).padStart(2,'0')
 return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(pad).join(':')+sep+pad(count%rate)
}
export function cameraCode(a:Asset|undefined,f:number){
 if(!a||a.vfr)return
 return timecode(a.timecode,a.fps,f)
}
