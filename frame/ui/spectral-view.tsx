import React,{useLayoutEffect,useMemo,useRef} from 'react'
import {clamp} from '../core/model'
import {hertz,unit} from '../core/frequency'
import {type Heat,type Sheet,type Listen} from '../core/spectrum-plot'
import {type Zone,type Span,type SpectralPoint,type NoisePrint,sampleRate as sr} from '../core/spectral'

const lut=[[3,7,16],[18,21,52],[50,34,102],[99,49,143],[179,66,121],[241,103,80],[255,166,81],[255,225,146],[247,253,233]]
export const timeLabel=(at:number,digits=2)=>{
 const count=Math.round(at/sr*10**digits),unit=10**digits
 const seconds=count/unit
 const prefix=seconds>=3600?Math.floor(seconds/3600)+':':''
 return prefix+String(Math.floor(seconds/60)%60).padStart(2,'0')+':'+(count%(60*unit)/unit).toFixed(digits).padStart(digits+3,'0')
}
export function heatColor(p:Heat,width:number,height:number,range:number){
 const image=new ImageData(width,height)
 const map=new Uint32Array(256)
 for(let i=0;i<256;i++){
    const power=i*.5-115
    const z=clamp((power+range)/range,0,.999999)*(lut.length-1)
    const ix=Math.floor(z),k=z-ix
    const [r,g,b]=lut[ix].map((v,j)=>Math.round((1-k)*v+k*lut[ix+1][j]))
    map[i]=0xff000000|(b<<16)|(g<<8)|r
 }
 const out=new Uint32Array(image.data.buffer)
 for(let i=0;i<out.length;i++)out[i]=map[p.colors[i]]
 return image
}
export const portion=(view:Span,v:number)=>(v-view.a)/(view.b-view.a)
export const secondsAt=(view:Span,f:number)=>Math.round(view.a+f*(view.b-view.a))
export const readPoint=(r:DOMRect,view:Span,log:boolean,e:{clientX:number;clientY:number}):SpectralPoint=>[
 clamp(secondsAt(view,clamp((e.clientX-r.left)/r.width,0,1)),view.a,view.b-1),
 clamp(Math.round(hertz(clamp(1-(e.clientY-r.top)/r.height,0,1),log)),0,24000)]
