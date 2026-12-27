import React,{useMemo,useLayoutEffect,useRef,useState} from 'react'
import {type Sequence,tc,clamp} from '../core/model'
import {type Shot,type VoiceSheet} from '../core/voice-cut'
import {rollRange,shotAt} from '../core/take-edit'
import {drag,useResize} from './common'

const palette=['#57d8ba','#81a9fa','#f5bd67','#da93f4','#80c8e1','#ff8f9c','#b8ce77','#a19af8','#e38fa3','#60d1da','#f49d6b','#bbc6d6']
export const ink=(i:number)=>palette[(i-1)%palette.length]||'#93a4b4'
type ChartProps={sheet:VoiceSheet;seq:Sequence;cuts:Shot[];frame:number;zoom:number;seek:(f:number)=>void;roll:(index:number,f:number)=>void}
export function CueChart({sheet,seq,cuts,frame,zoom,seek,roll}:ChartProps){
 const base=useRef<HTMLCanvasElement>(null),host=useRef<HTMLDivElement>(null)
 const {w}=useResize(host)
 const labels=sheet.lanes
 const waves=useMemo(()=>labels.map(r=>Uint8Array.from(atob(r.trace),c=>c.charCodeAt(0))),[labels])
 const [edge,D]=useState<{index:number;time:number}|null>(null)
 const row=labels.length<=3?24:labels.length<=6?18:13,left=85,top=22,bar=30
 const height=top+row*labels.length+bar+6,width=Math.max(1,w-left-4)
 const span=sheet.to-sheet.from
 const len=Math.max(1,Math.round(span/zoom)),progress=(frame-sheet.from)/len
 const start=sheet.from+clamp(Math.floor(progress)*len,0,span-len),stop=start+len
 const px=(f:number)=>left+(f-start)/len*width
 const match=shotAt(cuts,frame)
 const edgeAt=(i:number)=>edge?.index===i?edge.time:cuts[i]?.from??sheet.to
 useLayoutEffect(()=>{
    const canvas=base.current!,dpr=window.devicePixelRatio||1
    if(!w)return
    canvas.width=w*dpr;canvas.height=height*dpr
    const ctx=canvas.getContext('2d')!
    ctx.scale(dpr,dpr)
    ctx.fillStyle='#14181c';ctx.fillRect(0,0,w,height)
    ctx.font='11px "Microsoft YaHei UI", sans-serif'
    ctx.fillStyle='#a5afb8';ctx.fillText('节目',12,top+19)
    ctx.font='11px Consolas, monospace'
    const rough=108*len/width
    const nice=[1,2,5,10,15,30,60,90,150,300,600,900,1800,3600,7200,14400,28800,57600,115200,230400,460800,921600].find(i=>i>=rough)??Math.ceil(rough)
    for(let f=Math.ceil(start/nice)*nice;f<stop;f+=nice){
       const x=px(f)
       ctx.fillStyle='#2b3035';ctx.fillRect(Math.round(x),17,1,height-17)
       if(x<w-76){ctx.fillStyle='#93a1ac';ctx.fillText(tc(f,sheet.fps),x+2,14)}
    }
    labels.forEach((v,i)=>{
       const y=top+bar+3+i*row,h=row-4,r=waves[i],n=r.length>>1
       ctx.fillStyle=ink(v.angle);ctx.font='11px "Microsoft YaHei UI",sans-serif';ctx.fillText('机位 '+v.angle,12,y+h*.5+4)
       ctx.fillStyle='#1e2429';ctx.fillRect(left,y,width,h)
       const scale=len/span*n/width,offset=(start-sheet.from)/span*n
       for(let x=0;x<width;x++){
          let v0=0,v1=0
          for(let k=Math.floor(offset+x*scale);k<Math.min(n,Math.ceil(offset+(x+1)*scale));k++){
             v0=Math.max(v0,r[k*2]);v1=Math.max(v1,r[k*2+1])
          }
          const a=Math.round(h*v0/255)
          if(a){ctx.fillStyle=ink(v.angle);ctx.fillRect(left+x,y+h-a,1,a)}
          if(v1>12){ctx.fillStyle='#edf2f5';ctx.fillRect(left+x,y+h-Math.round((h-1)*v1/255)-1,1,1.5)}
       }
    })
    ctx.save();ctx.beginPath();ctx.rect(left,0,width,height);ctx.clip()
    ctx.font='bold 12px "Microsoft YaHei UI",sans-serif'
    for(let i=Math.max(0,shotAt(cuts,start)-1);i<cuts.length&&edgeAt(i)<stop;i++){
       const r=cuts[i],a=px(edgeAt(i)),b=px(edgeAt(i+1)),x=Math.max(left,a)
       if(b<=left)continue
       ctx.fillStyle=r.reason==='fixed'?'#424b52':ink(r.angle)
       ctx.globalAlpha=i===match?1:.68
       ctx.fillRect(a,top,Math.max(1,b-a-2),bar-2)
       ctx.globalAlpha=1
       if(i===match){ctx.lineWidth=1;ctx.strokeStyle='#ffffffde';ctx.strokeRect(a+.5,top+.5,b-a-3,bar-3)}
       if(b-x>23){
          ctx.fillStyle=r.reason==='fixed'?'#fff':'#101d22'
          ctx.fillText(r.reason==='fixed'?'锁':(b-x>60?'机位 ':'')+r.angle,x+7,top+18)
       }
    }
    ctx.restore()
 },[cuts,match,start,w,sheet,edge])
 const coord=(x:number)=>x-host.current!.getBoundingClientRect().left
 const at=(x:number)=>clamp(Math.round((coord(x)-left)/width*len)+start,start,stop-1)
 function target(x:number,y:number){
    if(y<top||y>top+bar)return
    const frame=at(x),i=shotAt(cuts,frame)
    const k=Math.abs(coord(x)-px(cuts[i].from))<=Math.abs(coord(x)-px(cuts[i].to))?i:i+1
    if(!cuts[k]||!k||Math.abs(coord(x)-px(cuts[k].from))>6)return
    const span=rollRange(seq,cuts,k)
    return span?{k,...span}:undefined
 }
 return <div className="vc-chart" ref={host} style={{height}}>
  <canvas ref={base} style={{width:'100%',height}} aria-label="按时间排列的机位与发言强度" onPointerMove={e=>{
     if(!e.buttons)e.currentTarget.style.cursor=target(e.clientX,e.nativeEvent.offsetY)?'ew-resize':'crosshair'
   }} onPointerDown={e=>{
      if(e.button!==0||coord(e.clientX)<left)return
      const hit=target(e.clientX,e.nativeEvent.offsetY)
      if(hit){
         const sample=(clientX:number)=>clamp(at(clientX),hit.from,hit.to)
         drag(e,z=>D({index:hit.k,time:sample(z.clientX)}),(z,cancel)=>{
           D(null)
           if(!cancel)roll(hit.k,sample(z.clientX))
         })
      }else{
         seek(at(e.clientX))
         drag(e,z=>seek(at(z.clientX)))
      }
   }}/>
   <i style={{left:px(edge?edge.time:frame)}}/>
   {edge&&<strong style={{left:clamp(px(edge.time),0,w-94)}}>{tc(edge.time,sheet.fps)}</strong>}
 </div>
}
