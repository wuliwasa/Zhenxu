
import {promises as fs} from 'node:fs'
import path from 'node:path'
import type {Roto,Knot} from '../core/roto'
import {contour,leftOf} from '../core/roto'
import {stamp} from './ass'
import {shortHash} from './system'

import {addAlpha,grayFrom8} from './depth'
const num=(n:number)=>String(+n.toFixed(6))
/** Rasterize vector instructions at the scaled source resolution, with fixed sub-pixel precision.
 * The data below contains only numerical path coordinates. */
export function vectorAss(m:Roto,w:number,h:number,base:number,count:number){
 const pair=(k:Knot,j=0)=>Math.round(k[j]*w*8)+' '+Math.round(k[j+1]*h*8)
 const rows:string[]=[]
 for(let i=0;i<count;){
   const t=base+i,keys=m.keys,ix=leftOf(keys,t)
   const nodes=contour(keys,t),k=keys[ix],next=keys[ix+1]
   let data='m '+pair(nodes[0])
   for(let j=0;j<nodes.length;j++){
     const a=nodes[j],b=nodes[(j+1)%nodes.length]
     data+=a[4]===a[0]&&a[5]===a[1]&&b[0]===b[2]&&b[1]===b[3]?' l '+pair(b):' b '+pair(a,4)+' '+pair(b,2)+' '+pair(b)
   }
   const end=next?Math.min(count,(!k||k.ease==='hold')?next.f-base:i+1):count
   rows.push(`Dialogue: 0,${stamp(i,100)},${stamp(end,100)},R,,0,0,0,,{\\an7\\pos(0,0)\\p4}${data}`)
   i=end
 }
 return vectorScript(rows,w,h)
}
export function vectorScript(rows:string[],w:number,h:number){
 return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
ScaledBorderAndShadow: yes
WrapStyle: 2
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: R,Arial,18,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${rows.join('\n')}
`
}
export async function rotoGraph(layers:Roto[],w:number,h:number,fps:string,base:number,count:number,dir:string,id:number,deep=false){
 const [rate,time]=fps.split('/')
 const name=(k:string)=>'[roto'+id+k+']'
 const rows=[`split${name('RGB')}${name('Raw')}`,name('Raw')+'alphaextract'+name('Alpha')]
 let output=''
 for(const [i,m] of layers.filter(m=>!m.off).entries()){
   const code=vectorAss(m,w,h,base,count)
   const file='outline-'+shortHash(code)+'.ass'
   await fs.writeFile(path.join(dir,file),code)
   const filters=[`color=c=black:s=${w}x${h}:r=${fps}`,'format=yuv444p','trim=end_frame='+count,'settb=1/100','setpts=N',
     'ass=filename='+file,'settb='+time+'/'+rate,'setpts=N','scale=in_range=tv:out_range=full','format=gray']
   if(m.feather>0)filters.push('gblur=sigma='+num(m.feather*Math.min(w,h))+':steps=3')
   if(m.inverse)filters.push('negate')
   if(m.opacity!==1)filters.push("lut=y='val*"+num(m.opacity)+"'")
   if(m.mode==='cut')filters.push('negate')
   const pin=name('step'+i)
   rows.push(filters.join(',')+pin)
   if(!output)output=pin
   else{
     const operation=m.mode==='add'?'all_mode=screen':m.mode==='xor'?"all_expr='A+B-2*A*B/255'":'all_mode=multiply'
     const mix=name('mix'+i)
     rows.push(output+pin+'blend='+operation+':shortest=1'+mix)
     output=mix
   }
 }
 if(!output)return 'null'
 if(deep){rows.push(output+'null'+grayFrom8(true)+name('10'));output=name('10')}
 rows.push(name('Alpha')+output+'blend=all_mode=multiply:shortest=1'+name('Result'),addAlpha(name('RGB'),name('Result'),deep))
 return rows.join(';')
}
