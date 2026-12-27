import {assert} from '../core/model'
import {letters} from '../core/typography'
import type {Contours,FontRequest} from '../core/world'
import {openFamily} from '../core/fonts'
import {fontSheet} from './ink-worker'

// Runs inside a render worker. The input paths come only from the native
// 512 px glyph renderer. The mesh uses the same 4096 units per em as GDI+.
function flatten(d:string){
 const tokens=d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/ig)||[]
 const rings:number[][]=[]
 let k=0,x=0,y=0,op='',r:number[]=[]
 const read=()=>{
   const value=Number(tokens[k++])
   assert(Number.isFinite(value),'字形轮廓无效')
   return value
 }
 const append=(u:number,v:number)=>{
   const a=Math.round((u-512)*8),b=Math.round((1024-v)*8)
   if(a!==r.at(-2)||b!==r.at(-1))r.push(a,b)
 }
 const finish=()=>{
   if(r.length>=8&&r[0]===r.at(-2)&&r[1]===r.at(-1))r.length-=2
   if(r.length>=6)rings.push(r)
   r=[]
 }
 while(k<tokens.length){
   if(/^[a-z]$/i.test(tokens[k]))op=tokens[k++]
   if(op==='Z'||op==='z'){finish();op='';continue}
   if(op==='M'){finish();op='L'}
   if(op==='L'){x=read();y=read();append(x,y);continue}
   if(op==='H'){x=read();append(x,y);continue}
   if(op==='V'){y=read();append(x,y);continue}
   assert(op==='Q'||op==='C','不支持的立体字轮廓')
   let a=read(),b=read(),c=read(),e=read()
   const u=op==='Q'?c:read(),v=op==='Q'?e:read()
   if(op==='Q'){
     c=(u+2*a)/3;e=(v+2*b)/3
     a=(x+2*a)/3;b=(y+2*b)/3
   }
   // Linear interpolation error is at most max |B''| / (8 * steps²).
   const curve=Math.max(Math.hypot(x-2*a+c,y-2*b+e),Math.hypot(a-2*c+u,b-2*e+v))
   const steps=Math.max(1,Math.min(128,Math.ceil(Math.sqrt(.75*curve/.58))))
   for(let j=1;j<=steps;j++){
     const t=j/steps,s=1-t
     append(s*s*s*x+3*s*s*t*a+3*s*t*t*c+t*t*t*u,s*s*s*y+3*s*s*t*b+3*s*t*t*e+t*t*t*v)
   }
   x=u;y=v
 }
 finish()
 return rings
}
export function kitContours(requests:FontRequest[]):Contours[]{
 let points=0,count=0
 return requests.map(({family,bold,italic,text})=>{
   assert(openFamily(family),'请从内置字库选择立体字')
   const lines=text.replace(/\r/g,'').split('\n').map(letters)
   const unique=[...new Set(lines.flat())]
   const shapes=fontSheet(unique.map(text=>({text,font:family,bold,italic})))
   const lookup=new Map(unique.map((l,i)=>{
     const g=shapes[i]
     assert(!g.raster,'彩色符号没有立体字轮廓，请改用普通文字')
     return [l,{w:g.w*8,rings:flatten(g.d)}]
   }))
   return {family,lines:lines.map(line=>{
     let x=0
     return line.flatMap(l=>{
       const shape=lookup.get(l)!,left=Math.round(x)
       x+=shape.w
       return shape.rings.map(r=>{
          count++;points+=r.length/2
          assert(count<=2400&&points<=72000,'文字轮廓过于复杂，请分成多次合成')
          return r.map((v,i)=>i%2?v:v+left)
       })
     })
   })}
 })
}
