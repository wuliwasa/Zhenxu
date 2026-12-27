
/** SDR secondary corrections. Keys are evaluated on source pixels; selecting a colour
 * cannot move the key as the same correction is adjusted. Hue in degrees, all other
 * values (incl. luma) normalised. Wheels store cartesian offsets and luma. */
export type RGB=[number,number,number]
export type Wheel=[number,number,number]
export type KeyBand={
 hue:number;width:number;soft:number;low:number;high:number;dark:number;light:number;
 rotate:number;saturation:number;lift:number;invert?:boolean;off?:boolean
}
export type Match={name:string;amount:number;protect:boolean;from:number[];to:number[];u:number;v:number;gain:number;mean:number;spread:number}
export type Secondary={wheels?:Wheel[];bands?:KeyBand[];match?:Match}
export const wheelNames=['暗部','中间调','高光','全局']
export const baseWheels=():Wheel[]=>[[0,0,0],[0,0,0],[0,0,0],[0,0,0]]
export const bandNames=['红','橙','黄','绿','青','蓝','紫','洋红']
export const bandHues=[0,30,60,117,181,222,268,320]
export const newBand=(hue:number,width=34):KeyBand=>({hue,width,soft:.5,low:.12,high:1,dark:0,light:1,rotate:0,saturation:0,lift:0})
export const baseBands=()=>bandHues.map((h,i)=>newBand(h,[30,24,32,55,43,48,40,38][i]))
const unit=(v:number)=>v<=0?0:v>=1?1:v
const between=(a:number,b:number,x:number)=>Number.isFinite(x)&&x>=a&&x<=b
const normal=(v:number)=>between(0,1,v)
const signed=(v:number)=>between(-1,1,v)
export function validSecondary(sec?:Secondary){
 if(sec===undefined)return true
 if(!sec||typeof sec!=='object'||Array.isArray(sec))return false
 const {wheels:w,bands:b,match:m}=sec
 if(w&&!(Array.isArray(w)&&w.length===4&&w.every(v=>Array.isArray(v)&&v.length===3&&v.every(signed)&&v[0]**2+v[1]**2<=1.0001)))return false
 if(b&&!(Array.isArray(b)&&b.length>=8&&b.length<=16&&b.every(k=>k&&typeof k==='object'&&
   between(0,360,k.hue)&&between(1,180,k.width)&&[k.soft,k.low,k.high,k.dark,k.light].every(normal)&&k.low<=k.high&&k.dark<=k.light&&
   between(-180,180,k.rotate)&&between(-1,2,k.saturation)&&signed(k.lift)&&(k.invert==null||typeof k.invert==='boolean')&&(k.off==null||typeof k.off==='boolean'))))return false
 const series=(row:number[])=>Array.isArray(row)&&row.length===7&&row.every((x,i)=>normal(x)&&(!i||x>=row[i-1]))
 if(m&&!(typeof m.name==='string'&&m.name.length<=120&&normal(m.amount)&&typeof m.protect==='boolean'&&series(m.from)&&series(m.to)&&signed(m.u)&&signed(m.v)&&between(.25,3,m.gain)&&normal(m.mean)&&normal(m.spread)))return false
 return true
}
const ease=(v:number)=>v<=0?0:v>=1?1:v*v*(3-2*v)
export function hueAt(r:number,g:number,b:number,max=Math.max(r,g,b),d=max-Math.min(r,g,b)){
 if(d<1e-6)return 0
 const n=max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d
 return (n<0?n+6:n)*60
}
export function hsl(r:number,g:number,b:number):RGB{
 const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo,l=(hi+lo)/2
 return [hueAt(r,g,b,hi,d),d<1e-6?0:d/(1-Math.abs(2*l-1)),l]
}
function coverage(k:KeyBand,h:number,s:number,l:number){
 const d=Math.abs(k.hue-h)
 const feather=Math.max(.0001,k.soft)
 let f=k.width>=180?1:ease((k.width-Math.min(d,360-d))/(k.width*feather))
 if(s<k.low||s>k.high)f*=ease(1-Math.max(k.low-s,s-k.high)/(feather*.22))
 if(l<k.dark||l>k.light)f*=ease(1-Math.max(k.dark-l,l-k.light)/(feather*.17))
 if(k.width<180)f*=ease(s/.1)*ease(Math.min(l,1-l)/.04)
 return k.invert?1-f:f
}
function component(h:number){
 const n=h>=360?h-360:h<0?h+360:h
 return n<=60||n>300?1:n<120?(120-n)/60:n<=240?0:(n-240)/60
}
function colorTurn(x:number,y:number,l:number):RGB{
 const r=y,g=.8660254038*x-.5*y,b=-.8660254038*x-.5*y
 const offset=l*.32-.27*(.2126*r+.7152*g+.0722*b)
 return [offset+.27*r,offset+.27*g,offset+.27*b]
}
function remap(m:Match,t:number){
 const {from:a,to:b}=m
 // Keep the tails close to the original black and white points. A near-flat
 // reference or a single solid target must never produce a step function.
 const spread=ease((a[6]-a[0])/.27)*ease((b[6]-b[0])/.22)
 let sum=0,weight=0
 for(let j=0;j<7;j++){
   const f=1/(1+((t-a[j])/.13)**2)**2
   sum+=f*(b[j]-a[j]);weight+=f
 }
 const diff=sum/Math.max(.00001,weight)*spread+(b[3]-a[3])*(1-spread)
 return Math.max(-.25,Math.min(.25,diff))*ease(t/.09)*ease((1-t)/.09)
}
export function secondaryProcessor(sec?:Secondary,mask?:number){
 if(!sec)return undefined
 const isolate=mask!=null&&sec.bands?.[mask]
 const keys=sec.bands?.filter(k=>!k.off&&(k.rotate||k.saturation||k.lift))||[]
 const filters=sec.wheels?.map(w=>colorTurn(...w))
 const m=sec.match
 const map=m?Float32Array.from({length:1025},(_,i)=>remap(m,i/1024)):undefined
 if(!isolate&&!keys.length&&!filters&&!m)return undefined
 return (dst:number[],r:number,g:number,b:number)=>{
   if(keys.length||isolate){
     const [h,s,l]=hsl(r,g,b)
     if(isolate){dst[0]=dst[1]=dst[2]=coverage(isolate,h,s,l);return}
     let hue=0,sat=0,lum=0
     for(const k of keys){
       const f=coverage(k,h,s,l)
       hue+=f*k.rotate;sat+=f*k.saturation;lum+=f*k.lift
     }
     if(hue||sat||lum){
       const [ch,cs,cl]=hsl(unit(dst[0]),unit(dst[1]),unit(dst[2]))
       const H=((ch+hue)%360+360)%360,S=unit(cs*(1+sat)),L=unit(cl+lum*.4)
       const span=S*(1-Math.abs(2*L-1)),lo=L-span*.5
       dst[0]=lo+span*component(H);dst[1]=lo+span*component(H-120);dst[2]=lo+span*component(H+120)
     }
   }
   if(filters){
     const y=unit(.2126*dst[0]+.7152*dst[1]+.0722*dst[2])
     const shadows=1-ease(y/.62),lights=ease((y-.38)/.62),mid=1-shadows-lights
     for(let i=0;i<3;i++)dst[i]=unit(dst[i]+shadows*filters[0][i]+mid*filters[1][i]+lights*filters[2][i]+filters[3][i])
   }
   if(m&&m.amount&&map){
     const y=unit(.2126*dst[0]+.7152*dst[1]+.0722*dst[2])
     const luma=map[Math.round(y*1024)]*m.amount
     let mix=m.amount*ease(y/.1)*ease((1-y)/.1)
     if(m.protect){
       const [h,s,l]=hsl(r,g,b)
       mix*=1-.82*ease(1-Math.abs(h-26)/32)*ease(s/.23)*ease((1-s)/.35)*ease(l/.25)
     }
     const u=m.u*mix,v=m.v*mix
     const value=y+luma,gain=1+(m.gain-1)*mix
     let R=v+(dst[0]-y)*gain,B=u+(dst[2]-y)*gain,G=-(R*.2126+B*.0722)/.7152
     const safe=Math.min(1,value/Math.max(1e-6,-R,-B,-G),(1-value)/Math.max(1e-6,R,G,B))
     dst[0]=unit(value+R*safe);dst[1]=unit(value+G*safe);dst[2]=unit(value+B*safe)
   }
 }
}
