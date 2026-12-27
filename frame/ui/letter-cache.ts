import type {Clip} from '../core/model'
import {characters,type Character,type Outline,type Glyph} from '../core/stage-text'
import {call,toast} from './store'
import {clock} from './clock'

const table=new Map<string,Outline>()
const preparing=new Map<string,Character>()
const failed=new Set<string>()
let scheduled=false,inUse=false,used=0
let generation=0
const allocation=(v:Glyph)=>v.d.length*5+(v.raster?.byteLength||0)*2+384
const ready=new WeakMap<Clip,{size:string;version:number}>()
function contours(g:Glyph):Outline{
 let rasterEl:HTMLCanvasElement|undefined
 if(g.raster&&g.sw&&g.sh){
   rasterEl=document.createElement('canvas')
   rasterEl.width=g.sw;rasterEl.height=g.sh
   rasterEl.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(g.raster),g.sw,g.sh),0,0)
 }
 return {...g,path:g.d?new Path2D(g.d):undefined,rasterEl}
}
export function primeLetters(c:Clip,w:number,h:number){
 const old=ready.get(c),size=w+'-'+h
 if(old?.size===size&&old.version===generation)return table
 let found=true
 for(const [k,x] of characters(c,w,h)){
    if(table.has(k))continue
    found=false
    if(!failed.has(k))preparing.set(k,x)
 }
 if(found){
    ready.set(c,{size,version:generation})
    return table
 }
 if(!inUse&&!scheduled&&preparing.size){scheduled=true;queueMicrotask(pump)}
}
async function pump(){
 scheduled=false
 if(inUse||!preparing.size)return
 const next:[string,Character][]=[]
 let chars=0
 for(const row of preparing){
   if(chars+row[1].text.length>10000||next.length>=112)break
   next.push(row);chars+=row[1].text.length
 }
 inUse=true
 try{
   const batch=await call<Glyph[]>('font-sheet',{cells:next.map(x=>x[1])})
   for(const [i,g] of batch.entries()){
     const id=next[i][0]
     table.set(id,contours(g));used+=allocation(g)
   }
   if(used>40*1024**2){
     generation++
     while(used>32*1024**2&&table.size>1024){
       const [key,v]=table.entries().next().value!
       table.delete(key)
       used-=allocation(v)
     }
   }
 }catch(e){
   for(const [key] of next)failed.add(key)
   toast('无法生成排版轮廓，预览暂用普通字体。'+(e as Error).message,true)
 }finally{
   inUse=false
   for(const [name] of next)preparing.delete(name)
   if(preparing.size&&!scheduled){scheduled=true;queueMicrotask(pump)}
   clock.paint()
 }
}
