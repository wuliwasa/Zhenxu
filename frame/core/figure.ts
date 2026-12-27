import {clamp,assert} from './model'
export const shapes={
 arrow:'箭头',double:'双箭头',line:'线段',focus:'取景框',ring:'圆环',ellipse:'椭圆',rect:'圆角矩形',ribbon:'横幅',star:'星形',polygon:'多边形',bubble:'对话框',heart:'心形',path:'自绘路径',solid:'纯色板'
}
export type FigureKind=keyof typeof shapes
export type Vertex=[number,number]
export type Figure={
 kind:FigureKind;ratio:number;fill:string;opacity:number;gradient:boolean;end:string;angle:number;
 stroke:string;width:number;dash:boolean;radius:number;sides:number;inner:number;closed:boolean;smooth:boolean;points:Vertex[]
}
export function figure(kind:FigureKind='arrow'):Figure{
 const free=kind==='path',strokeOnly=['line','focus','ring'].includes(kind)
 return {kind,ratio:['arrow','double','line','ribbon'].includes(kind)?3.8:['focus','rect','bubble','solid','path'].includes(kind)?16/9:1,
   fill:kind==='solid'?'#254983':kind==='heart'?'#f65b75':'#ffda57',opacity:strokeOnly?0:1,gradient:kind==='ribbon',angle:20,end:'#ff8147',
   stroke:strokeOnly?'#ffda57':'#1c232b',width:strokeOnly?.037:kind==='arrow'||kind==='double'?.022:free?.012:0,dash:false,
   radius:.14,sides:kind==='star'?5:6,inner:.48,closed:!free,smooth:free,points:[[.08,.76],[.36,.27],[.63,.45],[.92,.1]]}
}
const num=(n:any,a:number,b:number)=>Number.isFinite(n)&&n>=a&&n<=b
export function validFigure(d:Figure){
 return !!d&&Object.hasOwn(shapes,d.kind)&&typeof d.kind==='string'&&num(d.ratio,.1,10)&&[d.fill,d.stroke,d.end].every(s=>typeof s==='string'&&/^#[a-fA-F0-9]{6}$/.test(s))&&
 num(d.angle,-360,360)&&num(d.width,0,.25)&&num(d.opacity,0,1)&&num(d.radius,0,.5)&&num(d.sides,3,32)&&Number.isInteger(d.sides)&&num(d.inner,.05,.95)&&
 [d.gradient,d.dash,d.closed,d.smooth].every(v=>typeof v==='boolean')&&Array.isArray(d.points)&&d.points.length>=2&&d.points.length<=64&&d.points.every(k=>Array.isArray(k)&&k.length===2&&k.every(n=>num(n,0,1)))
}
export function dimensionsOf(d:Figure,size:number){
 return {w:Math.max(2,Math.round(size*Math.min(1,d.ratio))),h:Math.max(2,Math.round(size*Math.min(1,1/d.ratio)))}
}
const round=(n:number)=>Math.round(n*1000)/1000
function spline(v:Vertex[],smooth:boolean,closed:boolean){
 const at=(i:number)=>v[closed?(i+v.length)%v.length:clamp(i,0,v.length-1)]
 let text='M'+v[0].join(' ')
 for(let k=0;k<v.length-(closed?0:1);k++){
  const prev=at(k-1),a=at(k),b=at(k+1),next=at(k+2)
  if(!smooth||v.length===2)text+=' L'+b.join(' ')
  else text+=' C'+[a[0]+(b[0]-prev[0])/6,a[1]+(b[1]-prev[1])/6,b[0]-(next[0]-a[0])/6,b[1]-(next[1]-a[1])/6,...b].map(round).join(' ')
 }
 return text+(closed?' Z':'')
}
/** Renderer only receives geometry and checked scalar/color fields. No user supplied SVG or external resources. */
export function figureSVG(d:Figure,size=2048){
 assert(validFigure(d)&&Number.isInteger(size)&&size>=16&&size<=4096,'图形参数超出范围')
 const {w,h}=dimensionsOf(d,size),sw=round(d.width*Math.min(w,h))
 const pad=sw/2,dx=w-2*pad,dy=h-2*pad
 const x=(u:number)=>round(pad+u*dx),y=(u:number)=>round(pad+u*dy)
 const xy=(x0:number,y0:number)=>x(x0)+' '+y(y0),pt=(...p:Vertex[])=>spline(p.map(([u,v])=>[x(u),y(v)]),false,true)
 let path='',geo='',fill=d.opacity
 switch(d.kind){
  case 'arrow':
  case 'double':{
   const a=Math.min(.36,.58*dy/dx),b=(1-d.inner*.8)/2
   const points:Vertex[]=d.kind==='double'?[[0,.5],[a,0],[a,b]]:[[0,b]]
   points.push([1-a,b],[1-a,0],[1,.5],[1-a,1],[1-a,1-b])
   if(d.kind==='double')points.push([a,1-b],[a,1]);else points.push([0,1-b])
   path=pt(...points);break
  }
  case 'ring':case 'ellipse':geo=`<ellipse cx="${w/2}" cy="${h/2}" rx="${dx/2}" ry="${dy/2}"/>`;break
  case 'rect':case 'solid':geo=`<rect x="${pad}" y="${pad}" rx="${d.kind==='solid'?0:round(Math.min(dx,dy)*d.radius)}" width="${dx}" height="${dy}"/>`;break
  case 'ribbon':path=pt([0,0],[1,0],[.92,.5],[1,1],[0,1],[.08,.5]);break
  case 'line':path='M'+xy(0,.5)+' L'+xy(1,.5);fill=0;break
  case 'path':path=spline(d.points.map(([u,v])=>[x(u),y(v)]),d.smooth,d.closed);if(!d.closed)fill=0;break
  case 'focus':fill=0
    for(const a of [0,1])for(const b of [0,1])path+='M'+xy(a+(1-2*a)*Math.min(.3,.19*dy/dx),b)+' L'+xy(a,b)+' L'+xy(a,b+(1-2*b)*Math.min(.3,.19*dx/dy))
    break
  case 'bubble':path=`M${xy(.09,0)} H${x(.91)} Q${xy(1,0)} ${xy(1,.15)} V${y(.62)} Q${xy(1,.77)} ${xy(.91,.77)} H${x(.36)} L${xy(.17,1)} L${xy(.21,.77)} H${x(.09)} Q${xy(0,.77)} ${xy(0,.62)} V${y(.15)} Q${xy(0,0)} ${xy(.09,0)} Z`;break
  case 'heart':path=`M${xy(.5,.995)} C${xy(-.34,.36)} ${xy(.05,-.28)} ${xy(.5,.16)} C${xy(.95,-.28)} ${xy(1.34,.36)} ${xy(.5,.995)} Z`;break
  case 'polygon':case 'star':{
    const count=d.sides*(d.kind==='star'?2:1)
    path=pt(...Array.from({length:count},(_,i):Vertex=>{
      const rad=d.kind==='star'&&i%2?d.inner*.5:.5,t=i*2*Math.PI/count
      return [.5+Math.sin(t)*rad,.5-Math.cos(t)*rad]
    }));break
  }
 }
 const t=d.angle*Math.PI/180,u=Math.cos(t)*.5,v=Math.sin(t)*.5
 const grad=`<defs><linearGradient id="g" x1="${round(.5-u)}" y1="${round(.5-v)}" x2="${round(.5+u)}" y2="${round(.5+v)}"><stop stop-color="${d.fill}"/><stop offset="1" stop-color="${d.end}"/></linearGradient></defs>`
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${d.gradient?grad:''}<g stroke-linejoin="round" stroke-linecap="round" stroke-width="${sw}" stroke="${sw?d.stroke:'none'}" ${d.dash&&sw?'stroke-dasharray="'+sw*3.5+' '+sw*2.5+'"':''} fill="${d.gradient?'url(#g)':d.fill}" fill-opacity="${round(fill)}">${geo||'<path d="'+path+'"/>'}</g></svg>`
}
export const needsStroke=(d:Figure)=>['line','focus'].includes(d.kind)||d.kind==='path'&&!d.closed
export const visibleFigure=(d:Figure)=>d.width>0||(!needsStroke(d)&&d.opacity>0)
