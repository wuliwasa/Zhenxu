import {clamp} from './model'
import {type Emitter,sample} from './stage'
// Stateless particles. Solving linear drag explicitly avoids integrating from
// frame zero on every seek. Randomness is local to the emission index.
const tau=Math.PI*2,rad=Math.PI/180
function rng(seed:number,id:number){
 let state=(seed+Math.imul(id,0x9e3779b1))|0
 return ()=>{
   state=(state+0x6d2b79f5)|0
   let x=state
   x=Math.imul(x^x>>>15,x|1)
   x^=x+Math.imul(x^x>>>7,x|61)
   return ((x^x>>>14)>>>0)/4294967296
 }
}
const toRGB=(s:string)=>[parseInt(s.slice(1,3),16),parseInt(s.slice(3,5),16),parseInt(s.slice(5,7),16)]
function mix(colors:number[][],fraction:number){
 if(colors.length===1)return colors[0]
 const f=fraction*(colors.length-1),index=Math.min(colors.length-2,Math.floor(f)),a=colors[index],b=colors[index+1]
 return a.map((v,i)=>Math.round(v+(b[i]-v)*(f-index)))
}
function motion(v:number,g:number,k:number,t:number){
 if(k<.0001)return v*t+g*t*t*.5
 return (v-g/k)*(-Math.expm1(-k*t))/k+g*t/k
}
const velocity=(v:number,g:number,k:number,t:number)=>k<.0001?v+g*t:(v-g/k)*Math.exp(-k*t)+g/k
function bounce(y:number,v:number,g:number,k:number,t:number,floor:number,amount:number){
 // Detect downward crossings, then continue with the reflected velocity.
 let h=y,speed=v
 for(let i=0;i<5;i++){
   const end=h+motion(speed,g,k,t)
   if(end<=floor)return end
   if(h>floor)return floor
   let a=0,b=t
   for(let j=0;j<16;j++){const m=(a+b)*.5;if(h+motion(speed,g,k,m)<=floor)a=m;else b=m}
   speed=-Math.abs(velocity(speed,g,k,b))*amount
   if(speed>-1)return floor
   t-=b;h=floor
 }
 return floor
}
export type Particle={i:number;x:number;y:number;vx:number;vy:number;size:number;opacity:number;angle:number;tilt:number;q:number;color:number[]}
export function particles(d:Emitter,w:number,h:number,f:number,fps:number){
 const t=f/fps,limit=d.life*(1+d.vary)
 const rate=Math.min(d.count,8000/limit)
 const first=d.burst?0:Math.max(d.warm?-Infinity:0,Math.floor((t-limit)*rate))
 const last=d.burst?d.count-1:Math.floor(t*rate)
 const list:Particle[]=[],colors=d.colors.map(toRGB)
 const now=sample(d.keys,f)
 for(let i=first;i<=last;i++){
    const rand=rng(d.seed,i),sym=()=>rand()*2-1
    const born=d.burst?0:(i+(i===0?0:rand()*.91))/rate
    const age=t-born,duration=d.life*(1+sym()*d.vary)
    if(age<0||age>duration)continue
    const q=age/duration,initial=sample(d.keys,Math.max(0,born*fps))
    const spin=initial.rot*rad,theta=rand()*tau
    const area=d.area,ox=area==='point'?0:d.w*.5*(area==='circle'?Math.cos(theta):sym())
    const oy=area==='point'||area==='line'?0:d.h*.5*(area==='circle'?Math.sin(theta):sym())
    const depth=1+sym()*.73*d.depth
    const v=d.speed*(1+sym()*d.scatter)*depth*initial.scale,direction=spin+rad*(d.heading+sym()*d.arc*.5)
    const ux=Math.cos(direction)*v,uy=Math.sin(direction)*v
    const ax=d.gx*depth,ay=d.gy*depth
    const x0=initial.x*w+(Math.cos(spin)*ox-Math.sin(spin)*oy)*initial.scale
    const y0=initial.y*h+(Math.cos(spin)*oy+Math.sin(spin)*ox)*initial.scale
    const freq=tau*d.frequency*(.55+rand()),amp=d.noise*depth*(.55+rand()*.65),p1=rand()*tau,p2=rand()*tau
    const x=x0+motion(ux,ax,d.drag,age)+amp*(Math.sin(freq*age+p1)-Math.sin(p1))
    const y=(d.bounce?bounce(y0,uy,ay,d.drag,age,d.floor*h,d.bounce):y0+motion(uy,ay,d.drag,age))+
        (d.bounce?0:.35*amp*(Math.sin(freq*.72*age+p2)-Math.sin(p2)))
    const raw=d.size*initial.scale*depth*(1+sym()*d.spread)*(.5+.5*(d.final+(1-d.final)*Math.cos(q*Math.PI))) // smooth growth by age
    const size=Math.min(4200,Math.max(.03,raw))
    const border=Math.min(1e5,size*5+(v+Math.abs(ax)+Math.abs(ay))*d.trail)
    if(x< -border||y< -border||x>w+border||y>h+border)continue
    const vx=velocity(ux,ax,d.drag,age)+amp*freq*Math.cos(freq*age+p1)
    const vy=velocity(uy,ay,d.drag,age)+(d.bounce?0:amp*freq*.252*Math.cos(freq*.72*age+p2))
    const pulse=1-d.shimmer*.5*(1-Math.sin(age*(2+rand()*13)+rand()*tau))
    const fade=clamp(Math.min(d.fadeIn?q/d.fadeIn:1,d.fadeOut?(1-q)/d.fadeOut:1),0,1)
    const opacity=fade*pulse*now.alpha
    if(opacity<.0001)continue
    const angle=rand()*tau+rad*d.spin*(.33+rand())*age
    const tilt=.12+.88*Math.abs(Math.sin(angle*1.7+p2))
    const color=d.shift?mix(colors,q):colors[Math.floor(rand()*colors.length)]
    list.push({i,x,y,vx,vy,size,opacity,angle,tilt,q,color})
 }
 return list
}
function dot(g:CanvasRenderingContext2D,r:number){
 g.beginPath();g.arc(0,0,r,0,tau);g.fill()
}
function halo(g:CanvasRenderingContext2D,r:number,c:string,a:number,kind:string){
 const grad=g.createRadialGradient(0,0,0,0,0,r)
 grad.addColorStop(0,`rgba(${c},${a})`)
 if(kind==='mist'){
   grad.addColorStop(.64,`rgba(${c},${a*.56})`);grad.addColorStop(.85,`rgba(${c},${a*.65})`)
 }else{
   grad.addColorStop(.22,`rgba(${c},${a*.53})`)
   grad.addColorStop(.57,`rgba(${c},${a*.12})`)
 }
 grad.addColorStop(1,`rgba(${c},0)`)
 g.fillStyle=grad;g.fillRect(-r,-r,r*2,r*2)
}
export function drawParticles(g:CanvasRenderingContext2D,d:Emitter,w:number,h:number,f:number,fps:number){
 const grains=particles(d,w,h,f,fps),kind=d.grain,alpha=g.globalAlpha
 g.lineCap='round'
 for(const b of grains){
   const r=b.size/2,c=b.color.join(','),color='rgb('+c+')'
   g.save()
   g.translate(b.x,b.y)
   g.globalAlpha=alpha*b.opacity
   if(d.glow)halo(g,r*(1.5+5*d.glow),c,d.glow,'soft')
   g.fillStyle=g.strokeStyle=color
   if(d.trail){
     const x=-b.vx*d.trail,y=-b.vy*d.trail
     if(x*x+y*y>1){
       const a=g.createLinearGradient(0,0,x,y)
       a.addColorStop(0,color);a.addColorStop(1,'rgba('+c+',0)')
       g.beginPath();g.moveTo(0,0);g.lineTo(x,y)
       g.lineWidth=Math.max(.5,r*(kind==='line'?1.8:.85));g.strokeStyle=a;g.stroke();g.strokeStyle=color
     }
   }
   g.rotate(b.angle)
   if(kind==='paper'||kind==='leaf')g.scale(1,b.tilt)
   switch(kind){
    case 'soft':case 'mist':halo(g,r,c,1,kind);break
    case 'line':dot(g,r*.85);break
    case 'spark':
      g.rotate(Math.atan2(b.vy,b.vx)-b.angle)
      g.beginPath();g.ellipse(0,0,r*1.65,r*.58,0,0,tau);g.fill()
      g.fillStyle='#fff9dc';dot(g,r*.48);break
    case 'disk':dot(g,r);break
    case 'paper':g.fillRect(-r,-r*.66,r*2,r*1.32);break
    case 'leaf':
      g.beginPath();g.moveTo(-r,0);g.bezierCurveTo(-.6*r,-.88*r,.36*r,-.29*r,r,0)
      g.bezierCurveTo(.47*r,.52*r,-.36*r,.6*r,-r,0);g.closePath();g.fill()
      g.lineWidth=Math.max(.2,r*.06);g.strokeStyle='rgba(99,38,8,.48)'
      g.beginPath();g.moveTo(-1.19*r,.04*r);g.quadraticCurveTo(0,-.13*r,.9*r,0);g.stroke();break
    case 'glint':
      g.beginPath();g.moveTo(-r,0)
      for(let j=0;j<4;j++){g.quadraticCurveTo(0,0,0,-r);g.rotate(Math.PI*.5)}
      g.closePath();g.fill();g.fillStyle='white';dot(g,r*.09);break
    case 'ring':
      g.beginPath();g.arc(0,0,r,0,tau);g.lineWidth=Math.max(.6,r*.14);g.stroke();break
    case 'snow':
      g.beginPath()
      for(let j=0;j<6;j++){
        g.moveTo(0,0);g.lineTo(r,0);g.moveTo(.86*r,-.21*r);g.lineTo(.63*r,0);g.lineTo(.86*r,.21*r)
        g.rotate(tau/6)
      }
      g.lineWidth=Math.max(.7,r*.115);g.stroke();break
   }
   g.restore()
 }
}
