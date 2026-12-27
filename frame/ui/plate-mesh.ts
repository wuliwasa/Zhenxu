import * as T from 'three'
import type {Thing} from '../core/world'
import {type PlateFrame,uvRect,curvePoint} from '../core/plates'
import {assert,clamp} from '../core/model'

const textureFor=(frame?:PlateFrame)=>{
 const map=new T.DataTexture(frame?.bytes??new Uint8Array(4),frame?.w??1,frame?.h??1,T.RGBAFormat,T.UnsignedByteType)
 map.flipY=true
 map.generateMipmaps=true
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.anisotropy=4;map.colorSpace=T.SRGBColorSpace
 map.needsUpdate=true
 return map
}
export function grayAt(f:PlateFrame,u:number,v:number){
 const x=clamp(u*f.w-.5,0,f.w-1),y=clamp((1-v)*f.h-.5,0,f.h-1)
 const i=Math.floor(x),j=Math.floor(y),right=Math.min(i+1,f.w-1),bottom=Math.min(j+1,f.h-1)
 const read=(l:number,k:number)=>{
    const a=(k*f.w+l)*4,p=f.bytes
    return (.2126*p[a]+.7152*p[a+1]+.0722*p[a+2])*p[a+3]/65025
 }
 const tx=x-i,ty=y-j
 return (read(i,j)*(1-tx)+read(right,j)*tx)*(1-ty)+(read(i,bottom)*(1-tx)+read(right,bottom)*tx)*ty
}
/** One decoded picture is held for the frame exposure. Object motion,
 * optical sampling and scene evaluation continue at fractional times. */
export class FilmSurface{
 private map=textureFor()
 readonly mesh:T.Mesh<T.BufferGeometry,T.MeshBasicMaterial|T.MeshPhysicalMaterial>
 private uv:T.BufferAttribute
 private initial:T.BufferAttribute
 private first=true
 private picture?:PlateFrame
 private node:Thing
 constructor(node:Thing){
    const q=node.plate!
    this.node=node
    const geometry=q.shape==='sphere'?new T.SphereGeometry(.5,112,80):q.shape==='box'?new T.BoxGeometry(1,1,1):
       new T.PlaneGeometry(1,1,q.relief?160:q.bend?112:1,q.relief?114:1)
    if(q.shape==='box')geometry.scale(node.w,node.h,node.d)
    if(q.shape==='sphere'){
       geometry.rotateY(-Math.PI*.5)
       geometry.scale(node.w,node.h,node.d)
    }
    const options={map:this.map,side:q.double?T.DoubleSide:T.FrontSide,transparent:true,alphaTest:Math.max(1/255,q.alpha)}
    const mat=q.lit?new T.MeshPhysicalMaterial(options):new T.MeshBasicMaterial({...options,toneMapped:false})
    this.mesh=new T.Mesh(geometry,mat)
    this.mesh.visible=false
    this.uv=geometry.getAttribute('uv') as T.BufferAttribute
    this.initial=this.uv.clone()
 }
 paint(n:Thing){
    const a=n.material,mat=this.mesh.material
    mat.color.set(a.front);mat.wireframe=a.wire
    if(mat instanceof T.MeshPhysicalMaterial){
       mat.emissiveMap=this.map;mat.emissive.set(a.front);mat.emissiveIntensity=a.glow
       mat.metalness=a.metal;mat.roughness=a.rough
       if(!!mat.clearcoat!==!!a.clear)mat.needsUpdate=true
       mat.clearcoat=a.clear;mat.clearcoatRoughness=.28
    }
 }
 update(active:boolean,frame?:PlateFrame){
    const n=this.node,p=n.plate!
    this.mesh.visible=active
    if(!active)return
    if(!frame){
       assert(this.picture,'画屏缺少画面 · '+n.name)
       return
    }
    assert(frame.source===p.source&&frame.id===n.id&&frame.bytes.byteLength===frame.w*frame.h*4,'画屏帧与所选来源不一致')
    if(frame===this.picture)return
    this.picture=frame
    const mat=this.mesh.material,geom=this.mesh.geometry
    const resize=this.first||this.map.image.width!==frame.w||this.map.image.height!==frame.h
    if(resize){
       this.map.dispose()
       mat.map=this.map=textureFor(frame)
       if(mat instanceof T.MeshPhysicalMaterial)mat.emissiveMap=this.map
       mat.needsUpdate=true;this.first=false
    }else{
       this.map.image.data=frame.bytes
       this.map.needsUpdate=true
    }
    if(!resize&&(p.shape!=='sheet'||!p.relief))return
    const plane=uvRect(p,frame.w,frame.h,n.w,n.h),pos=geom.getAttribute('position')
    for(let i=0;i<this.uv.count;i++){
       const x=this.initial.getX(i),y=this.initial.getY(i)
       const u=plane.x+plane.u*x,v=plane.y+plane.v*y
       if(resize)this.uv.setXY(i,u,v)
       if(p.shape==='sheet'){
          const depth=p.relief?(grayAt(frame,u,v)-.5)*p.relief:0
          const a=curvePoint(p.bend,plane.w,(x-.5)*plane.w,depth)
          pos.setXYZ(i,a.x,(y-.5)*plane.h,a.z)
       }
    }
    if(resize)this.uv.needsUpdate=true
    if(p.shape==='sheet'){
       pos.needsUpdate=true
       geom.computeVertexNormals()
       geom.computeBoundingSphere()
       geom.computeBoundingBox()
    }
 }
}
