
import {type Track,type Sequence,gain,clamp} from './model'
import {validAutomation,automate,setPoint,type Node,type Curves} from './automation'
import {mixOf} from './sound'
/** Order in the PCM master before muxing. Each row of a matrix has [gain L, gain R]. */
export const speakers=['FL','FR','FC','LFE','BL','BR'] as const
export const speakerNames=['左前','右前','中置','低频','左后','右后']
export const directNames={field:'空间定位',front:'前方立体声',back:'后方立体声',FL:'左前 · FL',FR:'右前 · FR',FC:'中置 · FC',LFE:'低频直通 · LFE',BL:'左后 · BL',BR:'右后 · BR'}
export type Place=keyof typeof directNames
export type Point={x:number;y:number}
export type Spatial=Point&{mode:Place;width:number;center:number;send:number;path?:{x:Node[];y:Node[]}}
export const homeField:Spatial={mode:'field',x:0,y:0,width:1,center:1,send:-60}
export const labels51='FL · FR · FC · LFE · BL · BR'
export const fieldPrograms:{label:string;value:Partial<Spatial>}[]=[
 {label:'对白中置',value:{width:0}},
 {label:'前景立体声',value:{width:1}},
 {label:'环绕环境',value:{width:1,y:.64}},
 {label:'后方远景',value:{width:.65,y:1}},
 {label:'前左近景',value:{width:0,x:-.68}},
 {label:'前右近景',value:{width:0,x:.68}}
]
export function autoField(t:Track):Spatial{
 const role=mixOf(t).role
 return {...homeField,...fieldPrograms[role==='voice'?0:role==='foley'?2:1].value}
}
export const hasField=(s:Sequence)=>s.tracks.some(t=>t.spatial&&!t.muted&&t.type!=='text'&&t.clips.length)
const fit=(x:number,l:number,h:number)=>Number.isFinite(x)&&x>=l&&x<=h
export function validSpatial(p?:Spatial){
 if(p==null)return true
 if(typeof p!=='object'||Array.isArray(p)||typeof p.mode!=='string'||!Object.hasOwn(directNames,p.mode)||!fit(p.x,-1,1)||!fit(p.y,0,1)||!fit(p.width,0,1)||!fit(p.center,0,1)||!fit(p.send,-60,0))return false
 if(!p.path)return p.path==null
 const {x,y}=p.path
 if(!Array.isArray(x)||!Array.isArray(y)||x.length!==y.length||!validAutomation({pan:x})||!validAutomation({pan:y}))return false
 return y.every((n,i)=>n.f===x[i].f&&n.v>=0&&(n.enter==null||n.enter>=0))
}
export function mapField(p:Spatial,op:(curves:Curves)=>Curves|undefined){
 if(!p.path)return p
 const path=op({pan:p.path.x,db:p.path.y})
 return {...p,path:path?.pan?.length&&path?.db?.length?{x:path.pan,y:path.db}:undefined}
}
export const pointAt=(p:Spatial,f:number):Point=>p.path?.x.length?{x:automate(p.path.x,f),y:automate(p.path.y,f)}:{x:p.x,y:p.y}
export function positionKey(p:Spatial,f:number,q:Point,mode:Node['mode']='linear'):Spatial{
 return {...p,path:{x:setPoint(p.path?.x||[],{f,v:q.x,mode}),y:setPoint(p.path?.y||[],{f,v:q.y,mode})}}
}
export function dropKey(p:Spatial,f:number):Spatial{
 if(!p.path)return p
 const x=p.path.x.filter(v=>v.f!==f),y=p.path.y.filter(v=>v.f!==f)
 return x.length?{...p,path:{x,y}}:{...p,...pointAt(p,f),path:undefined}
}
export function matrixAt(p:Spatial|undefined,f:number,out=new Float64Array(12)){
 out.fill(0)
 if(!p||p.mode==='front'){out[0]=out[3]=1;return out}
 if(p.mode==='back'){out[8]=out[11]=1;return out}
 if(p.mode!=='field'){
    const j=speakers.indexOf(p.mode)*2
    if(j>=0)out[j]=out[j+1]=.5
    return out
 }
 const pt=pointAt(p,f),x=clamp(pt.x,-1,1),y=clamp(pt.y,0,1)
 const front=Math.cos(y*Math.PI/2),rear=Math.sin(y*Math.PI/2),w=p.width*(1-Math.abs(x))
 const factor=(1+w)*.5
 for(let i=0;i<2;i++){
   const pos=x+(i===0?-w:w),ang=(pos+1)*Math.PI/4
   const middle=p.center*Math.cos(Math.abs(pos)*Math.PI/2)
   const edges=Math.sqrt(Math.max(0,1-middle*middle))
   const l=Math.cos(ang),r=Math.sin(ang)
   out[i]=front*factor*edges*l;out[2+i]=front*factor*edges*r
   out[4+i]=front*factor*middle
   out[6+i]=.5*gain(p.send)
   out[8+i]=rear*factor*l;out[10+i]=rear*factor*r
 }
 return out
}
export const fold=Math.SQRT1_2
export const fieldFilter=(p?:Spatial)=>p?.mode==='field'&&p.send>-60
export function moved(p:Spatial|undefined){return p?.mode==='field'&&!!p.path?.x.length}
export const lowCutoff=120
const k=Math.tan(Math.PI*lowCutoff/48000),norm=1/(1+Math.SQRT2*k+k*k)
const b0=k*k*norm,a1=2*(k*k-1)*norm,a2=(1-Math.SQRT2*k+k*k)*norm
/** Streaming up-routing. Evaluate at exact key boundaries and at most every 32 samples.
 * Interpolate matrix coefficients in between. A real jump uses the previous sample as left end. */
