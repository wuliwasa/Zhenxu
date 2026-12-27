import {type Joint,type Lattice,poseAtPin} from '../core/mesh'
import type {MeshSolver} from '../core/mesh-solver'
export type Mode='point'|'pose'|'stiff'|'front'|'behind'|'omit'|'erase'|'hand'
export type XY=[number,number]
export function targetsAt(pins:Joint[],time:number,original:boolean):XY[]{
 return pins.map(p=>{const u=original?p:poseAtPin(p,time);return [u.x,u.y] as XY})
}
export function paintGrid(canvas:HTMLCanvasElement,width:number,height:number,mesh:Lattice,g:MeshSolver,points:Float32Array,targets:XY[],original:boolean,active:number,grid:boolean,pins:boolean,brush:number,mouse?:XY){
 const size=Math.min(devicePixelRatio||1,3200/Math.max(width,height,1))
 const w=Math.max(1,Math.round(size*width)),h=Math.max(1,Math.round(size*height))
 if(canvas.width!==w)canvas.width=w
 if(canvas.height!==h)canvas.height=h
 const ctx=canvas.getContext('2d')!
 ctx.setTransform(size,0,0,size,0,0);ctx.clearRect(0,0,width+2,height+2)
 const {cols,rows}=mesh
 const X=(i:number)=>points[i*2]*width,Y=(i:number)=>points[i*2+1]*height
 const tri=(i:number,j:number,k:number)=>{
   ctx.moveTo(X(i),Y(i));ctx.lineTo(X(j),Y(j));ctx.lineTo(X(k),Y(k));ctx.closePath()
 }
 if(grid){
    const colors=['','#f7b64265','#27e7c966','#27e7c966','#8a81f977','#8a81f977']
    for(let i=0;i<mesh.cells.length;i++){
       const v=mesh.cells[i]
       if(!v||v&8)continue
       const a=i+Math.floor(i/cols)
       ctx.beginPath();tri(a,a+1,a+cols+2);tri(a,a+cols+2,a+cols+1)
       ctx.fillStyle=colors[v&7]||'transparent';ctx.fill()
       if(v&1){
          ctx.beginPath()
          ctx.moveTo(X(a+1),Y(a+1));ctx.lineTo(X(a+cols+1),Y(a+cols+1))
          ctx.lineWidth=1.4;ctx.strokeStyle='#ffb02e';ctx.stroke()
       }
    }
    const {indices:idx}=g,warns:number[]=[]
    ctx.beginPath()
    for(let i=0;i<idx.length;i+=3){
       const a=idx[i],b=idx[i+1],c=idx[i+2]
       tri(a,b,c)
       if(!original&&(X(b)-X(a))*(Y(c)-Y(a))<=(Y(b)-Y(a))*(X(c)-X(a)))warns.push(i)
    }
    ctx.strokeStyle='#07100e80';ctx.lineWidth=1.7;ctx.stroke()
    ctx.strokeStyle='#9fffea9c';ctx.lineWidth=.8;ctx.stroke()
    if(warns.length){
       ctx.beginPath()
       for(const i of warns)tri(idx[i],idx[i+1],idx[i+2])
       ctx.fillStyle='#ff3b388c';ctx.fill()
       ctx.strokeStyle='#ff785b';ctx.lineWidth=1.3;ctx.stroke()
    }
 }
 if(pins){
   const p=mesh.pins[active],here=targets[active]
   if(p&&here){
     const [x,y]=[here[0]*width,here[1]*height]
     if(!original){
       const d=Math.hypot(x-p.x*width,y-p.y*height)
       if(d>5){
        ctx.beginPath();ctx.moveTo(p.x*width,p.y*height);ctx.lineTo(x,y)
        ctx.lineWidth=1.5;ctx.strokeStyle='#fdfad2';ctx.setLineDash([5,4]);ctx.stroke()
        ctx.setLineDash([]);ctx.strokeRect(p.x*width-3,p.y*height-3,6,6)
       }
     }
     const radius=p.radius*Math.max(width,height)
     if(radius>2){
       ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.fillStyle='#ffbf3221';ctx.fill()
       ctx.setLineDash([3,3]);ctx.strokeStyle='#ffc961cc';ctx.lineWidth=1.4;ctx.stroke();ctx.setLineDash([])
     }
   }
   ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='600 11px system-ui'
   for(let pass=0;pass<2;pass++)for(let i=0;i<targets.length;i++){
      const selected=active===i
      if(selected!==(pass===1))continue
      const pin=mesh.pins[i],x=targets[i][0]*width,y=targets[i][1]*height
      const r=selected?10.5:9
      ctx.fillStyle=selected?'#ffca53':pin.locked?'#b5c6ff':'#75ffda'
      ctx.beginPath()
      if(pin.locked)ctx.roundRect(x-r,y-r,2*r,2*r,4)
      else ctx.arc(x,y,r,0,Math.PI*2)
      ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='#112320';ctx.stroke()
      if(selected){ctx.lineWidth=1;ctx.strokeStyle='#fff';ctx.beginPath();ctx.arc(x,y,r+2,0,Math.PI*2);ctx.stroke()}
      ctx.fillStyle='#122023'
      ctx.fillText(String(i+1),x,y+.6)
   }
 }
 if(mouse&&brush>0){
   ctx.beginPath();ctx.ellipse(mouse[0]*width,mouse[1]*height,Math.max(3,brush*width/cols),Math.max(3,brush*height/rows),0,0,2*Math.PI)
   ctx.lineWidth=2.8;ctx.strokeStyle='#07100e';ctx.stroke()
   ctx.lineWidth=1.3;ctx.strokeStyle='white';ctx.stroke()
 }
}
