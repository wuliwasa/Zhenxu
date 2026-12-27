/** A single draw call per emitter, shared geometry for the interactive
 * view, multisampled delivery and camera inspection. */
import * as T from 'three'
import {atPose,type World,type Thing} from '../core/world'
import {fieldLayout,ageAt,evaluateField,isFormation,isSprite,seedField,type Field3D,type Grain,type SurfaceSampler,type History3D,type Trail,type Start3D} from '../core/field3d'
import {clamp,assert} from '../core/model'

const rad=Math.PI/180
/** Exact triangle-area distribution, including holes in extruded lettering.
 * Front sampling weights only positive area projected into local XY. */
export function surfacePoints(geometry:T.BufferGeometry,front:boolean):SurfaceSampler{
 const p=geometry.getAttribute('position'),indices=geometry.getIndex()
 const index=(i:number)=>indices?indices.getX(i):i
 const count=Math.floor((indices?.count??p.count)/3)
 const cdf=new Float64Array(count)
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),normal=new T.Vector3()
 const abc=(j:number)=>{
    a.fromBufferAttribute(p,index(j*3))
    b.fromBufferAttribute(p,index(j*3+1)).sub(a)
    c.fromBufferAttribute(p,index(j*3+2)).sub(a)
    normal.crossVectors(b,c)
 }
 let total=0
 for(let j=0;j<count;j++){
    abc(j)
    const weight=front?Math.max(0,normal.z):normal.length()
    if(weight>1e-7)total+=weight
    cdf[j]=total
 }
 assert(total>0&&Number.isFinite(total),'该物体表面没有可采样的三角形，请更换来源或关闭正面采样')
 if(!geometry.boundingBox)geometry.computeBoundingBox()
 const {min,max}=geometry.boundingBox!
 const ix=1/Math.max(.001,max.x-min.x),iy=1/Math.max(.001,max.y-min.y)
 return rand=>{
    const mark=total*rand()
    let lo=0,hi=count-1
    while(lo<hi){const j=(lo+hi)>>>1;if(cdf[j]>mark)hi=j;else lo=j+1}
    abc(lo);normal.normalize()
    const root=Math.sqrt(rand()),part=root*rand()
    const sample=a.addScaledVector(b,root-part).addScaledVector(c,part)
    return {x:sample.x,y:sample.y,z:sample.z,nx:normal.x,ny:normal.y,nz:normal.z,u:(sample.x-min.x)*ix,v:(sample.y-min.y)*iy}
 }
}
function leaf(){
 const geo=new T.PlaneGeometry(1,1,4,6),p=geo.getAttribute('position')
 for(let i=0;i<p.count;i++){
    const u=p.getX(i)*2,t=p.getY(i)+.5
    const width=(.025+.55*Math.pow(Math.sin(Math.PI*t),.48))*(.75+.33*t)
    const x=u*width,y=t-.48-.105*t**5*(1-Math.abs(u)),z=.13*u*u+.34*t*t-.15*t+.09*x*(t-.5)
    p.setXYZ(i,x,y,z)
 }
 geo.computeVertexNormals();return geo
}
function form(shape:Field3D['shape']):T.BufferGeometry{
 switch(shape){
  case 'petal':return leaf()
  case 'paper':{
    const geo=new T.PlaneGeometry(.65,1,1,3),p=geo.getAttribute('position')
    for(let i=0;i<p.count;i++)p.setZ(i,.15*Math.sin(3.8*p.getY(i)+p.getX(i)))
    geo.computeVertexNormals()
    return geo
  }
  case 'crystal':return new T.IcosahedronGeometry(.56)
  case 'shard':{
    const geo=new T.OctahedronGeometry(.6)
    const p=geo.getAttribute('position')
    for(let i=0;i<p.count;i++){
       const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
       p.setXYZ(i,x*.68+y*.24-z*.32,y*(y>=0?1.42:.7),z*.45-y*.24)
    }
    geo.computeVertexNormals()
    return geo
  }
  default:return new T.PlaneGeometry(1,1)
 }
}
function sprites(f:Field3D){
 const line=f.shape==='rain',glint=f.shape==='glint'
 return new T.ShaderMaterial({
  transparent:true,depthWrite:false,depthTest:true,side:T.FrontSide,
  uniforms:{lengthScale:{value:f.stretch},alpha:{value:1}},
  vertexShader:`
    attribute vec4 travel3;
    varying vec2 uv0;
    varying vec4 shade;
    uniform float alpha;
    uniform float lengthScale;
    void main(){
       uv0=uv*2.-1.;
       mat4 viewInstance=modelViewMatrix*instanceMatrix;
       vec4 center=viewInstance[3];
       float size=length(viewInstance[0].xyz);
       float z=-center.z;
       float alive=smoothstep(3.,max(12.,size*1.8),z);
       float radius=min(size,max(0.,z*.41));
       vec2 point=position.xy*radius;
       vec3 velocity=mat3(modelViewMatrix)*travel3.xyz;
       vec2 motion=velocity.xy+center.xy*velocity.z/max(z,.1);
       ${line?`
       float len=length(motion);
       vec2 along=len>.00001?motion/len:vec2(0.,1.);
       vec2 side=vec2(along.y,-along.x);
       float extension=clamp(len/max(10.,size*65.),.12,1.);
       point=side*point.x+along*point.y*mix(1.,lengthScale,extension);
       `:`
       point.y*=lengthScale;
       float spin=travel3.x;
       vec2 axis=vec2(cos(spin),sin(spin));
       point=mat2(axis,vec2(-axis.y,axis.x))*point;
       `}
       shade=vec4(instanceColor,alpha*travel3.w*alive);
       gl_Position=projectionMatrix*vec4(center.xy+point,center.z,1.);
    }`,
  fragmentShader:`
   varying vec2 uv0;
   varying vec4 shade;
   void main(){
     vec2 p=abs(uv0);
     float d=dot(p,p);
     float intensity;
     ${line?`
      intensity=exp(-3.6*p.x*p.x)*smoothstep(0.,.47,1.+uv0.y)*(1.-smoothstep(.50,1.,uv0.y));
      intensity*=1.-smoothstep(.7,1.,p.x);
     `:glint?`
      float rays=exp(-24.*min(p.x,p.y))*pow(max(0.,1.-max(p.x,p.y)),1.85);
      intensity=(exp(-46.*d)+.68*rays+.22*exp(-5.3*d))*(1.-smoothstep(.66,1.,d));
     `:`
      intensity=(.38*exp(-6.*d)+.78*exp(-22.*d))*(1.-smoothstep(.59,1.,d));
     `}
     float coverage=clamp(intensity*shade.a,0.,1.);
     if(coverage<.0039)discard;
     gl_FragColor=vec4(shade.rgb,coverage);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
   }`
 })
}

