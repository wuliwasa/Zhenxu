import {type Ease,clamp,easing,uid} from './model'
export type JointKey={time:number;x:number;y:number;turn:number;scale:number;ease?:Ease}
export type Joint={id:string;name:string;x:number;y:number;radius:number;keys:JointKey[];locked?:boolean}
export type Lattice={cols:number;rows:number;edge:boolean;cells:number[];pins:Joint[]}
export const cellFlags={stiff:1,front:2,behind:4,omit:8} as const
export const easeDefault:Ease=[0,1]
export const keyAt=(x:number,y:number,time:number):JointKey=>({x,y,time,turn:0,scale:1,ease:[0,1]})
export function meshPin(x:number,y:number,name:string,start=0):Joint{
 return {id:uid(),name,x,y,radius:0,keys:[keyAt(x,y,start)]}
}
export function createMesh(aspect:number,detail=22):Lattice{
 const w=clamp(Math.round(detail*Math.min(1,aspect)),4,46),h=clamp(Math.round(detail*Math.min(1,1/aspect)),4,46)
 return {cols:w,rows:h,edge:true,cells:Array(w*h).fill(0),pins:[]}
}
export function resizeMesh(old:Lattice,aspect:number,count:number){
 const mesh=createMesh(aspect,count)
 return {...old,...mesh,edge:old.edge,pins:old.pins,cells:mesh.cells.map((_,i)=>{
   const x=Math.floor((i%mesh.cols+.5)/mesh.cols*old.cols)
   const y=Math.floor((Math.floor(i/mesh.cols)+.5)/mesh.rows*old.rows)
   return old.cells[x+y*old.cols]
 })}
}
const near=(a:number,b:number)=>Math.abs(a-b)<1e-6
const ok=(v:number,a:number,b:number)=>Number.isFinite(v)&&v>=a&&v<=b
const cleanEase=(e?:Ease)=>e==null||e==='hold'||Array.isArray(e)&&e.length===2&&ok(e[0],0,1)&&ok(e[1],0,1)
export function validMesh(mesh:Lattice,empty=false){
 if(!mesh||!Number.isInteger(mesh.cols)||!Number.isInteger(mesh.rows)||!ok(mesh.cols,4,46)||!ok(mesh.rows,4,46)||typeof mesh.edge!=='boolean')return false
 const {pins,cells,cols,rows}=mesh
 if(!Array.isArray(cells)||cells.length!==rows*cols||cells.some(n=>!Number.isInteger(n)||n<0||n>15||((n&6)===6))||cells.every(n=>!!(n&8)))return false
 if(!Array.isArray(pins)||!pins.length&&!empty||pins.length>64)return false
 const ids=new Set<string>()
 let count=0
 for(const p of pins){
   if(!p||!ok(p.x,0,1)||!ok(p.y,0,1)||!ok(p.radius,0,.55)||typeof p.name!=='string'||p.name.length>55||typeof p.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(p.id)||ids.has(p.id)||p.locked!=null&&typeof p.locked!=='boolean')return false
   ids.add(p.id)
   if(!Array.isArray(p.keys)||!p.keys.length||p.keys.length>800||(count+=p.keys.length)>3200)return false
   if(p.keys.some((k:JointKey,i:number)=>!k||!ok(k.time,0,1e7)||!!i&&k.time<=p.keys[i-1].time+1e-7||!ok(k.x,-1,2)||!ok(k.y,-1,2)||!ok(k.turn,-3600,3600)||!ok(k.scale,.05,8)||!cleanEase(k.ease)))return false
 }
 return true
}
export function poseAtPin(p:Joint,time:number):JointKey{
 const keys=p.keys
 let l=0,h=keys.length
 while(l<h){const i=(l+h)>>1;if(keys[i].time<=time+1e-7)l=i+1;else h=i}
 const a=keys[Math.max(0,l-1)],b=keys[l]
 if(!l||!b||near(time,a.time))return {...a,time}
 const u=easing(a.ease,(time-a.time)/(b.time-a.time))
 return {time,turn:a.turn+(b.turn-a.turn)*u,scale:a.scale+(b.scale-a.scale)*u,x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,ease:a.ease}
}
export function pinPose(p:Joint,time:number,patch:Partial<JointKey>){
 const key={...poseAtPin(p,time),...patch,time}
 return {...p,keys:[...p.keys.filter(x=>!near(x.time,time)),key].sort((a,b)=>a.time-b.time)}
}
export function removePose(p:Joint,time:number):Joint{
 const list=p.keys.filter(x=>!near(x.time,time))
 return {...p,keys:list.length?list:[keyAt(p.x,p.y,time)]}
}
export function changedPose(p:Joint,k:JointKey){
 return !near(p.x,k.x)||!near(p.y,k.y)||Math.abs(k.turn)>.0001||!near(k.scale,1)
}
export function meshBounds(mesh:Lattice,at:number){
 const u=mesh.pins.map(p=>poseAtPin(p,at))
 return u.some(k=>k.x<0||k.x>1||k.y<0||k.y>1)
}
// Automatic silhouette from the supplied frame. Keep one or more rings to
// avoid clipping antialiased edges and permit manual topology correction.
export function silhouette(mesh:Lattice,pixels:Uint8ClampedArray,width:number,height:number,expand=1,alpha=8):Lattice{
 const {cols:n,rows:m}=mesh,mask=new Uint8Array(n*m)
 for(let i=0;i<width*height;i++){
   if(pixels[i*4+3]<alpha)continue
   const x=Math.min(n-1,Math.floor((i%width+.5)/width*n)),y=Math.min(m-1,Math.floor((Math.floor(i/width)+.5)/height*m))
   mask[x+y*n]=1
 }
 if(!mask.some(Boolean))throw Error('当前帧全透明，请更换参考帧。')
 for(let r=0;r<expand;r++){
   const old=mask.slice()
   for(let j=0;j<n*m;j++)if(old[j]){
      for(let y=Math.max(0,Math.floor(j/n)-1);y<=Math.min(m-1,Math.floor(j/n)+1);y++)for(let x=Math.max(0,j%n-1);x<=Math.min(n-1,j%n+1);x++)mask[x+y*n]=1
   }
 }
 return {...mesh,cells:mesh.cells.map((v,i)=>mask[i]?v&7:v|8)}
}
export function paint(mesh:Lattice,x:number,y:number,radius:number,tool:'stiff'|'front'|'behind'|'omit'|'erase'){
 const {cols,rows}=mesh
 const at=clamp(Math.floor(y*rows),0,rows-1)*cols+clamp(Math.floor(x*cols),0,cols-1)
 const cells=mesh.cells.map((n,i)=>{
   if(i!==at&&Math.hypot(i%cols+.5-x*cols,Math.floor(i/cols)+.5-y*rows)>radius)return n
   switch(tool){
     case 'stiff':return (n&6)|1
     case 'behind':return (n&1)|4
     case 'front':return (n&1)|2
     case 'omit':return n|8
     case 'erase':return 0
   }
 })
 return {...mesh,cells}
}