export function cursorHz(v:number){return v>=1000?+(v/1000).toFixed(2)+'k':String(Math.round(v))}
function pill(y:number){return clamp(y,.014,.986)*100+'%'}
type Overlay={view:Span;log:boolean;z:Zone;active:boolean;index?:number}
export function ZoneView({z,view,log,active,index}:Overlay){
 const canvas=useRef<HTMLCanvasElement>(null)
 const x=(at:number)=>portion(view,at)
 const y=(hz:number)=>1-unit(clamp(hz,0,24000),log)
 const l=Math.max(0,x(z.a)),w=Math.min(1,x(z.b))-l,t=y(z.hi),h=y(z.lo)-t
 useLayoutEffect(()=>{
   const pen=z.brush
   if(!canvas.current||!pen||w<=0||h<=0)return
   const r=canvas.current.getBoundingClientRect()
   const width=canvas.current.width=clamp(Math.ceil(r.width),3,2000),height=canvas.current.height=clamp(Math.ceil(r.height),3,1200)
   const g=canvas.current.getContext('2d')!
   const dx=Math.max(.35,width*pen.time/(view.b-view.a)/w)
   const line=pen.line
   const point=(a:number,b:number)=>{
     const left=(x(a)-l)*width/w,top=(y(b+pen.radius)-t)*height/h,bottom=(y(b-pen.radius)-t)*height/h
     return {left,top,center:(top+bottom)/2,side:Math.max(.6,(bottom-top)/2)}
   }
   const tone=active?'#70ffdd':'#f7d493'
   g.fillStyle=tone
   for(let i=0;i<line.length;i++){
      const next=point(...line[i])
      const p=i?point(...line[i-1]):next
      const n=clamp(Math.ceil(Math.max(Math.abs(next.left-p.left)/dx,Math.abs(next.center-p.center)/Math.max(.6,next.side)))*2,1,50)
      for(let k=1;k<=n;k++){
        const mix=k/n
        g.beginPath()
        g.ellipse(p.left+(next.left-p.left)*mix,p.center+(next.center-p.center)*mix,dx,p.side+(next.side-p.side)*mix,0,0,Math.PI*2);g.fill()
      }
   }
 },[z,active,view,log])
 if(w<=0||h<=0)return null
 const style={left:l*100+'%',width:w*100+'%',top:t*100+'%',height:h*100+'%'}
 const list='sp-zone'+(active?' on':'')+(z.off?' off':'')+(z.brush?' pen':'')
 return <div className={list} style={style}>{z.brush&&<canvas ref={canvas}/>}{index!=null&&w>.032&&h>.046&&<span>{index+1}</span>}</div>
}
export function Grid({view,log,print}:{view:Span;log:boolean;print?:NoisePrint}){
 const times=useMemo(()=>{
    const step=[.025,.05,.1,.2,.25,.5,1,2,3,5].map(v=>Math.round(v*sr)).find(n=>(view.b-view.a)/n<9)||sr*5
    const list:number[]=[]
    for(let i=Math.ceil(view.a/step)*step;i<view.b;i+=step)list.push(i)
    return list
 },[view])
 const labels=log?[50,100,200,400,800,1600,3200,6400,12000,20000]:[2000,4000,6000,8000,10000,12000,14000,16000,18000,20000,22000]
 return <div className="sp-grid">
  {times.map(i=><i key={i} style={{left:portion(view,i)*100+'%'}}>{portion(view,i)<.96&&<span>{timeLabel(i,view.b-view.a<sr?3:2)}</span>}</i>)}
  {labels.map(hz=><b key={hz} style={{bottom:pill(unit(hz,log))}}><span>{cursorHz(hz)}</span></b>)}
  {print&&print.a<view.b&&print.b>view.a&&<div className="sp-print" style={{left:clamp(portion(view,print.a),0,1)*100+'%',right:(1-clamp(portion(view,print.b),0,1))*100+'%'}}/>}
 </div>
}
export function Pixels({sheet,mode,range}:{sheet:Sheet;mode:Listen;range:number}){
 const pic=useRef<HTMLCanvasElement>(null),wave=useRef<HTMLCanvasElement>(null)
 useLayoutEffect(()=>{
    const h=sheet.content[mode]
    const ctx=pic.current!.getContext('2d')!
    ctx.putImageData(heatColor(h,sheet.width,sheet.height,range),0,0)
    const g=wave.current!.getContext('2d')!,{width:w,height:height}=g.canvas
    g.clearRect(0,0,w,height)
    const values=h.pcm,span=values.length/(w*2),peak=Math.max(.005,sheet.content.before.level.peak,sheet.content.after.level.peak)
    g.fillStyle=mode==='diff'?'#ffc780':mode==='before'?'#9ab6db':'#6adabc'
    for(let i=0;i<2;i++){
       const middle=height*(.25+i*.5)
       for(let x=0;x<w;x++){
         const stop=Math.max(Math.floor(span*(x+1)),Math.floor(x*span)+1)
         let min=0,max=0
         for(let j=Math.floor(x*span);j<stop;j++){const a=values[j*2+i]||0;min=Math.min(a,min);max=Math.max(a,max)}
         const k=height*.229/peak
         g.fillRect(x,middle-max*k,1,Math.max(.8,k*(max-min)))
       }
    }
 },[sheet,mode,range])
 return <><canvas className="sp-heat" ref={pic} width={sheet.width} height={sheet.height}/><canvas className="sp-wave" width={1680} height={112} ref={wave}/></>
}
