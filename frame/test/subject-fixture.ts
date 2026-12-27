import path from 'node:path'
import {base} from './util'
import {probe} from '../desktop/media'
import {ff} from '../desktop/system'
export const w=512,h=288,count=86,fps=30
export const circle=(f:number)=>[97+(f<68?f:103-f)*5,130+Math.trunc(14*Math.sin(f*.27))]
export async function fixture(){
 const file=path.join(base,'选区与遮挡.mkv')
 const raw=Buffer.alloc(w*h*3*count)
 for(let n=0;n<count;n++){
   const [u,v]=circle(n)
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const d=((n*h+y)*w+x)*3,fg=(x-u)**2+(y-v)**2<=45**2
     const pole=n>=44&&n<57&&x>=352&&x<374&&y>65&&y<189,card=x<60&&y<55
     const cut=n>=57&&n<68
     raw[d]=cut?231:pole?71:card?196:fg?235:17
     raw[d+1]=cut?232:pole?30:card?123:fg?180+38*Math.sin((x-u)*.22):35
     raw[d+2]=cut?236:pole?33:card?80:fg?65:85
   }
 }
 await ff(['-f','rawvideo','-s',w+'x'+h,'-pix_fmt','rgb24','-r','30','-i','pipe:0','-c:v','ffv1','-threads','5','-pix_fmt','bgra','-an',file],{input:raw})
 return await probe(file)
}
