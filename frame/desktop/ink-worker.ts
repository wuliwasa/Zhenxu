import {parentPort} from 'node:worker_threads'
import path from 'node:path'
import {type Character,type Outline,type Glyph,characters,paintLetters} from '../core/stage-text'
import {type Clip,assert,end,atKey,clamp} from '../core/model'
import {controlledKey,running} from '../core/control'
import {useFamily} from './fonts'
import {usesKinetic} from '../core/kinetic'

let api:any
function addon(){
 if(!api){
    api=require(path.resolve(__dirname,'../node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node'))
    api.GlobalFonts.enableSystemFonts()
 }
 return api
}
/** Generate outlines locally from installed typefaces. No fonts or glyph
 * outlines are embedded in a project or copied into an editing command. */
function shape(q:Character):Glyph{
 const {SVGCanvas,CanvasElement}=addon()
 const name=useFamily(api,q.font,q.bold)
 const buf=new SVGCanvas(2048,2048,1),g=buf.getContext('2d')
 const font=(q.italic?'italic ':'')+(q.bold?'bold ':'')+'512px "'+name+'","Microsoft YaHei","Segoe UI Emoji",sans-serif'
 g.font=font;g.textBaseline='alphabetic'
 g.fillText(q.text,512,1024)
 const stats=g.measureText(q.text)
 const svg=buf.getContent().toString('utf8')
 const d=Array.from(svg.matchAll(/<path\b[^>]*?\sd="([^"]*)"/g) as IterableIterator<RegExpMatchArray>,x=>x[1]).join(' ')
 const v:Glyph={w:stats.width,baseline:(stats.fontBoundingBoxAscent-stats.fontBoundingBoxDescent)/2,d}
 if(!Number.isFinite(v.baseline))v.baseline=185
 if(q.text.trim()&&(!d.trim()||svg.includes('transform='))){
    const edge=192
    const raster=new CanvasElement(edge,edge),ctx=raster.getContext('2d')
    ctx.scale(edge/768,edge/768)
    ctx.font=font;ctx.textBaseline='alphabetic';ctx.fillStyle='#ffffff'
    ctx.fillText(q.text,128,512)
    v.d='';v.raster=new Uint8Array(ctx.getImageData(0,0,edge,edge).data)
    v.sw=v.sh=edge
 }
 return v
}
export function fontSheet(cells:Character[]){
 const out:Glyph[]=[]
 let mem=0
 for(const c of cells){
   const glyph=shape(c)
   mem+=glyph.raster?.byteLength||glyph.d.length
   assert(mem<32*1024*1024,'彩色符号或字形过多，请分开制作。')
   out.push(glyph)
 }
 return out
}
function toPath(g:Glyph):Outline{
 const {CanvasElement,Path,ImageData}=addon()
 let rasterEl
 if(g.raster&&g.sw&&g.sh){
   rasterEl=new CanvasElement(g.sw,g.sh)
   rasterEl.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(g.raster),g.sw,g.sh),0,0)
 }
 return {...g,path:g.d?new Path(g.d):undefined,rasterEl}
}
/** Evict only between complete paint calls. A glyph in the current line must
 * not disappear when another glyph pushes the cache over its budget. */
function outlines(w:number,h:number){
 const table=new Map<string,Outline>()
 const shapes=new Map<string,Character>()
 let bytes=0
 return (c:Clip)=>{
    shapes.clear()
    characters(c,w,h,shapes)
    if(table.size+shapes.size>12000||bytes>64*1024**2){table.clear();bytes=0}
    let active=0
    for(const [key,cell] of shapes){
       if(!table.has(key)){
          const glyph=shape(cell)
          bytes+=glyph.d.length*5+(glyph.raster?.byteLength||0)*2+384
          table.set(key,toPath(glyph))
       }
       const glyph=table.get(key)!
       active+=glyph.d.length*2+(glyph.raster?.byteLength||0)
       assert(active<48*1024**2,'文字片段的字形占用过大，请拆成几条或减少不同的彩色符号。')
    }
    return table
 }
}
export type LetterTrack={w:number;h:number;base?:{w:number;h:number};first:number;stop:number;clips:Clip[]}
export function textFeed(data:LetterTrack&{shared:SharedArrayBuffer}){
 const {w,h,first,stop,clips}=data
 const {CanvasElement}=addon()
 const canvas=new CanvasElement(w,h)
 const ctx=canvas.getContext('2d') as CanvasRenderingContext2D
 const out=new Uint8Array(data.shared)
 const glyphs=outlines(data.base?.w??w,data.base?.h??h)
 let table:Map<string,Outline>|undefined
 let last:Clip|undefined
 const pending=clips.map((c,i)=>({c,i,still:!usesKinetic(c)&&!c.keys.length&&!c.reveal&&!c.fadeIn&&!c.fadeOut&&!running(c)&&(!c.style?.light||c.style.light==='none')})).sort((a,b)=>a.c.start-b.c.start)
 let cursor=0,active:typeof pending=[]
 let frame=first
 const draw=()=>{
    try{
       const prior=active.length
       active=active.filter(v=>end(v.c)>frame)
       let changed=prior!==active.length||frame===first
       while(cursor<pending.length&&pending[cursor].c.start<=frame){
          active.push(pending[cursor]);cursor++;changed=true
       }
       if(changed)active.sort((a,b)=>a.i-b.i)
       // The consumer acknowledges each frame before the next call. Reuse
       // unchanged pixels for static lines and for the gaps between captions.
       if(!active.length){if(changed)out.fill(0)}
       else if(changed||active.some(v=>!v.still)){
          ctx.clearRect(0,0,w,h)
          for(const {c} of active){
            const t=frame-c.start
            if(last!==c){table=glyphs(c);last=c}
            paintLetters(ctx,c,w,h,controlledKey({w,h},c,t,atKey(c,t)),t,table!,data.base)
          }
          out.set(ctx.getImageData(0,0,w,h).data)
       }
       parentPort!.postMessage({frame:frame++})
       if(frame>=stop)parentPort!.close()
    }catch(e){
       parentPort!.postMessage({error:(e as Error).message})
       parentPort!.close()
    }
 }
 parentPort!.on('message',draw)
 draw()
}

