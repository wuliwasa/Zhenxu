import {type Style,type Clip,type Key,clamp,fades} from './model'
import type {LayerBox} from './canvas-layout'
import {type KineticLayer,type Kinetic,weight,emptyInk,usesKinetic} from './kinetic'
import {clipCues,letters,evenCues,type RunMark,usualAccent} from './typography'
import {layoutText} from './caption'
import {paintPlate,secondScale} from './nameplate-art'

export type Character={font:string;bold:boolean;italic:boolean;text:string}
export type Glyph={w:number;baseline:number;d:string;raster?:Uint8Array;sw?:number;sh?:number}
export type Outline=Glyph&{path?:Path2D;rasterEl?:CanvasImageSource}
export const letterId=(c:Character)=>[c.font,c.bold?1:0,c.italic?1:0,c.text].join('|')
type Token=Character&{from:number;to:number;empty:boolean;line:number;word:number;light?:[number,number];step:number;glyph:number;mark?:RunMark}
export type Typeset={data:Token[][];letters:number;lines:number;words:number;steps:number}
function wordsAt(text:string){
 return evenCues(text,Math.max(1,text.length))
}
type Cached={types:Typeset;lines:string[];content:string;duration:number;family:string;bold:boolean;italic?:boolean;marks?:Clip['marks'];cues?:Clip['cues']}
const storage=new WeakMap<Clip,Cached>()
const sizes=new WeakMap<Clip,{text?:string;w:number;h:number;size?:number;tracking?:number;plate?:string;line?:number;layout:ReturnType<typeof layoutText>}>()
type Resolution={w:number;h:number}
function arrange(c:Clip,w:number,h:number){
 const old=sizes.get(c),size=c.style?.size,tracking=c.style?.spacing,plate=c.kinetic?.off?undefined:c.kinetic?.plate,line=c.kinetic?.line
 if(old&&old.text===c.text&&old.w===w&&old.h===h&&old.size===size&&old.tracking===tracking&&old.plate===plate&&old.line===line)return old.layout
 const layout=layoutText(c,w,h)
 sizes.set(c,{text:c.text,w,h,size,tracking,plate,line,layout})
 return layout
}
/** Font metrics are based on Unicode graphemes, keeping combining accents
 * and joined emoji together. Punctuation stays with the closest previous word. */
export function typeset(c:Clip,lines:string[]):Typeset{
 const prev=storage.get(c),text=c.text||'',sty=c.style!,marks=c.marks||[],duration=c.typeTime?.duration||c.len
 if(prev&&prev.content===text&&prev.duration===duration&&prev.family===sty.font&&prev.bold===sty.bold&&prev.italic===sty.italic&&prev.marks===c.marks&&prev.cues===c.cues&&
   (prev.lines===lines||prev.lines.length===lines.length&&prev.lines.every((q,i)=>q===lines[i])))return prev.types
 const words=wordsAt(text),cues=clipCues(c)
 let pos=0,wi=0,ci=0,mi=0,step=-1,glyph=0
 const data=lines.map((value,line)=>{
   const k=Math.max(pos,text.indexOf(value,pos))
   pos=k
   if(line)step++
   return letters(value).map((u):Token=>{
     const from=pos,to=pos+u.length
     pos=to;step++
     while(wi+1<words.length&&words[wi+1].from<=from)wi++
     while(ci<cues.length&&cues[ci].to<=from)ci++
     while(mi<marks.length&&marks[mi].to<=from)mi++
     const mark=marks[mi]?.from<=from?marks[mi]:undefined
     const cue=cues[ci],empty=!u.trim()
     const light:[number,number]|undefined=cue&&cue.from<to?[cue.at,cue.end]:undefined
     return {font:sty.font,text:u,line,mark,empty,from,to,glyph:empty?-1:glyph++,word:wi,light,step,
       bold:mark?.bold??sty.bold,italic:mark?.italic??!!sty.italic}
   })
 })
 const result={data,letters:glyph,lines:lines.length,words:Math.max(1,words.length),steps:step+1}
 storage.set(c,{types:result,lines,content:text,duration,family:sty.font,bold:sty.bold,italic:sty.italic,marks:c.marks,cues:c.cues})
 return result
}
export function characters(c:Clip,w:number,h:number,output=new Map<string,Character>()){
 const {lines}=arrange(c,w,h)
 for(const row of typeset(c,lines).data)for(const x of row){
   const key=letterId(x)
   if(!output.has(key))output.set(key,{text:x.text,font:x.font,bold:x.bold,italic:x.italic})
 }
 return output
}

