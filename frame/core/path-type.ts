
import {clamp} from './model'
import type {Pose} from './stage'
import type {StrokePath} from './vector-draw'

import {openNames} from './fonts'
export const pathFonts={...openNames,'Microsoft YaHei':'微软雅黑',SimHei:'黑体',SimSun:'宋体',KaiTi:'楷体',FangSong:'仿宋','Microsoft JhengHei':'微软正黑体',Arial:'Arial','Arial Black':'Arial Black',Georgia:'Georgia',Consolas:'Consolas','Times New Roman':'Times New Roman','Segoe UI':'Segoe UI'}
export const wordFit={shrink:'超出时缩小',natural:'原始字宽',spread:'均匀铺开'}
export const wordAlign={start:'起点',center:'居中',end:'终点'}
export const wordAngle={tangent:'沿切线',inside:'朝内',fixed:'保持水平'}
export const wordIntro={none:'整字',fade:'渐显',rise:'升起',scale:'缩放',spin:'翻转'}
export type Lettering={
 text:string;font:keyof typeof pathFonts;size:number;bold:boolean;fill:string;stroke:string;weight:number
 gap:number;baseline:number;align:keyof typeof wordAlign;anchor:number;fit:keyof typeof wordFit;angle:keyof typeof wordAngle
 reverse:boolean;drawPath:boolean;intro:keyof typeof wordIntro;range:number
}
export const lettering=(text='沿途的风景',patch:Partial<Lettering>={}):Lettering=>({
 text,font:'Microsoft YaHei',size:112,bold:true,fill:'#fdf2cd',stroke:'#111a2b',weight:0,gap:12,baseline:0,
 align:'center',anchor:.5,fit:'shrink',angle:'tangent',reverse:false,drawPath:false,intro:'fade',range:2,...patch
})
const member=(o:object,n:string)=>typeof n==='string'&&Object.hasOwn(o,n)
const range=(n:number,lo:number,hi:number)=>Number.isFinite(n)&&n>=lo&&n<=hi
export function validLettering(a:Lettering){
 return !!a&&typeof a.text==='string'&&a.text.trim().length>0&&a.text.length<=256&&!/[\x00-\x1f\x7f]/.test(a.text)&&member(pathFonts,a.font)&&
   range(a.size,1,1200)&&range(a.gap,-400,1000)&&range(a.baseline,-3000,3000)&&range(a.weight,0,256)&&
   [a.fill,a.stroke].every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))&&[a.bold,a.reverse,a.drawPath].every(b=>typeof b==='boolean')&&
   member(wordFit,a.fit)&&member(wordAngle,a.angle)&&member(wordAlign,a.align)&&member(wordIntro,a.intro)&&
   range(a.anchor,-5,5)&&range(a.range,1,64)
}
let breaker:Intl.Segmenter|undefined
export function graphemes(text:string){
 breaker??=new Intl.Segmenter('zh',{granularity:'grapheme'})
 return Array.from(breaker.segment(text),q=>q.segment)
}
export type Glyph={text:string;offset:number;width:number}
export type Line={glyphs:Glyph[];scale:number;width:number}
type Measure=(t:string)=>number
/** Advance widths include spaces. A Unicode grapheme stays intact during a reveal.
 * Letter spacing, the baseline and offsets are in design units, never canvas pixels. */
