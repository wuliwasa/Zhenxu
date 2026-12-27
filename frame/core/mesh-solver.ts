import {type Lattice,poseAtPin,changedPose} from './mesh'
import {clamp} from './model'
/** Lower, symmetric band matrix. The lattice and pin locations are constant
 * while posing, so factor the constrained Laplacian once for both coordinates. */
class Banded {
 private readonly a:Float64Array
 constructor(private n:number,private stride:number){this.a=new Float64Array(n*stride)}
 add(i:number,j:number,v:number){
   if(i<j){const k=j;j=i;i=k}
   if(i-j>=this.stride)throw Error('网格约束超出相邻范围')
   this.a[i*this.stride+(i-j)]+=v
 }
 factor(){
   const {n,stride:s,a}=this
   for(let i=0;i<n;i++){
     const base=i*s
     for(let d=Math.min(s-1,i);d>=0;d--){
       const j=i-d,row=j*s
       let v=a[base+d]
       for(let l=1,end=Math.min(s-d-1,j);l<=end;l++)v-=a[base+d+l]*a[row+l]
       if(!d){
          if(!(v>1e-10))throw Error('网格约束冲突，请移开过近的点')
          a[base]=1/Math.sqrt(v)
       }else a[base+d]=v*a[row]
     }
   }
 }
 pair(x:Float64Array,y:Float64Array){
   const {n,stride:s,a}=this
   for(let i=0;i<n;i++){
      const b=i*s
      let u=x[i],v=y[i]
      for(let k=1,to=Math.min(s-1,i);k<=to;k++){
         const t=a[b+k];u-=x[i-k]*t;v-=y[i-k]*t
      }
      x[i]=u*a[b];y[i]=v*a[b]
   }
   for(let i=n-1;i>=0;i--){
      const b=i*s
      const u=x[i]*=a[b],v=y[i]*=a[b]
      for(let k=1,to=Math.min(s-1,i);k<=to;k++){
         const t=a[b+k];x[i-k]-=u*t;y[i-k]-=v*t
      }
   }
 }
}
type Binding={i:number;w:number;index:number;dx:number;dy:number}
type Anchor={nodes:number[];bary:number[]}
export type PoseResult={positions:Float32Array;flips:number;compressed:number;outside:boolean;residual:number}
function anchor(mesh:Lattice,x:number,y:number):Anchor{
 const {cols:n,rows:m}=mesh
 const c=clamp(Math.floor(x*n),0,n-1),r=clamp(Math.floor(y*m),0,m-1)
 const u=x*n-c,v=y*m-r,q=r*(n+1)+c
 return u>=v?{nodes:[q,q+1,q+n+2],bary:[1-u,u-v,v]}:{nodes:[q,q+n+2,q+n+1],bary:[1-v,u,v-u]}
}
export function contains(mesh:Lattice,x:number,y:number){
 const c=clamp(Math.floor(x*mesh.cols),0,mesh.cols-1),r=clamp(Math.floor(y*mesh.rows),0,mesh.rows-1)
 return !(mesh.cells[r*mesh.cols+c]&8)
}
export function triangleOrder(mesh:Lattice){
 const {cols:n,rows:m}=mesh
 const ranks=[[] as number[],[] as number[],[] as number[]]
 for(let r=0;r<m;r++)for(let c=0;c<n;c++){
    const flags=mesh.cells[r*n+c]
    if(flags&8)continue
    const q=r*(n+1)+c
    ranks[flags&4?0:flags&2?2:1].push(q,q+1,q+n+2,q,q+n+2,q+n+1)
 }
 return Uint16Array.from(ranks.flat())
}
/** As-rigid-as-possible (ARAP) deformation on an editable triangular grid.
 * All rotations and lengths are solved in square-pixel coordinates. */
