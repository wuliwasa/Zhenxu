import {clamp} from './model'
import {type Vector,type Knot,sample} from './stage'
import {shapeAt} from './morph'
import {drawPathType} from './path-type'
type Point=[number,number]
export type StrokePath={points:Point[];distance:number[];length:number;closed:boolean}
const TAU=2*Math.PI
const point=(r:number,i:number,n:number):Point=>[Math.sin(TAU*i/n)*r,-Math.cos(TAU*i/n)*r]
const paths=new WeakMap<Vector,StrokePath>()
// Arc-length lookup generated once for immutable vector rows. Curves are
// recursively subdivided to keep curvature and stroke-trim speed independent.
function flatten(out:Point[],a:Point,b:Point,c:Point,d:Point,level=0){
 const u=Math.max(Math.abs(3*b[0]-2*a[0]-d[0]),Math.abs(3*b[1]-2*a[1]-d[1]))
 const v=Math.max(Math.abs(3*c[0]-2*d[0]-a[0]),Math.abs(3*c[1]-2*d[1]-a[1]))
 if(Math.max(u,v)<.36||level>=8){out.push(d);return}
 const mid=(a:Point,b:Point):Point=>[(a[0]+b[0])/2,(a[1]+b[1])/2]
 const ab=mid(a,b),bc=mid(b,c),cd=mid(c,d),abc=mid(ab,bc),bcd=mid(bc,cd),center=mid(abc,bcd)
 flatten(out,a,ab,abc,center,level+1);flatten(out,center,bcd,cd,d,level+1)
}
export function strokePath(v:Vector,age=0):StrokePath{
 if(v.glyph==='path'&&v.morph?.length){
    const knots=shapeAt(v,age).knots
    if(knots!==v.knots)return strokePath({...v,knots,morph:undefined})
 }
 const cached=paths.get(v)
 if(cached)return cached
 const {w,h}=v,x=w*.5,y=h*.5,points:Point[]=[]
 let closed=true
 switch(v.glyph){
   case 'ellipse':{
     const n=clamp(Math.ceil(Math.sqrt(Math.max(w,h))*8),64,768)
     for(let i=0;i<n;i++){const p=point(1,i,n);points.push([p[0]*x,p[1]*y])}
     break
   }
   case 'rect':{
     const radius=Math.min(x,y,v.round),n=clamp(Math.ceil(Math.sqrt(radius)*2.5),1,128)
     for(let i=0;i<4;i++){
       const cx=(i<2?1:-1)*(x-radius),cy=(i===1||i===2?1:-1)*(y-radius)
       for(let z=0;z<=n;z++){
         const p=point(radius,i+z/n,4);points.push([cx+p[0],cy+p[1]])
       }
     }
     break
   }
   case 'star':case 'poly':{
     const star=v.glyph==='star',n=v.sides*(star?2:1)
     for(let i=0;i<n;i++){
       const p=point(star&&i%2?v.inner:1,i,n)
       points.push([p[0]*x,p[1]*y])
     }
     break
   }
   case 'line':points.push([-x,0],[x,0]);closed=false;break
   case 'path':{
     closed=v.closed
     const k=v.knots,at=(i:number)=>k[i%k.length]
     const pt=(q:Knot,dx=0,dy=0):Point=>[(q.x-.5+dx)*w,(q.y-.5+dy)*h]
     points.push(pt(k[0]))
     for(let i=0;i<k.length-(closed?0:1);i++){
       const a=at(i),b=at(i+1)
       flatten(points,pt(a),pt(a,a.bx,a.by),pt(b,b.ax,b.ay),pt(b))
     }
     break
   }
 }
 if(closed&&v.glyph!=='path')points.push(points[0])
 const distance=[0]
 for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i]
   distance.push(distance[i-1]+Math.hypot(a[0]-b[0],a[1]-b[1]))
 }
 const path={points,distance,length:distance.at(-1)||0,closed}
 paths.set(v,path)
 return path
}
function firstGE(d:number[],v:number){
 let lo=1,hi=d.length-1
 while(lo<hi){const mid=(lo+hi)>>1;if(d[mid]<v)lo=mid+1;else hi=mid}
 return lo
}
export function pointOn(path:StrokePath,t:number):Point{
 const {points,distance,length}=path,value=clamp(t,0,1)*length
 const i=firstGE(distance,value),a=points[i-1],b=points[i],f=(value-distance[i-1])/Math.max(1e-12,distance[i]-distance[i-1])
 return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]
}
export function sections(start:number,end:number,offset:number){
 if(Math.abs(end-start)<.000001)return []
 if(Math.abs(end-start)>=.999999)return [[0,1]]
 const len=(end-start+1)%1,a=((start+offset)%1+1)%1,b=a+len
 return b>1?[[a,1],[0,b-1]]:[[a,b]]
}
function buildPath(g:CanvasRenderingContext2D,path:StrokePath,start:number,end:number,offset:number){
 const {points,distance,length,closed}=path
 g.beginPath()
 let part=0
 for(const [a,b] of sections(start,end,offset)){
   const left=pointOn(path,a),right=pointOn(path,b)
   if(!part||!closed)g.moveTo(...left)
   for(let i=firstGE(distance,a*length);i<points.length&&distance[i]<b*length;i++)g.lineTo(...points[i])
   g.lineTo(...right)
   if(closed&&!a&&b===1)g.closePath()
   part++
 }
 return part>0
}
export function drawVector(g:CanvasRenderingContext2D,v:Vector,w:number,h:number,f:number){
 const main=v.delay&&v.morph?.length?null:strokePath(v,f)
 if(main&&main.length<.00001)return
 g.lineCap=v.join==='round'?'round':'butt';g.lineJoin=v.join;g.miterLimit=8
 if(v.dash>0&&v.gap>0)g.setLineDash([v.dash,v.gap])
 g.lineWidth=v.weight||1
 g.strokeStyle=v.stroke
 for(let i=v.copies-1;i>=0;i--){
    const at=f-i*v.delay
    if(at<0||at>=v.len)continue
    const path=main||strokePath(v,at)
    if(path.length<.00001)continue
    const p=sample(v.keys,at)
    const alpha=p.alpha*Math.pow(v.da,i),scale=Math.min(32,p.scale*Math.pow(v.ds,i))
    if(alpha<.001||scale<.00001)continue
    g.save()
    g.translate(p.x*w,p.y*h);g.rotate(p.rot*TAU/360)
    g.translate(i*v.dx,i*v.dy)
    g.rotate(i*v.dr*TAU/360);g.scale(scale,scale);g.translate(v.cx,v.cy)
    if((!v.lettering||v.lettering.drawPath)&&buildPath(g,path,p.start,p.end,p.offset)){
      if(v.fill>0&&path.closed){
        g.globalAlpha=alpha*v.fill
        if(v.colors.length===1)g.fillStyle=v.colors[0]
        else{
           const angle=v.angle*TAU/360
           const extent=Math.max(.01,(Math.abs(v.w*Math.cos(angle))+Math.abs(v.h*Math.sin(angle)))*.5)
           const dx=extent*Math.cos(angle),dy=extent*Math.sin(angle)
           const grad=g.createLinearGradient(-dx,-dy,dx,dy)
           for(let i=0;i<v.colors.length;i++)grad.addColorStop(i/(v.colors.length-1),v.colors[i])
           g.fillStyle=grad
        }
        g.fill()
      }
      if(v.weight>0){g.globalAlpha=alpha;g.lineDashOffset=-p.offset*path.length;g.stroke()}
    }
    if(v.lettering)drawPathType(g,path,pointOn,v.lettering,p,alpha)
    g.restore()
 }
}