export function makeLine(data:Lettering,length:number,closed:boolean,measure:Measure):Line{
 const glyphs=graphemes(data.text).map(text=>({text,width:Math.max(.01,measure(text)),offset:0}))
 const n=glyphs.length,gaps=Math.max(0,n-(closed?0:1))
 const span=glyphs.reduce((s,k)=>s+k.width,0)
 let gap=Math.max(-.88*Math.min(...glyphs.map(k=>k.width)),data.gap)
 if(data.fit==='spread'&&gaps>0)gap=Math.max(0,(length-span)/gaps)
 const width=span+gap*gaps
 const scale=data.fit==='natural'?1:Math.min(1,length/Math.max(.001,width))
 let start=(data.align==='start'?0:data.align==='end'?-width:-width*.5)+(closed?gap*.5:0)
 for(const g of glyphs){g.offset=(start+g.width*.5)*scale;start+=g.width+gap}
 return {glyphs,scale,width:width*scale}
}
const unit=(t:number)=>t-Math.floor(t)
const smooth=(x:number)=>{x=clamp(x,0,1);return x*x*(3-2*x)}
export function revealLetter(data:Lettering,i:number,n:number,start:number,end:number){
 if(Math.abs(start-end)<1e-8)return 0
 if(Math.abs(end-start)>.999999)return 1
 const edge=data.intro==='none'?1:Math.min(n,data.range)
 const a=start*(n+edge-1),b=end*(n+edge-1)
 const head=clamp((b-i)/edge,0,1),tail=clamp((i+edge-a)/edge,0,1)
 const opacity=start>end?Math.max(head,tail):Math.min(head,tail)
 return data.intro==='none'?Number(opacity>=.5):smooth(opacity)
}
type OnPath=(path:StrokePath,t:number)=>[number,number]
type Metrics={font:string;memo:Map<string,number>}
const widths=new WeakMap<object,Metrics>()
export const clearTypeMetrics=(row:Lettering)=>widths.delete(row)
export function drawPathType(g:CanvasRenderingContext2D,path:StrokePath,at:OnPath,data:Lettering,p:Pose,alpha:number){
 const {length,closed}=path
 if(length<.001||Math.abs(p.end-p.start)<.000001||!data.text.trim())return
 g.save()
 g.font=(data.bold?'bold ':'')+data.size+'px "'+data.font+'"'
 const cache=widths.get(data)||{font:g.font,memo:new Map()}
 if(!widths.has(data))widths.set(data,cache)
 if(cache.font!==g.font){cache.font=g.font;cache.memo.clear()}
 const line=makeLine(data,length,closed,t=>{
    const hit=cache.memo.get(t)
    if(hit!==undefined)return hit
    const w=g.measureText(t).width
    cache.memo.set(t,w)
    return w
 })
 if(line.scale<.0001){g.restore();return}
 g.textAlign='center';g.textBaseline='middle';g.fillStyle=data.fill;g.strokeStyle=data.stroke
 g.setLineDash([]);g.lineJoin='round';g.lineWidth=data.weight*2||1
 const sign=data.reverse?-1:1
 const locate=(z:number)=>at(path,closed?unit(z):clamp(z,0,1))
 for(let i=0;i<line.glyphs.length;i++){
   const glyph=line.glyphs[i]
   if(!glyph.text.trim())continue
   const k=revealLetter(data,i,line.glyphs.length,p.start,p.end)
   if(k<.001)continue
   const t=data.anchor+p.offset+sign*glyph.offset/length
   if(!closed&&(t<0||t>1))continue
   const [x,y]=locate(t)
   const dt=Math.min(.035,Math.max(.00001,(glyph.width*line.scale*.2)/length))
   const [ax,ay]=locate(t-dt*sign),[bx,by]=locate(t+dt*sign)
   const theta=Math.atan2(by-ay,bx-ax),normal=data.baseline+(data.intro==='rise'?(1-k)*data.size*.8:0)
   let phi=data.angle==='fixed'?0:theta+(data.angle==='inside'?Math.PI:0)
   if(data.intro==='spin')phi-=(1-k)*Math.PI
   const scale=line.scale*(data.intro==='scale'?.2+.8*k:1)
   g.save()
   g.globalAlpha=alpha*k
   g.translate(x-Math.sin(theta)*normal,y+Math.cos(theta)*normal)
   g.rotate(phi);g.scale(scale,scale)
   if(data.weight>0)g.strokeText(glyph.text,0,0)
   g.fillText(glyph.text,0,0)
   g.restore()
 }
 g.restore()
}