export class MeshSolver{
 readonly rest:Float32Array
 readonly indices:Uint16Array
 readonly vertices:number
 private xx:Float64Array
 private yy:Float64Array
 private frameX:Float64Array
 private frameY:Float64Array
 private targetX:Float64Array
 private targetY:Float64Array
 private rotX:Float64Array
 private rotY:Float64Array
 private ax:Float64Array
 private ay:Float64Array
 private starts:Uint16Array
 private ends:Uint16Array
 private dx:Float64Array
 private dy:Float64Array
 private ww:Float64Array
 private factor:Banded
 private bindings:Binding[]=[]
 private anchors:Anchor[]=[]
 private visible:Uint8Array
 private readonly sx:number
 private readonly sy:number
 constructor(readonly mesh:Lattice,readonly aspect:number){
   const {cols:n,rows:m,cells,pins}=mesh,w=n+1,h=m+1,N=this.vertices=w*h
   this.sx=Math.min(1,aspect);this.sy=Math.min(1,1/aspect)
   const array=()=>new Float64Array(N)
   const X=this.xx=array(),Y=this.yy=array()
   this.rest=new Float32Array(N*2)
   this.indices=triangleOrder(mesh)
   this.visible=new Uint8Array(N)
   this.targetX=array();this.targetY=array()
   this.frameX=array();this.frameY=array()
   this.rotX=array();this.rotY=array()
   this.ax=array();this.ay=array()
   const A=this.factor=new Banded(N,w+2)
   const edges=new Map<number,number>()
   const edge=(a:number,b:number,strength:number)=>{
     if(a>b){const t=a;a=b;b=t}
     const key=a*N+b
     edges.set(key,(edges.get(key)||0)+strength)
     this.visible[a]=this.visible[b]=1
   }
   for(let j=0;j<m;j++)for(let i=0;i<n;i++){
      const flag=cells[j*n+i]
      if(flag&8)continue
      const q=j*w+i,v=flag&1?44:1
      const ratio=clamp(aspect*m/n,.15,6.5)
      edge(q,q+1,.5*v/ratio);edge(q+w,q+w+1,.5*v/ratio)
      edge(q,q+w,.5*v*ratio);edge(q+1,q+w+1,.5*v*ratio)
      edge(q,q+w+1,v*.13);edge(q+1,q+w,v*.13)
   }
   for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const k=j*w+i
     this.rest[2*k]=i/n;this.rest[2*k+1]=j/m
     X[k]=this.sx*i/n;Y[k]=this.sy*j/m
     const stiffness=!this.visible[k]?1:mesh.edge&&(!i||!j||i===n||j===m)?1800:1e-7
     A.add(k,k,stiffness);this.frameX[k]=X[k]*stiffness;this.frameY[k]=Y[k]*stiffness
   }
   const L=edges.size
   this.starts=new Uint16Array(L);this.ends=new Uint16Array(L)
   this.ww=new Float64Array(L);this.dx=new Float64Array(L);this.dy=new Float64Array(L)
   let k=0
   for(const [key,d] of edges){
     const a=Math.floor(key/N),b=key%N
     this.starts[k]=a;this.ends[k]=b;this.dx[k]=X[a]-X[b];this.dy[k]=Y[a]-Y[b];this.ww[k++]=d
     A.add(a,a,d);A.add(b,b,d);A.add(a,b,-d)
   }
   for(const [index,p] of pins.entries()){
     if(!contains(mesh,p.x,p.y))throw Error('「'+p.name+'」的原位没有网格。请恢复这里的网格，或删除该点。')
     const item=anchor(mesh,p.x,p.y)
     this.anchors.push(item)
     const {nodes,bary}=item
     const strength=6500
     for(let a=0;a<3;a++){
        if(bary[a]===0)continue
        for(let b=0;b<=a;b++)A.add(nodes[a],nodes[b],strength*bary[a]*bary[b])
        this.bindings.push({i:nodes[a],w:strength*bary[a],index,dx:0,dy:0})
     }
     if(p.radius<=0)continue
     for(let i=0;i<N;i++){
        if(!this.visible[i])continue
        const dx=X[i]-p.x*this.sx,dy=Y[i]-p.y*this.sy
        const r=(dx*dx+dy*dy)/(p.radius*p.radius)
        if(r>=1)continue
        const mass=30*(1-r)*(1-r)
        this.bindings.push({i,w:mass,index,dx,dy});A.add(i,i,mass)
     }
   }
   A.factor()
 }
 solve(time:number,iterations=6,pins=this.mesh.pins):PoseResult{
   const {mesh,vertices:N,sx,sy}=this
   const pose=pins.map(p=>poseAtPin(p,time))
   if(pose.every((k,i)=>!changedPose(pins[i],k)))return {positions:this.rest,flips:0,compressed:0,outside:false,residual:0}
   const cx=this.targetX,cy=this.targetY,X=this.ax,Y=this.ay,u=this.rotX,v=this.rotY
   const {starts:a,ends:b,dx,dy,ww}=this
   cx.set(this.frameX);cy.set(this.frameY)
   const cos=pose.map(k=>Math.cos(k.turn*Math.PI/180)*k.scale)
   const sin=pose.map(k=>Math.sin(k.turn*Math.PI/180)*k.scale)
   for(let j=0;j<this.bindings.length;j++){
      const {index:k,i,w,dx,dy}=this.bindings[j]
      cx[i]+=w*(pose[k].x*sx+cos[k]*dx-sin[k]*dy)
      cy[i]+=w*(pose[k].y*sy+sin[k]*dx+cos[k]*dy)
   }
   // Start from the rest rotations every time. Random seeks must match
   // forward playback and rendering, independent of earlier poses.
   u.fill(1);v.fill(0)
   for(let pass=0;pass<iterations;pass++){
      if(pass){
        u.fill(0);v.fill(0)
        for(let k=0;k<a.length;k++){
           const i=a[k],j=b[k],tx=X[i]-X[j],ty=Y[i]-Y[j]
           const dot=ww[k]*(dx[k]*tx+dy[k]*ty),cross=ww[k]*(dx[k]*ty-dy[k]*tx)
           u[i]+=dot;u[j]+=dot;v[i]+=cross;v[j]+=cross
        }
        for(let i=0;i<N;i++){
           const r=Math.sqrt(u[i]*u[i]+v[i]*v[i])
           if(r<1e-14){u[i]=1;v[i]=0;continue}
           u[i]/=r;v[i]/=r
        }
      }
      X.set(cx);Y.set(cy)
      for(let k=0;k<a.length;k++){
         const i=a[k],j=b[k]
         const c=.5*(u[i]+u[j])*ww[k],s=.5*(v[i]+v[j])*ww[k]
         const tx=c*dx[k]-s*dy[k],ty=s*dx[k]+c*dy[k]
         X[i]+=tx;X[j]-=tx;Y[i]+=ty;Y[j]-=ty
      }
      this.factor.pair(X,Y)
   }
   const positions=new Float32Array(N*2)
   let flips=0,compressed=0,outside=false,residual=0
   for(let i=0;i<N;i++){
      const x=X[i]/sx,y=Y[i]/sy
      positions[i*2]=x;positions[i*2+1]=y
      if(this.visible[i]&&(x<-.001||x>1.001||y<-.001||y>1.001))outside=true
   }
   for(let t=0;t<this.indices.length;t+=3){
      const i=this.indices[t],j=this.indices[t+1],k=this.indices[t+2]
      const area=((X[j]-X[i])*(Y[k]-Y[i])-(X[k]-X[i])*(Y[j]-Y[i]))*mesh.cols*mesh.rows/(sx*sy)
      if(area<=0)flips++
      else if(area<.2)compressed++
   }
   for(let k=0;k<pose.length;k++){
      const {nodes,bary}=this.anchors[k]
      let x=0,y=0
      for(let i=0;i<3;i++){x+=bary[i]*X[nodes[i]];y+=bary[i]*Y[nodes[i]]}
      residual=Math.max(residual,Math.hypot(x-sx*pose[k].x,y-sy*pose[k].y))
   }
   return {positions,flips,compressed,outside,residual}
 }
}