export type LetterInspection={
 id:string;x:number;y:number;size:number;frames:number;rounds:number;before:number;loss:number;dark:boolean;first?:number
}
type ReviewRequest={clips:Clip[];w:number;h:number;rounds:number;move:boolean;shrink:boolean}
export function sampleLetterBounds({clips,w,h,rounds,move,shrink}:ReviewRequest,progress:(v:number)=>void){
 const {CanvasElement}=addon(),glyphs=outlines(w,h)
 const ratio=Math.min(1,(clips.length>120?352:540)/Math.max(w,h))
 const nw=Math.round(w*ratio),nh=Math.round(h*ratio)
 const pw=Math.ceil(nw*.45),ph=Math.ceil(nh*.45),width=nw+pw*2,height=nh+ph*2
 const plate=new CanvasElement(width,height),g=plate.getContext('2d') as CanvasRenderingContext2D
 const inspect=(c:Clip,table:Map<string,Outline>,times:number[])=>{
    // Preserve the exact line breaks of the delivery canvas. Measure an
    // expanded crop, excluding soft glow, motion blur and background boxes.
    let x0=width,y0=height,x1=-1,y1=-1,loss=0,total=0,first:number|undefined
    for(const t of times){
       g.clearRect(0,0,width,height)
       g.save();g.translate(pw,ph);g.scale(nw/w,nh/h)
       paintLetters(g,c,w,h,controlledKey({w,h},c,t,atKey(c,t)),t,table)
       g.restore()
       const v=g.getImageData(0,0,width,height).data
       for(let k=3;k<v.length;k+=4){
          if(v[k]<40)continue
          const i=k>>2,x=i%width-pw,y=Math.floor(i/width)-ph
          if(x<0||y<0||x>=nw||y>=nh){loss++;first??=c.start+t}
          total++
          if(x<x0)x0=x
          if(x>x1)x1=x
          if(y<y0)y0=y
          if(y>y1)y1=y
       }
    }
    return {x0,y0,x1,y1,first,loss:total?loss/total:1,dark:!total}
 }
 return clips.map((src,i):LetterInspection=>{
   const c:Clip={...src,style:{...src.style!,box:0,shade:0},kinetic:{...src.kinetic!,glow:0,shadow:0,stack:src.kinetic!.stack.map(a=>({...a,blur:0}))}}
   const table=glyphs(c)
   const marks=c.caption?[.08,.31,.58,.82,.96]:[0,.06,.12,.2,.33,.5,.67,.8,.9,.97,1]
   const times=Array.from(new Set(marks.map(x=>Math.round(x*(c.len-1)))))
   let check=inspect(c,table,times)
   let count=0
   const before=check.loss
   // Never move a tracked or animated layer's anchor, or its keyframes.
   if(!c.keys.length&&!c.bindings?.length&&!c.rig&&(move||shrink))for(let j=0;j<rounds&&check.loss>0;j++){
      const {x0,x1,y0,y1}=check
      const factor=check.dark?1:shrink?Math.min(1,nw*.93/(x1-x0+1),nh*.9/(y1-y0+1)):1
      const adjust=(lo:number,hi:number,n:number,u:number)=>{
        if(!move)return u
        if(check.dark)return clamp(u,.16,.84)
        const a=lo*factor+u*n*(1-factor),b=(hi+1)*factor+u*n*(1-factor)
        const delta=a<n*.024?n*.024-a:b>n*.976?n*.976-b:0
        return clamp(u+delta/n,0,1)
      }
      const prev={x:c.x,y:c.y,size:c.style!.size}
      c.x=adjust(x0,x1,nw,c.x);c.y=adjust(y0,y1,nh,c.y)
      if(factor<1)c.style!.size=Math.max(.009,c.style!.size*factor*.97)
      if(prev.x===c.x&&prev.y===c.y&&prev.size===c.style!.size)break
      const after=inspect(c,table,times)
      if(after.loss>=check.loss){
         c.x=prev.x;c.y=prev.y;c.style!.size=prev.size;break
      }
      count++;check=after
   }
   if((i+1)%16===0)progress((i+1)/clips.length)
   return {id:c.id,x:c.x,y:c.y,size:c.style!.size,frames:times.length,rounds:count,before,loss:check.loss,dark:check.dark,first:check.first}
 })
}
