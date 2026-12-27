import {clamp,tc,type Sequence} from '../core/model'
import {pixelAt,luma,samplePoint,type Point,type Region,type Inspection} from '../core/review'
import {type Readout,grayLabel,signalDelta} from '../core/signal'
export type Still=HTMLImageElement|undefined
export type Reading={rgb:string;y:number;size:string}
export function contentBox(img:Still,w:number,h:number,b:Region){
 if(!img?.naturalWidth)return {x:0,y:0,w,h}
 const k=Math.min(w/(img.naturalWidth*b[2]),h/(img.naturalHeight*b[3]))
 const dw=img.naturalWidth*b[2]*k,dh=img.naturalHeight*b[3]*k
 return {x:(w-dw)/2,y:(h-dh)/2,w:dw,h:dh}
}
export function arrow(g:CanvasRenderingContext2D,img:Still,w:number,h:number,b:Region,pin:Point){
 if(!img)return
 const area=contentBox(img,w,h,b)
 const x=area.x+(pin[0]-b[0])/b[2]*area.w,y=area.y+(pin[1]-b[1])/b[3]*area.h
 g.save();g.translate(x,y)
 const s=Math.min(1,area.w/124,area.h/124)
 g.scale(x>area.x+area.w-60?-s:s,y<area.y+60?-s:s)
 g.lineJoin='round';g.lineCap='round'
 g.beginPath();g.moveTo(51,-50);g.lineTo(3,-3);g.lineTo(9,-22);g.moveTo(3,-3);g.lineTo(22,-8)
 g.strokeStyle='#081924c9';g.lineWidth=7;g.stroke()
 g.strokeStyle='#ffda61';g.lineWidth=4;g.stroke()
 g.restore()
}
export function paint(g:CanvasRenderingContext2D,img:Still,w:number,h:number,box:Region,b:number,pin?:Point){
 g.fillStyle='#090d10';g.fillRect(0,0,w,h)
 if(!img?.naturalWidth){
  g.fillStyle='#8c979f';g.textAlign='center';g.font='18px "Microsoft YaHei UI"';g.fillText('无对应画面',w/2,h/2)
  return
 }
 const iw=img.naturalWidth,ih=img.naturalHeight,[x,y,sw,sh]=box
 const area=contentBox(img,w,h,box)
 g.save();g.imageSmoothingEnabled=area.w/(iw*sw)<1.75
 if(b!==1)g.filter=`brightness(${b})`
 g.drawImage(img,iw*x,ih*y,iw*sw,ih*sh,area.x,area.y,area.w,area.h)
 g.restore()
 if(pin)arrow(g,img,w,h,box,pin)
}
export function samples(imgs:Still[],p:Point){
 const c=document.createElement('canvas')
 c.width=3;c.height=1
 const g=c.getContext('2d',{willReadFrequently:true})!
 g.imageSmoothingEnabled=false
 imgs.forEach((img,i)=>{if(img){const [x,y]=pixelAt(p,img.naturalWidth,img.naturalHeight);g.drawImage(img,x,y,1,1,i,0,1,1)}})
 const data=g.getImageData(0,0,3,1).data
 return imgs.map((img,i):Reading|undefined=>{
   const rgb=data.subarray(4*i,4*i+3)
   return img?{rgb:Array.from(rgb).join(' '),y:luma(rgb),size:img.naturalWidth+'×'+img.naturalHeight}:undefined
 })
}
export const sampleLabel=(r?:Reading)=>r?'RGB '+r.rgb+'　Y′ '+r.y:'—'
export function labelDelta(data:(Reading|undefined)[]){
 const prev=data[1],next=data[2]
 if(!prev||!next)return ''
 const v=next.y-prev.y
 return 'ΔY′ '+(v>0?'+':'')+v
}
export function coords(p:Point,s:Sequence){return '('+pixelAt(p,s.w,s.h).join(', ')+')'}
export function alignment(r?:Inspection){
 if(r?.missing)return r.missing
 if(r?.referenceName&&r.old)return '按时间线与参考文件偏移对应'
 return r?.matched?((r.delta||0)>.00001?'按源时间就近匹配 · 差 '+((r.delta||0)*1000).toFixed(1)+' ms':'按原片时间对应'):r?.old?'按时间线时间对应':'无历史对照'
}
export function drawSheet(imgs:Still[],titles:string[],r:Inspection,s:Sequence,box:Region,pin:Point|undefined,brightness:number,note:string,header:string,signal?:Readout){
 const c=document.createElement('canvas')
 c.width=2064;c.height=640
 const g=c.getContext('2d')!
 const pt=samplePoint(box,pin),values=samples(imgs,pt)
 g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.fillStyle='#112930';g.fillRect(0,0,c.width,13)
 g.font='bold 26px "Microsoft YaHei"';g.fillText(header,32,57,1040)
 g.fillStyle='#48626a';g.textAlign='right';g.font='21px "Microsoft YaHei"'
 g.fillText(s.w+' × '+s.h+' 左上起算　显示 ×'+brightness+'　放大 ×'+(+(1/box[2]).toFixed(2))+(signal?'　10 位 Rec.709 · 提亮前':'　RGB 取自提亮前图像'),2032,57,948)
 g.textAlign='left'
 titles.forEach((title,i)=>{
  const x=32+674*i;g.save();g.translate(x,116)
  g.font='600 24px "Microsoft YaHei"';g.fillStyle=i===2?'#007764':'#19343b';g.fillText(title,0,-17,649)
  paint(g,imgs[i],654,368,box,brightness,pin||box[2]<.999?pt:undefined)
  g.font='20px Consolas,"Microsoft YaHei"';g.fillStyle='#415c65'
  const m=values[i]
  const spot=signal?.rows[i]
  g.fillText(signal?grayLabel(spot)+(spot&&signal.radius?'　均值 '+spot.mean.toFixed(1):''):sampleLabel(m),0,395,410)
  g.textAlign='right';g.fillStyle=i===2?'#007764':'#415c65'
  g.fillText((i===2?(signal?signalDelta(signal):labelDelta(values))+'  ':'')+(m?.size||''),654,395,260)
  g.restore()
 })
 g.fillStyle='#006f67';g.font='bold 23px "Microsoft YaHei"'
 const detail='DI '+r.at+'  /  F'+(r.at+1)+'  /  '+tc(r.at,s.fps)+(r.sourceCode?'  /  原片 TC '+r.sourceCode:'')+'  /  '+coords(pt,s)+(signal?.radius?'  /  '+(signal.radius*2+1)+'×'+(signal.radius*2+1):'')
 g.fillText(detail,32,550,1090)
 g.fillStyle='#506972';g.textAlign='right';g.font='21px "Microsoft YaHei"'
 g.fillText((r.name||s.name)+'　/　'+alignment(r),2032,550,880)
 g.textAlign='left';g.fillStyle='#14383b';g.font='23px "Microsoft YaHei"'
 const lines=note.replace(/\r?\n/g,' ')
 let row='',j=0
 for(const ch of lines){if(g.measureText(row+ch).width>1980){g.fillText(row+(j?'…':''),32,585+j*32);j++;row='';if(j>=2)break}row+=ch}
 if(row&&j<2)g.fillText(row,32,585+j*32)
 return c
}