export class SpatialProcessor{
 private z1=0
 private z2=0
 private mat=new Float64Array(12)
 private other=new Float64Array(12)
 private step=new Float64Array(12)
 private left=0
 private index=0
 private next=0
 private points:number[]=[]
 private moving=false
 private filter=false
 constructor(private field:Spatial|undefined,private fps:number,firstSample=0){
   this.index=firstSample
   this.filter=fieldFilter(field)
   this.moving=moved(field)
   this.points=field?.path?.x.map(x=>Math.round(x.f*48000/fps))||[]
   matrixAt(this.field,this.index*fps/48000,this.mat)
 }
 private chunk(){
   while(this.next<this.points.length&&this.points[this.next]<=this.index)this.next++
   const edge=this.points[this.next],samples= Math.min(32,edge!=null?edge-this.index:32)
   const from=this.index*this.fps/48000
   const atKey=this.next>0&&this.points[this.next-1]===this.index
   matrixAt(this.field,atKey?this.field!.path!.x[this.next-1].f:from,this.mat)
   const stop=edge===this.index+samples?samples-1:samples
   matrixAt(this.field,(this.index+stop)*this.fps/48000,this.other)
   for(let j=0;j<12;j++)this.step[j]=stop?(this.other[j]-this.mat[j])/stop:0
   this.left=samples
 }
 process(src:Float32Array,out:Float32Array){
  if(src.length%2||out.length!==src.length*3)throw Error('立体声输入或环绕声缓冲区长度不符')
  const m=this.mat
  for(let n=0,i=0;n<src.length;n+=2,i+=6){
   if(!this.left&&this.moving)this.chunk()
   const a=src[n],b=src[n+1]
   for(let j=0;j<6;j++)out[i+j]=m[2*j]*a+m[2*j+1]*b
   if(this.filter){
     const v=out[i+3],y=v*b0+this.z1
     this.z1=v*2*b0-y*a1+this.z2
     this.z2=v*b0-y*a2
     out[i+3]=y
   }
   if(this.moving){
     this.index++;this.left--
     for(let j=0;j<12;j++)m[j]+=this.step[j]
   }
  }
 }
}