type Zone={x:number;y:number;w:number;h:number}
type Field={token:Token;form:Outline;z:Zone;distance:number;list:{v:number;box:Zone}[]}
const degrees=Math.PI/180
const mix=(a:string,b:string,r:number)=>{
 if(r<=0)return a
 if(r>=1)return b
 const q=parseInt(a.slice(1),16),t=parseInt(b.slice(1),16)
 return '#'+[16,8,0].map(shift=>Math.round(((q>>shift)&255)*(1-r)+((t>>shift)&255)*r).toString(16).padStart(2,'0')).join('')
}
function union(a:Zone|undefined,z:Zone){
 if(!a)return {...z}
 const x=Math.min(a.x,z.x),y=Math.min(a.y,z.y)
 return {x,y,w:Math.max(a.x+a.w,z.x+z.w)-x,h:Math.max(a.y+a.h,z.y+z.h)-y}
}
const plainInk=emptyInk()
export function field(c:Clip,w:number,h:number,f:number,table:Map<string,Outline>,base?:Resolution){
 const layout=arrange(c,base?.w??w,base?.h??h)
 const size=layout.size*(base?Math.min(w/base.w,h/base.h):1),lines=layout.lines
 const k=usesKinetic(c)?c.kinetic!:plainInk,data=typeset(c,lines)
 const st=c.style!,time=f+(c.typeTime?.offset||0),duration=c.typeTime?.duration||c.len
 const anchor=st.align==='center'?.5:st.align==='right'?1:0
 const units=data.data,lh=k.line*size,small=k.plate?secondScale(k.plate):1,th=lh*(1+(units.length-1)*small)
 const layer=k.stack.filter(x=>!x.off)
 const spans:Zone[]=[],words:Zone[]=[],cells:Field[]=[]
 let widest=0
 const maxStep=c.reveal?Math.ceil((time+1)/c.reveal*data.steps):Infinity
 for(const [line,row] of units.entries()){
   const begin=cells.length,em=size*(line?small:1),y=(line?1+(line-.5)*small:.5)*lh-th*.5
   let x=0
   for(const t of row){
     const form=table.get(letterId(t))
     if(!form)throw Error('字形尚未准备就绪')
     const width=form.w*em/512
     const z={x,y:y-em/2,w:width,h:em}
     let gap=st.spacing||0
     const list=layer.map(a=>{
       const [index,count]=a.unit==='letter'?[t.glyph,data.letters]:a.unit==='word'?[t.word,data.words]:a.unit==='line'?[line,data.lines]:[0,1]
       const v=weight(a,time,duration,index,count,t.light)
       if(a.tracking&&v)gap+=a.tracking*v
       return {v,box:z}
     })
     cells.push({token:t,form,z,distance:x/size*512,list})
     x+=width+(t===row.at(-1)?0:clamp(gap,-3,15)*em)
   }
   const span=spans[line]={x:-x*anchor,y:y-em*.5,w:x,h:em}
   for(let i=begin;i<cells.length;i++){
      const r=cells[i]
      r.z.x+=span.x
      if(!r.token.empty)words[r.token.word]=union(words[r.token.word],r.z)
   }
   widest=Math.max(widest,x)
 }
 const all={x:-widest*anchor,y:-th*.5,w:widest,h:th}
 for(const r of cells){
    if(r.token.empty)continue
    for(const [i,a] of layer.entries()){
       if(a.unit==='word')r.list[i].box=words[r.token.word]||r.z
       if(a.unit==='line')r.list[i].box=spans[r.token.line]
       if(a.unit==='all')r.list[i].box=all
    }
 }
 return {cells,layer,all,time,duration,maxStep,size,anchor,st,k}
}
function animate(g:CanvasRenderingContext2D,a:KineticLayer,v:number,b:Zone,em:number){
 const [px,py]=a.origin,x=b.x+px*b.w/100,y=b.y+py*b.h/100
 const r=a.turn*v*degrees,hx=a.pitch*v*degrees,hy=a.yaw*v*degrees
 const skew=Math.tan(degrees*clamp(a.skew*v,-85,85))
 const sx=1+(a.sx/100-1)*v,sy=1+(a.sy/100-1)*v
 g.translate(x+a.dx*em*v,y+a.dy*em*v)
 if(r)g.rotate(r)
 if(hx||hy)g.transform(Math.cos(hy),0,Math.sin(hx)*Math.sin(hy),Math.cos(hx),0,0)
 if(skew)g.transform(1,0,skew,1,0,0)
 g.scale(sx,sy)
 g.translate(-x,-y)
}
function bodyColor(g:CanvasRenderingContext2D,k:Kinetic,f:number,q:Field,width:number,ink:string,amount:number,tint:string){
 if(k.paint==='flat'||k.paint==='outline')return ink
 const angle=k.angle*degrees
 const x=Math.cos(angle)*256,y=Math.sin(angle)*256
 const mid=512+q.form.w*.5,cy=1024-q.form.baseline
 const t=mix(k.top,tint,amount),b=mix(k.bottom,tint,amount)
 if(k.paint==='shine'){
   const extent=Math.max(512,width)
   const beam=extent*.25+200
   const u=((f%k.cycle+k.cycle)%k.cycle)/k.cycle
   const rx=(Math.cos(angle)<0?1-u:u)*(extent+2*beam)-beam-q.distance
   const px=512+rx
   const gl=g.createLinearGradient(px-x*beam/256,cy-y*beam/256,px+x*beam/256,cy+y*beam/256)
   gl.addColorStop(0,t);gl.addColorStop(.45,b);gl.addColorStop(.5,mix('#ffffff',tint,amount));gl.addColorStop(.55,b);gl.addColorStop(1,t)
   return gl
 }
 const grad=g.createLinearGradient(mid-x,cy-y,mid+x,cy+y)
 grad.addColorStop(0,t);grad.addColorStop(1,b);return grad
}

