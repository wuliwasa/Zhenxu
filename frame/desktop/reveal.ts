import path from 'node:path'
import {promises as fs} from 'node:fs'
import type {Clip} from '../core/model'
import {isPattern,mapSide,revealMap,activeWipe,sampleField} from '../core/reveal'
import {shortHash} from './system'
import {addAlpha,grayFrom8} from './depth'
const num=(x:number)=>String(+x.toFixed(7))
// The matte is sampled from a single 8-bit level map. A 256-entry LUT per
// timestamp replaces expression evaluation at every source pixel.
export async function revealFX(c:Clip,base:number,count:number,width:number,height:number,fps:string,dir:string,index:number,entry:boolean,deep=false){
 const kind=entry?c.inFx:c.outFx
 const frames=entry?c.fadeIn:c.fadeOut
 if(!isPattern(kind)||!frames||(entry?base>=frames:base+count<=c.len-frames))return ''
 const uid='reveal'+index+(entry?'A':'B')
 const name=(tail:string)=>'['+uid+tail+']'
 const mw=Math.min(width,mapSide),mh=Math.min(height,mapSide)
 const file='mask-'+kind+'-'+mw+'x'+mh+'.pgm'
 const levels=revealMap(kind)
 let pixels=levels
 // Filters designed for continuous images average many texels when downsampling.
 // Sample the timing field at pixel centres instead, just as the GPU does.
 if(mw<mapSide||mh<mapSide){
   pixels=new Uint8Array(mw*mh)
   for(let y=0;y<mh;y++)for(let x=0;x<mw;x++)pixels[y*mw+x]=Math.round(sampleField(levels,(x+.5)/mw,(y+.5)/mh))
 }
 const data=Buffer.concat([Buffer.from('P5\n'+mw+' '+mh+'\n255\n'),pixels])
 await fs.writeFile(path.join(dir,file),data)
 const cmd=[]
 let last='',initial=''
 for(let i=0;i<count;i++){
    const active=activeWipe(c,base+i,entry)
    const rule=active?num(active.gain)+'*val+'+num(255*active.bias):'255'
    if(i===0)initial=rule
    if(i&&last!==rule)cmd.push(num((i-.25)*.01)+' lut@'+uid+' c0 '+rule+';')
    last=rule
 }
 const commands='reveal-'+shortHash(cmd.join('\n'))+'.txt'
 if(cmd.length)await fs.writeFile(path.join(dir,commands),cmd.join('\n'))
 const [rate,time]=fps.split('/')
 const rows=[
    'split'+name('Color')+name('Raw'),
    name('Raw')+'alphaextract'+name('A'),
    'movie=filename='+file+':dec_threads=1,format=gray,scale='+width+':'+height+':flags=bilinear:in_range=full:out_range=full,format=gray,loop=loop=-1:size=1,trim=end_frame='+count+',settb=1/100,setpts=N,'+
      (cmd.length?'sendcmd=f='+commands+',':'')+'lut@'+uid+"=c0='"+initial+"',settb="+time+'/'+rate+',setpts=N'+grayFrom8(deep)+name('M'),
    name('A')+name('M')+'blend=all_mode=multiply:shortest=1'+name('R'),
    addAlpha(name('Color'),name('R'),deep)
 ]
 return rows.join(';')
}