export function sourceTransform(world:World,node:Thing,at:number){
 const table=new Map(world.nodes.map(n=>[n.id,n]))
 return synthesize(node,at,table)
}
function synthesize(node:Thing,at:number,all:Map<string,Thing>){
 const m=new T.Matrix4(),r=new T.Matrix4(),v=new T.Euler()
 let n:Thing|undefined=node,depth=0
 while(n&&depth++<14){
   const pose=atPose(n.keys,at)
   r.makeRotationFromEuler(v.set(pose.rx*rad,pose.ry*rad,pose.rz*rad,'YXZ'))
   r.scale(new T.Vector3().setScalar(pose.scale))
   r.setPosition(pose.x,pose.y,pose.z)
   m.premultiply(r);n=n.parent?all.get(n.parent):undefined
 }
 return m
}
function freeze(g:Grain,m:T.Matrix4,target:Start3D){
 const t=m.elements
 target.x=t[0]*g.x+t[4]*g.y+t[8]*g.z+t[12]
 target.y=t[1]*g.x+t[5]*g.y+t[9]*g.z+t[13]
 target.z=t[2]*g.x+t[6]*g.y+t[10]*g.z+t[14]
 target.vx=t[0]*g.vx+t[4]*g.vy+t[8]*g.vz
 target.vy=t[1]*g.vx+t[5]*g.vy+t[9]*g.vz
 target.vz=t[2]*g.vx+t[6]*g.vy+t[10]*g.vz
 return target
}
type Launch=Start3D&{event:number;scale:number}
const empty=()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0})
export class ParticleBatch{
 readonly mesh:T.InstancedMesh<T.BufferGeometry,T.ShaderMaterial|T.MeshPhysicalMaterial>
 private cloud:Grain[]=[]
 private source?:T.BufferGeometry
 private key=''
 private history:Launch[]=[]
 private state=''
 private flow?:T.InstancedBufferAttribute
 private transforms=new Map<string,Thing>()
 constructor(host:T.Group,q:Thing){
   const f=q.field!,geo=form(f.shape)
   const soft=isSprite(f.shape),mat=soft?sprites(f):new T.MeshPhysicalMaterial({side:T.DoubleSide})
   if(soft){
       this.flow=new T.InstancedBufferAttribute(new Float32Array(f.count*4),4)
       this.flow.setUsage(T.DynamicDrawUsage);geo.setAttribute('travel3',this.flow)
   }
   const mesh=this.mesh=new T.InstancedMesh(geo,mat,f.count)
   mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
   mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(f.count*3),3)
   mesh.instanceColor.setUsage(T.DynamicDrawUsage)
   mesh.frustumCulled=false;mesh.userData.zxThing=q.id;mesh.count=0
   if(soft)mesh.renderOrder=3
   host.add(mesh)
 }
 prepare(q:Thing,d:World,source?:T.BufferGeometry){
    const f=q.field!
    const key=JSON.stringify([fieldLayout(f),q.w,q.h,q.d])
    const shape=f.zone==='surface'?source:undefined
    if(key!==this.key||this.source!==shape){
       if(f.zone==='surface')assert(shape,'请选择发射表面')
       this.source=shape
       this.cloud=seedField(q,shape?surfacePoints(shape,f.front):undefined)
       this.key=key
       this.history=[]
    }
    this.transforms=new Map(d.nodes.map(n=>[n.id,n]))
    const path:any[]=[d.fps,q.first]
    let n:Thing|undefined=q
    while(n&&path.length<18){path.push(n.keys);n=n.parent?this.transforms.get(n.parent):undefined}
    const state=JSON.stringify(path)
    if(state!==this.state){this.state=state;this.history=[]}
 }
 draw(node:Thing,d:World,frame:number,alpha:number){
   const f=node.field!,seconds=(frame-node.first)/d.fps,host=this.mesh.parent!,sprite=isSprite(f.shape)
   const free=f.space==='free'&&!isFormation(f)
   const mesh=this.mesh,mat=mesh.material
   if(mat instanceof T.ShaderMaterial){
      mat.uniforms.alpha.value=alpha
      mat.uniforms.lengthScale.value=f.stretch
   }else{
      const a=node.material
      mat.metalness=a.metal;mat.roughness=a.rough
      if(!!mat.clearcoat!==!!a.clear)mat.needsUpdate=true
      mat.clearcoat=a.clear;mat.clearcoatRoughness=.18
      mat.wireframe=a.wire
      mat.emissive.set(f.middle);mat.emissiveIntensity=f.glow*.24
      mat.opacity=alpha
      if(mat.transparent!==(alpha<.999)){
         mat.transparent=alpha<.999;mat.needsUpdate=true;mat.depthWrite=!mat.transparent
      }
      mesh.castShadow=node.cast&&alpha>.12
      mesh.receiveShadow=node.receive
   }
   mesh.visible=alpha>.0001
   if(!mesh.visible)return
   host.matrixAutoUpdate=false;host.matrix.identity()
   if(free){
      host.parent!.updateWorldMatrix(true,false)
      host.matrix.copy(host.parent!.matrixWorld).invert()
   }
   host.matrixWorldNeedsUpdate=true
   const a:History3D={age:0,elapsed:0,fade:1,born:0,time:0},out:Trail={...empty(),size:0,alpha:1,light:1,spin:0}
   const start=new T.Color(f.start),middle=new T.Color(f.middle),finish=new T.Color(f.finish)
   const tone=new T.Color(),m=new T.Matrix4(),e=new T.Euler(),scale=new T.Vector3()
   let count=0
   const dimension=mesh.instanceMatrix.array
   for(let i=0;i<this.cloud.length;i++){
     const g=this.cloud[i]
     if(!ageAt(f,g,seconds,a))continue
     let seed:Start3D=g,multiplier=1
     if(free){
        const at=clamp(node.first+a.born*d.fps,node.first,node.last)
        const launch=this.history[i]??={...empty(),event:-Infinity,scale:1}
        if(launch.event!==at){
           const m=synthesize(node,at,this.transforms)
           freeze(g,m,launch)
           launch.scale=m.getMaxScaleOnAxis();launch.event=at
        }
        multiplier=launch.scale;seed=launch
     }
     evaluateField(f,g,a,seed,d.floor,out)
     const value=f.shape==='paper'?g.hue:clamp(a.age+.26*(g.hue-.5),0,1)
     if(value<.5)tone.copy(start).lerp(middle,value*2)
     else tone.copy(middle).lerp(finish,value*2-1)
     tone.multiplyScalar(out.light*(1+f.glow))
     mesh.setColorAt(count,tone)
     const size=out.size*multiplier
     if(sprite){
        const j=count*16
        dimension[j]=dimension[j+5]=dimension[j+10]=size
        dimension[j+12]=out.x;dimension[j+13]=out.y;dimension[j+14]=out.z
        if(f.shape==='rain')this.flow!.setXYZW(count,out.vx,out.vy,out.vz,out.alpha)
        else this.flow!.setXYZW(count,g.rz+out.spin,0,0,out.alpha)
     }else{
        const k=size*Math.sqrt(out.alpha)
        m.makeRotationFromEuler(e.set(g.rx+out.spin,g.ry+out.spin*.63,g.rz+out.spin*.51,'XYZ'))
        m.scale(scale.set(k,k*f.stretch,k))
        m.setPosition(out.x,out.y,out.z)
        mesh.setMatrixAt(count,m)
     }
     count++
   }
   mesh.count=count
   mesh.boundingSphere=null
   mesh.instanceMatrix.needsUpdate=true
   mesh.instanceColor!.needsUpdate=true
   if(this.flow)this.flow.needsUpdate=true
 }
 dispose(){
    this.mesh.dispose()
    this.cloud=[];this.history=[];this.transforms.clear()
 }
}