export function paintLetters(g:CanvasRenderingContext2D,c:Clip,w:number,h:number,key:Key,f:number,table:Map<string,Outline>,base?:Resolution):LayerBox{
 const {cells,layer,all,time,maxStep,size,anchor,st,k}=field(c,w,h,f,table,base)
 const fade=fades(c,f)
 const x=(key.x+fade.slide)*w,y=key.y*h,scale=key.scale*fade.zoom,r=key.rotation*degrees
 const pad=k.plate?.36*size:st.box?.2*size:0
 const baseAlpha=clamp(key.opacity*fade.alpha,0,1)
 const box:LayerBox={cx:x,cy:y,w:(all.w+2*pad)*scale,h:(all.h+pad*.6)*scale,r,id:c.id,t:'text',anchor:(all.w*anchor+pad)/Math.max(.01,all.w+2*pad)}
 if(!baseAlpha||!scale)return box
 const accent=st.light&&st.light!=='none'?st.accent||usualAccent:''
 g.save()
 if(fade.wipe<1){g.beginPath();g.rect(0,0,w*fade.wipe,h);g.clip()}
 g.translate(x,y);g.rotate(r);g.scale(scale,scale)
 if(k.plate)paintPlate(g,k.plate,all,size,time,c.typeTime?.duration||c.len,baseAlpha,k.rim,k.stack[0]?.length||10)
 else if(st.box){
   g.globalAlpha=baseAlpha*st.box;g.fillStyle=st.bg
   g.fillRect(all.x-pad,all.y-pad*.3,all.w+2*pad,all.h+pad*.6)
 }
 g.lineJoin='round'
 const side=k.direction*degrees,shadow=(k.shadow||(!st.box?st.shade:0)||0)*scale*size
 const strength=k.glow*size*scale
 const copies=Math.min(28,Math.ceil(k.depth*size*scale*.78))
 const dx=k.depth*512*Math.cos(side)/Math.max(1,copies),dy=k.depth*512*Math.sin(side)/Math.max(1,copies)
 for(const q of cells){
   const a=q.token,glyph=q.form
   if(a.empty||a.step>=maxStep||!glyph.path&&!glyph.rasterEl)continue
   let alpha=baseAlpha,blur=0,m=0
   const active=accent&&a.light&&time>=a.light[0]&&(time<a.light[1]||st.light==='sweep')
   let ink=active?accent:a.mark?.fill||(k.plate&&a.line?st.accent:undefined)||st.fill,last=ink
   g.save()
   // Apply the first animator before the second, in title coordinates.
   for(let j=layer.length-1;j>=0;j--){
     const v=q.list[j].v
     if(Math.abs(v)<1e-8)continue
     const part=layer[j]
     alpha*=clamp(1+v*(part.opacity*.01-1),0,1)
     if(alpha<=.0001)break
     blur+=Math.abs(v)*part.blur
     animate(g,part,v,q.list[j].box,size)
   }
   if(alpha<=.0001){g.restore();continue}
   for(let j=0;j<layer.length;j++){
      const b=clamp(layer[j].mix*q.list[j].v*.01,0,1)
      if(b>0){ink=mix(ink,layer[j].color,b);last=layer[j].color;m=b}
   }
   g.globalAlpha=alpha
   const z=q.z
   g.translate(z.x,z.y+z.h/2)
   g.scale(z.h/512,z.h/512)
   g.translate(-512,-1024+glyph.baseline)
   if(blur>0)g.filter='blur('+Math.max(.2,Math.min(70,blur*size*scale)).toFixed(2)+'px)'
   if(glyph.path){
     const path=glyph.path
     if(shadow>0){
       g.save();g.translate(shadow*512/(size*scale),shadow*512/(size*scale))
       g.fillStyle=st.bg;g.globalAlpha=alpha*.64;g.fill(path);g.restore()
     }
     if(copies&&k.paint!=='outline'){
       g.fillStyle=k.side
       g.save()
       g.translate(copies*dx,copies*dy)
       for(let depth=0;depth<copies;depth++){g.fill(path);g.translate(-dx,-dy)}
       g.restore()
     }
     if(strength){
       g.shadowColor=k.rim;g.shadowBlur=Math.min(160,strength)
       g.shadowOffsetX=0;g.shadowOffsetY=0
     }
     const fill=k.plate&&a.line?ink:bodyColor(g,k,time,q,all.w/size*512,ink,m,last)
     if(st.stroke||k.paint==='outline'){
        g.strokeStyle=k.paint==='outline'?fill:st.outline
        g.lineWidth=k.paint==='outline'?Math.max(8,Math.min(32,st.stroke*512)):2*512*st.stroke
        g.stroke(path)
        if(strength)g.shadowColor='rgba(0,0,0,0)'
     }
     if(k.paint!=='outline'){
        g.fillStyle=fill;g.fill(path)
     }
   }else if(glyph.rasterEl){
     g.drawImage(glyph.rasterEl,512-128,1024-512,768,768)
   }
   if(a.mark?.underline??st.underline){g.fillStyle=ink;g.fillRect(512,1076,q.form.w,24)}
   g.restore()
 }
 g.restore()
 return box
}
