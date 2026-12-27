import {type Clip} from '../core/model'
import {activeStabilizer,imageMatrix,corners} from '../core/steady'
// Balanced time lookup is evaluated at the four corners only. The actual
// per-pixel inverse transform and interpolation are native SIMD work.
export function steadyFilters(c:Clip,base:number,count:number,rate:number){
 if(!activeStabilizer(c))return []
 const tables=Array.from({length:count},(_,i)=>corners(imageMatrix(c,base+i,rate)).map(x=>Number(x.toFixed(8)).toString()))
 function expr(k:number,i:number,j:number):string{
   if(i===j)return tables[i][k]
   const mid=(i+j+1)>>>1,l=expr(k,i,mid-1),r=expr(k,mid,j)
   return l===r?l:`if(lte(on,${mid}),${l},${r})`
 }
 const args=tables[0].map((_,k)=>`${k%2?'y':'x'}${k>>1}='${k%2?'H':'W'}*(${expr(k,0,count-1)})'`).join(':')
 return [`perspective=${args}:sense=source:eval=${count===1?'init':'frame'}:interpolation=cubic`]
}
