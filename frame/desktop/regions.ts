import {promises as fs} from 'node:fs'
import path from 'node:path'
import {positions,type Regions,type AreaPoint} from '../core/regions'
import {circle,rectangle,type Knot} from '../core/roto'
import {type Clip,clamp} from '../core/model'
import {stamp} from './ass'
import {shortHash} from './system'
import {vectorScript} from './roto'

function toVector(k:AreaPoint,r:Regions,w:number,h:number){
 const [,x,y,a,b]=k
 if(x+a/2<0||y+b/2<0||x-a/2>1||y-b/2>1)return ''
 const pair=(p:Knot,i=0)=>Math.round(clamp(p[i]*w*8,-8e6,8e6))+' '+Math.round(clamp(p[i+1]*h*8,-8e6,8e6))
 const box=r.shape==='rect'
 const pts=(box?rectangle:circle)(x,y,a/2,b/2)
 let data='m '+pair(pts[0])
 for(let i=0;i<pts.length;i++){
    const v=pts[i],q=pts[(i+1)%pts.length]
    data+=box?' l '+pair(q):' b '+pair(v,4)+' '+pair(q,2)+' '+pair(q)
 }
 return data
}
export function areaScript(r:Regions,c:Clip,w:number,h:number,frequency:number,start:number,count:number){
 const entries:string[]=[]
 let previous='',lo=0
 for(let i=0;i<=count;i++){
   const code=i<count?positions(c,r,start+i,frequency).map(k=>toVector(k,r,w,h)).filter(Boolean).join(' '):''
   if(previous===code)continue
   if(previous)entries.push(`Dialogue: 0,${stamp(lo,100)},${stamp(i,100)},R,,0,0,0,,{\\an7\\pos(0,0)\\p4}${previous}`)
   previous=code;lo=i
 }
 return vectorScript(entries,w,h)
}
export async function areaGraph(r:Regions,c:Clip,w:number,h:number,fps:string,base:number,count:number,dir:string,deep=false){
 const [rate,time]=fps.split('/')
 const text=areaScript(r,c,w,h,Number(rate)/Number(time),base,count)
 const file='regions-'+shortHash(text)+'.ass'
 await fs.writeFile(path.join(dir,file),text)
 const filters=[`color=black:s=${w}x${h}:r=${fps}`,'format=yuv444p','trim=end_frame='+count,'settb=1/100','setpts=N','ass=filename='+file,
    'settb='+time+'/'+rate,'setpts=N','scale=in_range=tv:out_range=full','format=gray']
 if(r.feather)filters.push('gblur=sigma='+(r.feather*Math.min(w,h)).toFixed(4)+':steps=3')
 if(r.outside)filters.push('negate')
 filters.push(deep?'format=gbrap16le':'format=gbrap')
 return filters.join(',')
}
