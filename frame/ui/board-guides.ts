
import {clamp} from '../core/model'
import {type LayerBox,type Mode,type Lines,type SnapFrame,type XY,type Extent,joint,corners,turnKnob} from '../core/canvas-layout'
export const grids={off:'无',third:'九宫格',phi:'黄金分割',four:'四等分',ten:'十等分'}
export const alignModes={selection:'选区',frame:'画框',title:'字幕安全框',last:'最后选中层'}
export type GuideSet=Lines&{visible:boolean;magnet:boolean;grid:keyof typeof grids;mode:Mode;locked:boolean;layers:boolean;color:string}
export type Indication={line?:SnapFrame;message?:string;point?:XY}
export const baseGuides=():GuideSet=>({x:[],y:[],visible:true,magnet:true,grid:'off',mode:'selection',locked:false,layers:true,color:'#45ddf8'})
const storageKey=(id:string)=>'zx-guides-v1-'+id
export function readGuides(id:string){
 const d=baseGuides()
 try{
   const g:GuideSet=JSON.parse(localStorage.getItem(storageKey(id))||'null')
   if(!g)return d
   for(const k of ['visible','magnet','locked','layers'] as const)if(typeof g[k]==='boolean')d[k]=g[k]
   for(const k of ['x','y'] as const)if(Array.isArray(g[k]))d[k]=g[k].filter(t=>Number.isFinite(t)&&t>=0&&t<=1).slice(0,32)
   if(Object.hasOwn(grids,g.grid))d.grid=g.grid
   if(Object.hasOwn(alignModes,g.mode))d.mode=g.mode
   if(/^#[a-f0-9]{6}$/i.test(g.color))d.color=g.color
 }catch{}
 return d
}
export function saveGuides(id:string,g:GuideSet){
 try{localStorage.setItem(storageKey(id),JSON.stringify(g))}catch{}
}
function gridStops(k:GuideSet['grid']){
 if(k==='phi')return [.38196601125,.61803398875]
 const n=k==='off'?1:k==='third'?3:k==='four'?4:10
 return Array.from({length:n-1},(_,i)=>(i+1)/n)
}
export function effectiveLines(g:GuideSet):Lines{
 const divisions=gridStops(g.grid)
 return g.visible?{x:g.x.concat(divisions),y:g.y.concat(divisions)}:{x:[],y:[]}
}
export function nearGuide(cfg:GuideSet,p:XY,view:Extent,px:number){
 if(cfg.locked||!cfg.visible)return
 let d=4*px,found:{axis:'x'|'y';i:number}|undefined
 for(const axis of ['x','y'] as const)cfg[axis].forEach((v,i)=>{
   const test=Math.abs(v*(axis==='x'?view.w:view.h)-p[axis])
   if(test<d){d=test;found={axis,i}}
 })
 return found
}
function segment(g:CanvasRenderingContext2D,a:XY,b:XY){
 g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);g.stroke()
}
export function drawLayers(g:CanvasRenderingContext2D,canvas:HTMLCanvasElement,boxes:LayerBox[],cfg:GuideSet,info?:Indication){
 const w=canvas.width,h=canvas.height,scaleX=g.canvas.width/w,scaleY=g.canvas.height/h
 const px=w/Math.max(1,g.canvas.clientWidth)
 g.save();g.scale(scaleX,scaleY)
 const hair=1/Math.min(scaleX,scaleY)
 if(cfg.visible){
   const guide=(x:number,y:number)=>segment(g,{x,y},{x,y:h})
   g.lineWidth=hair;g.strokeStyle=cfg.color+'7a';g.setLineDash([4*px,5*px])
   for(const t of gridStops(cfg.grid)){guide(t*w,0);segment(g,{x:0,y:t*h},{x:w,y:t*h})}
   g.setLineDash([]);g.strokeStyle=cfg.color+'e8'
   for(const x of cfg.x)guide(x*w,0)
   for(const y of cfg.y)segment(g,{x:0,y:y*h},{x:w,y:y*h})
 }
 const stroke=(b:LayerBox)=>{
   const poly=corners(b)
   g.beginPath()
   for(const p of poly)g.lineTo(p.x,p.y)
   g.closePath();g.stroke()
 }
 if(boxes.length){
   if(boxes.length>1){
     g.strokeStyle='#97fbe69c';g.lineWidth=hair;g.setLineDash([3*px,3*px])
     for(const b of boxes)stroke(b)
     g.setLineDash([])
   }
   const b=joint(boxes),knob=turnKnob(b,{w,h},px),p={x:b.cx,y:b.cy}
   g.lineWidth=1.35*px;g.strokeStyle='#89f4d3';g.fillStyle='#fbfffe';stroke(b)
   if(knob){
     segment(g,knob.from,knob.to)
     g.beginPath();g.arc(knob.to.x,knob.to.y,4.3*px,0,2*Math.PI);g.fill();g.stroke()
   }
   for(const {x,y} of corners(b)){
     g.fillRect(x-3*px,y-3*px,6*px,6*px);g.strokeRect(x-3*px,y-3*px,6*px,6*px)
   }
   g.strokeStyle='#a7fce2ad';g.lineWidth=hair
   segment(g,{x:p.x-6*px,y:p.y},{x:p.x+6*px,y:p.y})
   segment(g,{x:p.x,y:p.y-6*px},{x:p.x,y:p.y+6*px})
 }
 if(info){
   const {x,y}=info.line||{}
   g.strokeStyle='#ff91d5';g.lineWidth=1.15*px
   if(x!=null)segment(g,{x,y:0},{x,y:h})
   if(y!=null)segment(g,{x:0,y},{x:w,y})
   if(info.message&&info.point){
     const msg=info.message
     g.font='500 '+(12*px)+'px "Microsoft YaHei"'
     const len=g.measureText(msg).width+16*px
     const at=clamp(info.point.x+14*px,2*px,Math.max(2*px,w-len-4*px))
     const top=clamp(info.point.y+14*px,2*px,h-27*px)
     g.fillStyle='#0c1319ea';g.beginPath();g.roundRect(at,top,len,24*px,4*px);g.fill()
     g.fillStyle='#f7fcff';g.textBaseline='middle';g.fillText(msg,at+8*px,top+12*px)
   }
 }
 g.restore()
}
